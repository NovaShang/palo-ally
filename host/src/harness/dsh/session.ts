// One agent's process on DeepSeek Harness (`dsh --profile sdk`, its stdio
// JSON-RPC SDK), as the host drives every session (MainSession). The SDK has
// no cancel, and the model, depth and permission preset are fixed when the
// process starts: stopping, or switching one of those, ends the process and
// starts it again on the same session, which picks up where it was (it knows
// a step was cut short). Its own record is compressed in its format, so Palo
// keeps the conversation it shows (own/transcript.ts).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { JsonRpcPeer, RpcError } from "../own/jsonrpc.ts";
import type { OwnTranscripts } from "../own/transcript.ts";
import type { ToolBridge } from "../own/toolBridge.ts";
import { sessionToolSpecs } from "../../tools/paloally.ts";
import { tools as vocabulary } from "../vocabulary.ts";
import { newId } from "../../util.ts";
import { t } from "../../i18n/index.ts";
import type { HarnessEvent, ImageInput, MainSession, PermissionDecision, SessionOptions } from "../types.ts";

export interface DshLaunch {
  command: string;
  provider: string;
  /** The model when none was chosen. */
  model: string;
  /** Extra environment (its home, a key) for the process. */
  env?: Record<string, string>;
}

// A dsh tool call in the names the host's cards and activity words know.
function asKnownTool(name: string, args: Record<string, any>): { name: string; input: Record<string, unknown> } {
  switch (name) {
    case "bash":
    case "pwsh":
      return { name: vocabulary.shell, input: { command: String(args.command ?? ""), ...(args.description ? { description: args.description } : {}) } };
    case "write":
      return { name: "Write", input: { file_path: String(args.file_path ?? args.path ?? ""), ...(typeof args.content === "string" ? { content: args.content } : {}) } };
    case "edit":
    case "str_replace_editor":
      return { name: "Edit", input: { file_path: String(args.file_path ?? args.path ?? "") } };
    case "read":
    case "read_image":
      return { name: "Read", input: { file_path: String(args.file_path ?? args.path ?? "") } };
    case "ask_user_question":
      return { name: vocabulary.ask, input: args };
    default:
      return { name, input: args };
  }
}

function parseArgs(a: unknown): Record<string, any> {
  if (a && typeof a === "object") return a as Record<string, any>;
  try {
    return JSON.parse(String(a ?? "{}"));
  } catch {
    return {};
  }
}

export class DshSession implements MainSession {
  private peer!: JsonRpcPeer;
  private up!: Promise<void>;
  private started = false; // its session exists in dsh (resume it on a restart)
  private queue: { text: string; uuid: string }[] = [];
  private inTurn: string[] = []; // the owner's messages the turn now running reads
  private waitingFor: string[] = []; // sent, its turn not begun
  private lastText = "";
  private calls = new Map<string, { name: string; input: Record<string, unknown> }>();
  private context = { used: 0, size: 0 };
  private _closed = false;
  private restarting = false;
  private hasQuery = true; // newer dsh: session/query (commands like /compact); older: session/prompt
  private aborts = new Set<AbortController>();
  private tools: { launch: { command: string; args: string[]; env: Record<string, string> }; close: () => void } | null = null;
  private model: string;
  private effort: string | undefined;
  private mode: string;

  constructor(
    private launch: DshLaunch,
    private o: SessionOptions,
    private transcripts: OwnTranscripts,
    bridge: ToolBridge | null,
  ) {
    this.model = o.model || launch.model;
    this.effort = o.effort;
    this.mode = o.permissionMode || "workspace-write";
    this.started = !!o.resumeSessionId;
    if (bridge && o.paloSend) this.tools = bridge.open(sessionToolSpecs(o.paloSend, o.sessionTools));
    this.spawn();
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

  private sid(): string {
    return this.o.resumeSessionId ?? this.o.sessionId ?? "";
  }

  private ref() {
    return { sessionId: this.sid(), cwd: this.o.cwd };
  }

  // A patch layer for its process (JSON is YAML): Palo's rules after its own
  // guidance, and Palo's tools as one more MCP server.
  private patch(): string | null {
    const rows: unknown[] = [];
    if (this.o.appendSystemPrompt) {
      rows.push({ id: "system-prompt", config: { personaPrefix: "You are a coding agent powered by the {{model}} model.", personaSuffix: this.o.appendSystemPrompt.replace(/\{\{/g, "{ {") } });
    }
    if (this.tools) {
      const b = this.tools.launch;
      rows.push({ insert: [{ id: "mcp-paloally", name: "@deepseek-ai/dsh-mcp-client", config: { serverName: "paloally", transport: "stdio", command: b.command, args: b.args, env: b.env } }] });
    }
    if (!rows.length) return null;
    const f = this.transcripts.path(this.ref()).replace(/\.jsonl$/, ".patch.yml");
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, JSON.stringify(rows, null, 1), { mode: 0o600 });
    return f;
  }

  // Its process, on this session.
  private spawn(): void {
    const env: Record<string, string | undefined> = { ...(this.o.baseEnv ?? process.env), ...(this.o.env ?? {}), ...(this.launch.env ?? {}), DSH_PERMISSION_MODE: this.mode };
    const patch = this.patch();
    this.peer = new JsonRpcPeer(
      { command: this.launch.command, args: [...(patch ? ["--patch", patch] : []), "--profile", "sdk"], cwd: this.o.cwd, env },
      {
        request: (m, p) => this.onRequest(m, p),
        notification: (m, p) => this.onNotification(m, p),
        exit: (why) => {
          if (this.restarting) return;
          this.endTurn(true, why ? t("acp.exited", { why }) : "");
          if (!this._closed) {
            this._closed = true;
            this.tools?.close();
            this.o.onExit?.(why ?? undefined);
          }
        },
        stderr: this.o.stderr,
      },
    );
    this.up = this.open();
    this.up.catch(() => {});
  }

  private async open(): Promise<void> {
    await this.peer.request("initialize", {
      cwd: this.o.cwd,
      provider: this.launch.provider,
      model: this.model,
      ...(this.effort ? { reasoningEffort: this.effort } : {}),
      approvalRequests: true,
      capabilities: { userQuestions: true },
    });
    if (this.started) await this.peer.request("session/resume", { sessionId: this.sid() });
    this.started = true;
  }

  // Ends the process and starts it again on the same session (stop; a new model, depth or preset).
  private async restart(): Promise<void> {
    this.restarting = true;
    for (const ac of this.aborts) ac.abort();
    this.peer.kill();
    await this.peer.exited();
    this.restarting = false;
    if (this._closed) return;
    this.spawn();
    await this.up;
    // Words that came while it restarted go in now.
    void this.pump();
  }

  send(text: string, uuid: string, _images?: ImageInput[]): void {
    this.transcripts.append(this.ref(), { type: "user", uuid, ts: Date.now(), text });
    this.o.onEvent({ type: "words", uuid, state: "queued" });
    this.queue.push({ text, uuid });
    void this.pump();
  }

  // dsh queues words itself (its inbox): each goes in as it comes.
  private async pump(): Promise<void> {
    try {
      await this.up;
    } catch (e) {
      this.o.onEvent({ type: "error", message: e instanceof Error ? e.message : String(e) });
      return;
    }
    while (this.queue.length && !this._closed && !this.restarting) {
      const w = this.queue.shift()!;
      const params = { sessionId: this.sid(), contentBlocks: [{ type: "text", text: w.text }] };
      this.waitingFor.push(w.uuid);
      try {
        if (this.hasQuery) await this.peer.request("session/query", params);
        else await this.peer.request("session/prompt", params);
      } catch (e) {
        if (this.hasQuery && e instanceof RpcError && /unknown .*method/i.test(e.message)) {
          this.hasQuery = false;
          this.waitingFor = this.waitingFor.filter((u) => u !== w.uuid);
          this.queue.unshift(w);
          continue;
        }
        this.waitingFor = this.waitingFor.filter((u) => u !== w.uuid);
        this.o.onEvent({ type: "error", message: e instanceof Error ? e.message : String(e) });
      }
    }
  }

  private endTurn(isError: boolean, error: string): void {
    if (!this.inTurn.length && !isError) return;
    const uuids = this.inTurn;
    this.inTurn = [];
    for (const u of uuids) this.o.onEvent({ type: "words", uuid: u, state: "done" });
    this.o.onEvent({
      type: "result",
      isError,
      text: isError ? error : this.lastText,
      costUsd: 0,
      totalCostUsd: 0,
      contextTokens: this.context.used,
      ...(this.context.size ? { contextWindow: this.context.size } : {}),
      sessionId: this.sid(),
      consumedUuids: uuids,
    });
  }

  private onNotification(method: string, p: any): void {
    if (method !== "session.event" || p?.sessionId !== this.sid()) return;
    const e = p.event ?? {};
    const d = e.data ?? {};
    switch (e.type) {
      case "turn/start": {
        this.inTurn = this.waitingFor.splice(0);
        this.lastText = "";
        this.o.onEvent({ type: "init", sessionId: this.sid(), model: this.model, tools: [], permissionMode: this.mode, ...(this.effort ? { effort: this.effort } : {}) });
        if (this.inTurn.length) this.o.onEvent({ type: "answering", uuids: this.inTurn });
        for (const u of this.inTurn) this.o.onEvent({ type: "words", uuid: u, state: "read" });
        return;
      }
      case "request/context":
        if (typeof d.contextWindow === "number") this.context.size = d.contextWindow;
        return;
      case "assistant/message": {
        const u = d.usage ?? d.message?.usage;
        if (u) this.context.used = Number(u.inputTokens ?? 0) + Number(u.cacheReadTokens ?? 0) + Number(u.outputTokens ?? 0);
        const text = (d.message?.content ?? [])
          .filter((c: any) => c?.type === "text")
          .map((c: any) => String(c.text ?? ""))
          .join("")
          .trim();
        if (!text) return;
        const id = newId("m_");
        this.o.onEvent({ type: "text_delta", text, messageId: id });
        this.o.onEvent({ type: "assistant_text", text, parentToolUseId: null, messageId: id });
        this.transcripts.append(this.ref(), {
          type: "assistant", uuid: id, ts: Date.now(), text, model: this.model,
          ...(u ? { usage: { input: Number(u.inputTokens ?? 0), output: Number(u.outputTokens ?? 0), cacheRead: Number(u.cacheReadTokens ?? 0) } } : {}),
        });
        this.lastText = text;
        return;
      }
      case "tool/call": {
        const k = asKnownTool(String(d.name ?? ""), parseArgs(d.arguments));
        this.calls.set(String(d.callId), k);
        if (this.calls.size > 200) this.calls.delete(this.calls.keys().next().value!);
        this.o.onEvent({ type: "tool_start", name: k.name, parentToolUseId: null });
        this.o.onEvent({ type: "tool_use", id: String(d.callId), name: k.name, input: k.input, parentToolUseId: null });
        return;
      }
      case "tool/result": {
        const m = d.message ?? {};
        const text = (m.content ?? []).map((c: any) => (c?.type === "text" ? String(c.text ?? "") : "")).join("\n");
        this.o.onEvent({ type: "tool_result", toolUseId: String(m.toolCallId ?? ""), content: text.slice(0, 4000), isError: !!m.isError, parentToolUseId: null });
        return;
      }
      case "compaction/end":
        this.o.onEvent({ type: "compact", trigger: d.sourceCommandId ? "manual" : "auto", preTokens: this.context.used });
        return;
      case "turn/end": {
        const r = d.reason ?? {};
        if (r.kind === "error") this.endTurn(true, String(r.error?.message ?? r.failure?.message ?? "error"));
        else this.endTurn(false, "");
        return;
      }
      default:
        return;
    }
  }

  private async onRequest(method: string, p: any): Promise<unknown> {
    if (method === "approval/request") {
      const call = this.calls.get(String(p?.callId ?? "")) ?? { name: String(p?.toolName ?? ""), input: {} };
      const d = await this.ask({ toolName: call.name, input: call.input, toolUseId: String(p?.callId ?? ""), ...(p?.reason ? { reason: String(p.reason) } : {}) });
      return { outcome: d.behavior === "allow" ? "allowed-once" : "rejected" };
    }
    if (method === "user-question/ask") {
      const qs: any[] = p?.questions ?? [];
      const d = await this.ask({
        toolName: vocabulary.ask,
        input: { questions: qs.map((q) => ({ question: String(q.question ?? ""), header: String(q.header ?? ""), options: (q.options ?? []).map((o: any) => ({ label: String(o.label ?? ""), description: String(o.description ?? "") })), multiSelect: !!q.multiSelect })) },
      });
      if (d.behavior !== "allow") return { cancelled: true };
      const said = ((d.updatedInput ?? {}) as any).answers ?? {};
      return {
        answers: qs.map((q) => {
          const a = String(said[q.question] ?? "").trim();
          const labels = (q.options ?? []).map((o: any) => String(o.label ?? ""));
          const picked = (q.multiSelect ? a.split(/,\s*/) : [a]).filter((x) => labels.includes(x));
          return { id: q.id, selected: picked, ...(a && !picked.length ? { custom: a } : {}) };
        }),
      };
    }
    throw new Error(`unsupported: ${method}`);
  }

  private ask(req: Omit<Parameters<SessionOptions["canUseTool"]>[0], "signal">): Promise<PermissionDecision> {
    const ac = new AbortController();
    this.aborts.add(ac);
    return this.o.canUseTool({ ...req, signal: ac.signal }).finally(() => this.aborts.delete(ac));
  }

  /** Stop: the SDK has none, so its process ends and comes back on the same session (it knows the step was cut). */
  async interrupt(): Promise<void> {
    this.queue = [];
    this.waitingFor = [];
    this.endTurn(false, "");
    await this.restart();
  }

  async stopTask(): Promise<void> {}

  async setModel(model?: string): Promise<void> {
    const next = model || this.launch.model;
    if (next === this.model) return;
    this.model = next;
    await this.restart();
  }

  async setEffort(effort?: string): Promise<void> {
    if (effort === this.effort) return;
    this.effort = effort;
    await this.restart();
    if (effort) this.o.onEvent({ type: "effort", level: effort });
  }

  async setPermissionMode(mode: string): Promise<void> {
    if (mode === this.mode) return;
    this.mode = mode;
    await this.restart();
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

export type { HarnessEvent };
