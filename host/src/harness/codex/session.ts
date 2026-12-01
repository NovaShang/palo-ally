// One agent's process on Codex (OpenAI's `codex app-server`, its stdio
// JSON-RPC protocol), as the host drives every session (MainSession): its
// words in as turns (and into the turn running, when one is), its items out as
// HarnessEvents, its approvals and questions as the owner's cards, interrupt
// for stop, its own compaction for /compact. The model, depth and permissions
// go with each turn, so changing them needs no restart. Codex keeps its own
// record; Palo writes the conversation it shows as it goes (own/transcript.ts).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { JsonRpcPeer } from "../own/jsonrpc.ts";
import type { OwnTranscripts } from "../own/transcript.ts";
import type { ToolBridge } from "../own/toolBridge.ts";
import { sessionToolSpecs } from "../../tools/paloally.ts";
import { tools as vocabulary } from "../vocabulary.ts";
import { newId } from "../../util.ts";
import { t } from "../../i18n/index.ts";
import type { ImageInput, MainSession, ModelOption, PermissionDecision, SessionOptions } from "../types.ts";

export interface CodexLaunch {
  command: string;
  /** Before its own arguments (tests run a stand-in through bun). */
  args?: string[];
  /** Extra environment (its home) for the process. */
  env?: Record<string, string>;
  /** The models it said it has: the harness keeps them for the next agents. */
  heardModels?: (models: ModelOption[]) => void;
}

/** Palo's permission modes, as Codex's sandbox and approval policy. */
export const CODEX_MODES = ["read-only", "workspace-write", "danger-full-access"] as const;

function policyOf(mode: string, cwd: string): { approvalPolicy: string; sandbox: string; sandboxPolicy: Record<string, unknown> } {
  switch (mode) {
    case "read-only":
      return { approvalPolicy: "on-request", sandbox: "read-only", sandboxPolicy: { type: "readOnly", networkAccess: false } };
    case "danger-full-access":
      return { approvalPolicy: "never", sandbox: "danger-full-access", sandboxPolicy: { type: "dangerFullAccess" } };
    default:
      return {
        approvalPolicy: "on-request",
        sandbox: "workspace-write",
        sandboxPolicy: { type: "workspaceWrite", writableRoots: [cwd], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false },
      };
  }
}

/** Where a Palo session id's Codex thread is kept (Codex picks its own ids). */
function idFile(transcripts: OwnTranscripts, sessionId: string): string {
  return transcripts.path({ sessionId, cwd: "" }).replace(/\.jsonl$/, ".codex.json");
}

export function setCodexThread(transcripts: OwnTranscripts, sessionId: string, thread: string): void {
  const f = idFile(transcripts, sessionId);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify({ thread }), { mode: 0o600 });
}

export function codexThreadOf(transcripts: OwnTranscripts, sessionId: string): string | null {
  try {
    return JSON.parse(readFileSync(idFile(transcripts, sessionId), "utf8")).thread ?? null;
  } catch {
    return null;
  }
}

// A shell command as it was typed: Codex runs each through `zsh -lc '…'`.
function plainCommand(item: any): string {
  const a = item?.commandActions;
  if (Array.isArray(a) && a.length === 1 && a[0]?.command) return String(a[0].command);
  const c = String(item?.command ?? "");
  const m = c.match(/^\S*\/(?:ba|z)?sh -lc (['"])([\s\S]*)\1$/);
  return m ? m[2]! : c;
}

// A Codex item in the names the host's cards and activity words know.
function asKnownTool(item: any): { name: string; input: Record<string, unknown> } | null {
  switch (item?.type) {
    case "commandExecution":
      return { name: vocabulary.shell, input: { command: plainCommand(item) } };
    case "fileChange": {
      const c = (item.changes ?? [])[0] ?? {};
      return { name: c.kind?.type === "add" ? "Write" : "Edit", input: { file_path: String(c.path ?? "") } };
    }
    case "mcpToolCall":
      return { name: `mcp__${item.server}__${item.tool}`, input: (item.arguments ?? {}) as Record<string, unknown> };
    case "dynamicToolCall":
      return { name: String(item.tool ?? "tool"), input: (item.arguments ?? {}) as Record<string, unknown> };
    case "webSearch":
      return { name: "WebSearch", input: { query: String(item.query ?? item.action?.query ?? "") } };
    default:
      return null;
  }
}

function resultOf(item: any): { content: string; isError: boolean } {
  switch (item?.type) {
    case "commandExecution":
      return { content: String(item.aggregatedOutput ?? ""), isError: item.status === "failed" || (typeof item.exitCode === "number" && item.exitCode !== 0) };
    case "fileChange":
      return { content: (item.changes ?? []).map((c: any) => String(c.path ?? "")).join("\n"), isError: item.status === "failed" };
    case "mcpToolCall": {
      const parts = item.result?.content ?? [];
      const text = Array.isArray(parts) ? parts.map((c: any) => (c?.type === "text" ? String(c.text ?? "") : "")).join("\n") : "";
      return { content: item.error?.message ? String(item.error.message) : text, isError: !!item.error };
    }
    default:
      return { content: "", isError: item?.status === "failed" };
  }
}

export class CodexSession implements MainSession {
  private peer!: JsonRpcPeer;
  private thread: string | null = null;
  private up!: Promise<void>;
  private restarting = false;
  private modelsRead = false;
  private commands = new Set<string>(); // its shell commands still running
  private queue: { text: string; uuid: string; images?: ImageInput[]; compact?: boolean }[] = [];
  private running: { turnId: string | null; uuids: string[]; compact: boolean } | null = null;
  private starting = false; // a turn asked for, its id not yet heard
  private lastText = "";
  private denied = false;
  private model: string | undefined;
  private effort: string | undefined;
  private mode: string;
  private context = { used: 0, size: 0 };
  private items = new Map<string, { name: string; input: Record<string, unknown> }>();
  private tools: { launch: { command: string; args: string[]; env: Record<string, string> }; close: () => void } | null = null;
  private _closed = false;
  private aborts = new Set<AbortController>();

  constructor(
    private launch: CodexLaunch,
    private o: SessionOptions,
    private transcripts: OwnTranscripts,
    bridge: ToolBridge | null,
  ) {
    this.model = o.model;
    this.effort = o.effort;
    this.mode = o.permissionMode || "workspace-write";
    if (bridge && o.paloSend) this.tools = bridge.open(sessionToolSpecs(o.paloSend, o.sessionTools));
    this.spawn();
  }

  // Its process, on this session's thread (a new one the first time).
  private spawn(): void {
    const { launch, o } = this;
    this.peer = new JsonRpcPeer(
      // (Its question tool outside plan mode is behind a feature flag in 0.164.)
      { command: launch.command, args: [...(launch.args ?? []), "app-server", "--enable", "default_mode_request_user_input"], cwd: o.cwd, env: { ...(o.baseEnv ?? process.env), ...(o.env ?? {}), ...(launch.env ?? {}) } },
      {
        request: (m, p) => this.onRequest(m, p),
        notification: (m, p) => this.onNotification(m, p),
        exit: (why) => {
          if (this.restarting) return;
          this.endTurn(true, why ? t("acp.exited", { why }) : "");
          this.tools?.close();
          if (!this._closed) {
            this._closed = true;
            this.o.onExit?.(why ?? undefined);
          }
        },
        stderr: o.stderr,
      },
    );
    this.up = this.open();
    this.up.catch(() => {});
  }

  // Its process ends (and every command it was running with it) and comes back on the same thread.
  private async restart(): Promise<void> {
    this.restarting = true;
    this.peer.kill();
    await this.peer.exited();
    this.commands.clear();
    this.restarting = false;
    if (this._closed) return;
    this.spawn();
    await this.up.catch(() => {});
    void this.pump();
  }

  get closed(): boolean {
    return this._closed;
  }

  get lastActivity(): number {
    return this.peer.lastActivity;
  }

  ready(): Promise<void> {
    return this.up;
  }

  private ref() {
    return { sessionId: this.o.resumeSessionId ?? this.o.sessionId ?? "", cwd: this.o.cwd };
  }

  // What every thread is opened with: Palo's rules after Codex's own, Palo's
  // tools as one more MCP server (never asking the owner), approvals to the owner.
  private threadParams(): Record<string, unknown> {
    const p = policyOf(this.mode, this.o.cwd);
    const config: Record<string, unknown> = {};
    if (this.tools) {
      const b = this.tools.launch;
      config.mcp_servers = { paloally: { command: b.command, args: b.args, env: b.env, default_tools_approval_mode: "approve" } };
    }
    return {
      cwd: this.o.cwd,
      approvalPolicy: p.approvalPolicy,
      sandbox: p.sandbox,
      approvalsReviewer: "user",
      ...(this.model ? { model: this.model } : {}),
      ...(this.o.appendSystemPrompt ? { developerInstructions: this.o.appendSystemPrompt } : {}),
      ...(Object.keys(config).length ? { config } : {}),
    };
  }

  private async open(): Promise<void> {
    await this.peer.request("initialize", { clientInfo: { name: "palo", title: "Palo", version: "1" }, capabilities: { experimentalApi: true } });
    this.peer.notify("initialized", {});
    const ours = this.ref().sessionId;
    const known = this.thread ?? (this.o.resumeSessionId ? codexThreadOf(this.transcripts, this.o.resumeSessionId) : null);
    let r: any;
    if (known) {
      r = await this.peer.request("thread/resume", { threadId: known, ...this.threadParams(), excludeTurns: true });
      this.thread = known;
    } else {
      r = await this.peer.request("thread/start", this.threadParams());
      this.thread = String(r?.thread?.id ?? "");
      setCodexThread(this.transcripts, ours, this.thread);
    }
    if (!this.model && r?.model) this.model = String(r.model);
    if (!this.effort && r?.reasoningEffort) this.effort = String(r.reasoningEffort);
    if (!this.modelsRead) {
      this.modelsRead = true;
      void this.readModels();
    }
  }

  // The models its account has (each with its depths), for the details page.
  private async readModels(): Promise<void> {
    try {
      const r: any = await this.peer.request("model/list", {});
      const models: ModelOption[] = (r?.data ?? [])
        .filter((m: any) => !m.hidden)
        .map((m: any) => ({
          value: String(m.model ?? m.id),
          displayName: String(m.displayName ?? m.model),
          description: "",
          efforts: (m.supportedReasoningEfforts ?? []).map((e: any) => String(e.reasoningEffort)),
        }));
      if (!models.length) return;
      this.launch.heardModels?.(models);
      this.o.onEvent({ type: "models", models });
    } catch {
      /* an older Codex: the list it had */
    }
  }

  send(text: string, uuid: string, images?: ImageInput[]): void {
    if (text.trim() === "/compact") {
      this.queue.push({ text, uuid, compact: true });
    } else {
      this.transcripts.append(this.ref(), { type: "user", uuid, ts: Date.now(), text });
      this.queue.push({ text, uuid, ...(images?.length ? { images } : {}) });
    }
    this.o.onEvent({ type: "words", uuid, state: "queued" });
    void this.pump();
  }

  private input(batch: { text: string; images?: ImageInput[] }[]): unknown[] {
    const out: unknown[] = [];
    for (const b of batch) {
      out.push({ type: "text", text: b.text, text_elements: [] });
      for (const img of b.images ?? []) out.push({ type: "image", url: `data:${img.mediaType};base64,${img.data}` });
    }
    return out;
  }

  // Words go in as a turn; ones that come while it works go into that turn
  // (Codex reads them at its next step); /compact waits for its own turn.
  private async pump(): Promise<void> {
    if (this._closed || !this.queue.length) return;
    try {
      await this.up;
    } catch (e) {
      this.o.onEvent({ type: "error", message: e instanceof Error ? e.message : String(e) });
      return;
    }
    if (this.starting) return;
    if (this.running) {
      if (!this.running.turnId || this.running.compact) return;
      const words = this.takeWords();
      if (!words.length) return;
      const uuids = words.map((w) => w.uuid);
      try {
        await this.peer.request("turn/steer", { threadId: this.thread, input: this.input(words), expectedTurnId: this.running.turnId });
        this.running?.uuids.push(...uuids);
        this.o.onEvent({ type: "answering", uuids });
        for (const u of uuids) this.o.onEvent({ type: "words", uuid: u, state: "read" });
      } catch {
        // Its turn ended meanwhile: they start the next one.
        this.queue.unshift(...words);
        if (!this.running) void this.pump();
      }
      return;
    }
    const compact = this.queue[0]!.compact;
    const batch = compact ? this.queue.splice(0, 1) : this.takeWords();
    const uuids = batch.map((b) => b.uuid);
    this.running = { turnId: null, uuids, compact: !!compact };
    this.starting = true;
    this.denied = false;
    this.lastText = "";
    this.o.onEvent({ type: "init", sessionId: this.ref().sessionId, model: this.model ?? "", tools: [], permissionMode: this.mode, ...(this.effort ? { effort: this.effort } : {}) });
    this.o.onEvent({ type: "answering", uuids });
    for (const u of uuids) this.o.onEvent({ type: "words", uuid: u, state: "read" });
    try {
      if (compact) {
        await this.peer.request("thread/compact/start", { threadId: this.thread });
      } else {
        const p = policyOf(this.mode, this.o.cwd);
        const r: any = await this.peer.request("turn/start", {
          threadId: this.thread,
          input: this.input(batch),
          approvalPolicy: p.approvalPolicy,
          sandboxPolicy: p.sandboxPolicy,
          ...(this.model ? { model: this.model } : {}),
          ...(this.effort ? { effort: this.effort } : {}),
        });
        if (this.running && !this.running.turnId && r?.turn?.id) this.running.turnId = String(r.turn.id);
      }
    } catch (e) {
      this.starting = false;
      this.endTurn(true, e instanceof Error ? e.message : String(e));
      return;
    }
    this.starting = false;
    void this.pump();
  }

  /** The owner's words waiting at the front, up to a /compact. */
  private takeWords(): { text: string; uuid: string; images?: ImageInput[] }[] {
    const i = this.queue.findIndex((q) => q.compact);
    return this.queue.splice(0, i < 0 ? this.queue.length : i);
  }

  // A turn ended (or its process did): the result reported, and the next words go in.
  private endTurn(isError: boolean, error: string): void {
    const turn = this.running;
    if (!turn) return;
    // Refused a step, it stops on the spot without a word: the owner sees why.
    if (!isError && this.denied && !this.lastText) {
      const id = newId("m_");
      const words = t("acp.deniedStopped");
      this.o.onEvent({ type: "assistant_text", text: words, parentToolUseId: null, messageId: id });
      this.transcripts.append(this.ref(), { type: "assistant", uuid: id, ts: Date.now(), text: words });
      this.lastText = words;
    }
    this.running = null;
    for (const u of turn.uuids) this.o.onEvent({ type: "words", uuid: u, state: "done" });
    this.o.onEvent({
      type: "result",
      isError,
      text: isError ? error : this.lastText,
      costUsd: 0,
      totalCostUsd: 0,
      contextTokens: this.context.used,
      ...(this.context.size ? { contextWindow: this.context.size } : {}),
      sessionId: this.ref().sessionId,
      consumedUuids: turn.uuids,
    });
    if (!this._closed) void this.pump();
  }

  private onNotification(method: string, p: any): void {
    if (p?.threadId && p.threadId !== this.thread) return;
    switch (method) {
      case "turn/started":
        // One it started itself (compaction on its own): a turn with none of the owner's words.
        if (!this.running) this.running = { turnId: null, uuids: [], compact: false };
        this.running.turnId = String(p?.turn?.id ?? "");
        void this.pump();
        return;
      case "item/started": {
        const item = p?.item;
        const k = asKnownTool(item);
        if (!k) return;
        this.items.set(String(item.id), k);
        if (item.type === "commandExecution") this.commands.add(String(item.id));
        if (this.items.size > 200) this.items.delete(this.items.keys().next().value!);
        this.o.onEvent({ type: "tool_start", name: k.name, parentToolUseId: null });
        this.o.onEvent({ type: "tool_use", id: String(item.id), name: k.name, input: k.input, parentToolUseId: null });
        return;
      }
      case "item/completed": {
        const item = p?.item;
        if (item?.type === "agentMessage") {
          const text = String(item.text ?? "").trim();
          if (!text) return;
          const id = String(item.id || newId("m_"));
          this.o.onEvent({ type: "assistant_text", text, parentToolUseId: null, messageId: id });
          this.transcripts.append(this.ref(), { type: "assistant", uuid: id, ts: Date.now(), text, ...(this.model ? { model: this.model } : {}) });
          this.lastText = text;
          return;
        }
        this.commands.delete(String(item?.id));
        if (!this.items.has(String(item?.id))) return;
        const r = resultOf(item);
        this.o.onEvent({ type: "tool_result", toolUseId: String(item.id), content: r.content.slice(0, 4000), isError: r.isError, parentToolUseId: null });
        return;
      }
      case "thread/tokenUsage/updated": {
        const u = p?.tokenUsage ?? {};
        if (typeof u.last?.totalTokens === "number") this.context.used = u.last.totalTokens;
        if (typeof u.modelContextWindow === "number") this.context.size = u.modelContextWindow;
        return;
      }
      case "thread/compacted":
        this.o.onEvent({ type: "compact", trigger: this.running?.compact ? "manual" : "auto", preTokens: this.context.used });
        return;
      case "turn/completed": {
        const turn = p?.turn ?? {};
        if (this.running?.turnId && turn.id && turn.id !== this.running.turnId) return;
        if (turn.status === "failed") this.endTurn(true, String(turn.error?.message ?? "error"));
        else this.endTurn(false, "");
        return;
      }
      default:
        return;
    }
  }

  private async onRequest(method: string, p: any): Promise<unknown> {
    switch (method) {
      case "item/commandExecution/requestApproval": {
        const known = this.items.get(String(p?.itemId));
        const command = p?.command ? plainCommand({ command: p.command, commandActions: p.commandActions }) : String(known?.input.command ?? "");
        const d = await this.ask({ toolName: vocabulary.shell, input: { command }, toolUseId: String(p?.itemId ?? ""), ...(p?.reason ? { reason: String(p.reason) } : {}) });
        return { decision: d.behavior === "allow" ? "accept" : this.refused() };
      }
      case "item/fileChange/requestApproval": {
        const known = this.items.get(String(p?.itemId)) ?? { name: "Edit", input: { file_path: String(p?.grantRoot ?? "") } };
        const d = await this.ask({ toolName: known.name, input: known.input, toolUseId: String(p?.itemId ?? ""), ...(p?.reason ? { reason: String(p.reason) } : {}) });
        return { decision: d.behavior === "allow" ? "accept" : this.refused() };
      }
      case "item/permissions/requestApproval": {
        const d = await this.ask({ toolName: "Permissions", input: { ...(p?.permissions ?? {}), cwd: p?.cwd }, toolUseId: String(p?.itemId ?? ""), ...(p?.reason ? { reason: String(p.reason) } : {}) });
        if (d.behavior !== "allow") {
          this.denied = true;
          return { permissions: {}, scope: "turn" };
        }
        const want = p?.permissions ?? {};
        return { permissions: { ...(want.network ? { network: want.network } : {}), ...(want.fileSystem ? { fileSystem: want.fileSystem } : {}) }, scope: "turn" };
      }
      case "execCommandApproval":
      case "applyPatchApproval": {
        const input = method === "execCommandApproval" ? { command: Array.isArray(p?.command) ? p.command.join(" ") : String(p?.command ?? "") } : { file_path: Object.keys(p?.fileChanges ?? {})[0] ?? "" };
        const d = await this.ask({ toolName: method === "execCommandApproval" ? vocabulary.shell : "Edit", input, toolUseId: String(p?.callId ?? "") });
        if (d.behavior === "allow") return { decision: "approved" };
        this.denied = true;
        return { decision: { denied: { rejection: d.message || "" } } };
      }
      case "item/tool/requestUserInput":
        return this.questions(p);
      case "mcpServer/elicitation/request":
        return this.elicit(p);
      default:
        throw new Error(`unsupported: ${method}`);
    }
  }

  private refused(): string {
    this.denied = true;
    return "decline";
  }

  private ask(req: Omit<Parameters<SessionOptions["canUseTool"]>[0], "signal">): Promise<PermissionDecision> {
    const ac = new AbortController();
    this.aborts.add(ac);
    return this.o.canUseTool({ ...req, signal: ac.signal }).finally(() => this.aborts.delete(ac));
  }

  // Its questions (request_user_input): the owner's question card. Its
  // suggestion is marked "(Recommended)" in the choice's words; the card shows them plain.
  private async questions(p: any): Promise<unknown> {
    const qs: any[] = p?.questions ?? [];
    const plain = (s: unknown) => String(s ?? "").replace(/\s*\(recommended\)\s*$/i, "").replace(/^\s*\(recommended\)\s*/i, "");
    const d = await this.ask({
      toolName: vocabulary.ask,
      input: { questions: qs.map((q) => ({ question: String(q.question ?? ""), header: String(q.header ?? ""), options: (q.options ?? []).map((o: any) => ({ label: plain(o.label), description: String(o.description ?? "") })), multiSelect: false })) },
      toolUseId: String(p?.itemId ?? ""),
    });
    const said = d.behavior === "allow" ? (((d.updatedInput ?? {}) as any).answers ?? {}) : {};
    return {
      answers: Object.fromEntries(
        qs.map((q) => {
          const a = String(said[q.question] ?? "").trim();
          // The choice as it named it; else the owner's own words.
          const label = (q.options ?? []).find((o: any) => plain(o.label) === a)?.label;
          return [String(q.id), { answers: a ? [String(label ?? a)] : [] }];
        }),
      ),
    };
  }

  // An MCP server's form: Palo's own are accepted; another's asks the owner whether to go on.
  private async elicit(p: any): Promise<unknown> {
    if (p?.serverName === "paloally") return { action: "accept", content: {}, _meta: null };
    if (p?.mode === "url") return { action: "decline", content: null, _meta: null };
    const d = await this.ask({ toolName: `mcp__${p?.serverName ?? "mcp"}`, input: { message: String(p?.message ?? "") }, toolUseId: newId("e_") });
    return d.behavior === "allow" ? { action: "accept", content: {}, _meta: null } : { action: "decline", content: null, _meta: null };
  }

  async interrupt(): Promise<void> {
    for (const ac of this.aborts) ac.abort();
    this.queue = [];
    const turn = this.running?.turnId;
    if (turn && this.thread) await this.peer.request("turn/interrupt", { threadId: this.thread, turnId: turn }).catch(() => {});
    // Its turn stops, but a command it started goes on running: its process ends, and comes back on the same thread.
    if (this.commands.size) {
      this.endTurn(false, "");
      await this.restart();
    }
  }

  async stopTask(): Promise<void> {}

  // The model, depth and permissions go with the next turn.
  async setModel(model?: string): Promise<void> {
    if (model) this.model = model;
  }

  async setEffort(effort?: string): Promise<void> {
    this.effort = effort;
    if (effort) this.o.onEvent({ type: "effort", level: effort });
  }

  async setPermissionMode(mode: string): Promise<void> {
    this.mode = mode;
    this.o.onEvent({ type: "mode", mode });
  }

  close(): void {
    if (this._closed) return;
    this._closed = true;
    for (const ac of this.aborts) ac.abort();
    this.tools?.close();
    this.peer.kill();
  }
}

export function codexTranscriptExists(transcripts: OwnTranscripts, sessionId: string): boolean {
  return existsSync(transcripts.path({ sessionId, cwd: "" }));
}
