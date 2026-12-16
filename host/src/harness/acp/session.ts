// One agent's process on an ACP agent (Agent Client Protocol v1: Antigravity's
// `agy acp`), as the host drives every session (MainSession): its words in,
// its updates out as HarnessEvents, its permission prompts and forms as the
// owner's cards, cancel for stop. ACP keeps no history we can page through
// (resume doesn't replay it, and replay has no ids), so the conversation is
// written to Palo's own transcript as it goes (own/transcript.ts).
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { JsonRpcPeer } from "../own/jsonrpc.ts";
import type { OwnTranscripts } from "../own/transcript.ts";
import type { ToolBridge } from "../own/toolBridge.ts";
import { sessionToolSpecs } from "../../tools/paloally.ts";
import { tools as vocabulary } from "../vocabulary.ts";
import { newId } from "../../util.ts";
import { t } from "../../i18n/index.ts";
import type { HarnessEvent, ImageInput, MainSession, ModelOption, PermissionDecision, SessionOptions } from "../types.ts";

/** How long words said while a step runs may pause before they go out. */
const QUIET_MS = 800;

export interface AcpAgent {
  command: string;
  args: string[];
  /** Its models as the owner picks them (some it lists are left out: Claude's, which Palo runs natively). */
  models: (options: { value: string; name: string }[]) => { value: string; name: string }[];
  /** What new sessions ask for so Palo's rules come first (Antigravity: its _meta systemPrompt.append). */
  promptMeta?: (append: string) => Record<string, unknown>;
}

/** Where a Palo session id's ACP session is kept (ACP picks its own ids). */
function idFile(transcripts: OwnTranscripts, sessionId: string): string {
  return transcripts.path({ sessionId, cwd: "" }).replace(/\.jsonl$/, ".acp.json");
}

/** Palo's session `sessionId` is ACP's `acp` (a new session's own id; a taken-over one's, the same). */
export function setAcpSession(transcripts: OwnTranscripts, sessionId: string, acp: string): void {
  const f = idFile(transcripts, sessionId);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify({ ...readIds(transcripts, sessionId), acp }), { mode: 0o600 });
}

export function acpSessionOf(transcripts: OwnTranscripts, sessionId: string): string | null {
  return readIds(transcripts, sessionId).acp ?? null;
}

function readIds(transcripts: OwnTranscripts, sessionId: string): { acp?: string; copiedFrom?: string } {
  try {
    return JSON.parse(readFileSync(idFile(transcripts, sessionId), "utf8"));
  } catch {
    return {};
  }
}

/**
 * Palo's session `sessionId` is a conversation copied from one the agent
 * can't resume (the Antigravity IDE's): it goes on in a new session that
 * starts with the conversation so far.
 */
export function setCopiedFrom(transcripts: OwnTranscripts, sessionId: string, from: string): void {
  const f = idFile(transcripts, sessionId);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, JSON.stringify({ copiedFrom: from }), { mode: 0o600 });
}

export function copiedFrom(transcripts: OwnTranscripts, sessionId: string): string | null {
  return readIds(transcripts, sessionId).copiedFrom ?? null;
}

// The conversation so far, for a new session to go on from (its latest part, when it's long).
const CARRY_CHARS = 60_000;
export function carryOver(transcripts: OwnTranscripts, sessionId: string): string {
  const lines = transcripts
    .read({ sessionId, cwd: "" })
    .filter((e) => e.type === "user" || e.type === "assistant")
    .map((e) => `${e.type === "user" ? "User" : "You"}: ${e.text}`);
  let text = "";
  for (let i = lines.length - 1; i >= 0; i--) {
    if (text.length + lines[i]!.length > CARRY_CHARS) {
      text = `[earlier part left out]\n\n${text}`;
      break;
    }
    text = `${lines[i]}\n\n${text}`;
  }
  return text.trim();
}

// What an ACP tool is, in the names the host already knows (its cards, activity words, approvals).
function asKnownTool(u: any): { name: string; input: Record<string, unknown> } {
  const raw = (u?.rawInput ?? u?.args ?? {}) as Record<string, any>;
  const path = u?.locations?.[0]?.path ?? raw.Path ?? raw.path ?? raw.file_path;
  switch (u?.kind) {
    case "execute":
      return { name: vocabulary.shell, input: { command: String(raw.CommandLine ?? raw.command ?? u?.title ?? ""), ...(raw.toolSummary ? { description: raw.toolSummary } : {}) } };
    case "edit":
      return { name: "Write", input: { file_path: String(path ?? ""), ...(typeof raw.Content === "string" ? { content: raw.Content } : {}) } };
    case "read":
      return { name: "Read", input: { file_path: String(path ?? "") } };
    case "search":
      return { name: "Grep", input: { pattern: String(raw.Query ?? raw.pattern ?? u?.title ?? ""), ...(path ? { path } : {}) } };
    case "fetch":
      return { name: "WebFetch", input: { url: String(raw.Url ?? raw.url ?? u?.title ?? "") } };
    default:
      if (u?.name === "ask_question") return { name: vocabulary.ask, input: raw };
      return { name: String(u?.name ?? u?.title ?? "tool"), input: raw };
  }
}

function textOf(content: any): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((c: any) => (c?.type === "content" ? c.content?.text : c?.type === "text" ? c.text : c?.type === "diff" ? `${c.path}` : ""))
    .filter(Boolean)
    .join("\n");
}

export class AcpSession implements MainSession {
  private peer: JsonRpcPeer;
  private acpId: string | null = null;
  private up: Promise<void>;
  private queue: { text: string; uuid: string; images?: ImageInput[] }[] = [];
  private running: { uuids: string[] } | null = null;
  /** Its steps under way (tool calls not yet answered). */
  private steps = new Set<string>();
  private quiet: ReturnType<typeof setTimeout> | null = null;
  /** Prompts sent so far: only the last one's answer ends the turn. */
  private prompts = 0;
  private reply = { id: "", text: "" };
  private lastText = "";
  private denied = false;
  private model: string | undefined;
  private context = { used: 0, size: 0 };
  private tools: { close: () => void } | null = null;
  private _closed = false;
  private aborts = new Set<AbortController>();

  constructor(
    private agent: AcpAgent,
    private o: SessionOptions,
    private transcripts: OwnTranscripts,
    bridge: ToolBridge | null,
  ) {
    const mcpServers: unknown[] = [];
    if (bridge && o.paloSend) {
      const b = bridge.open(sessionToolSpecs(o.paloSend, o.sessionTools));
      this.tools = b;
      mcpServers.push({ name: "paloally", command: b.launch.command, args: b.launch.args, env: Object.entries(b.launch.env).map(([name, value]) => ({ name, value })) });
    }
    this.peer = new JsonRpcPeer(
      { command: agent.command, args: agent.args, cwd: o.cwd, env: { ...(o.baseEnv ?? process.env), ...(o.env ?? {}) } },
      {
        request: (m, p) => this.onRequest(m, p),
        notification: (m, p) => this.onNotification(m, p),
        exit: (why) => {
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
    this.up = this.open(mcpServers);
    this.up.catch(() => {});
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

  private async open(mcpServers: unknown[]): Promise<void> {
    await this.peer.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} } },
      clientInfo: { name: "palo", version: "1" },
    });
    const ours = this.ref().sessionId;
    const known = this.o.resumeSessionId ? acpSessionOf(this.transcripts, this.o.resumeSessionId) : null;
    let r: any;
    if (known) {
      r = await this.peer.request("session/resume", { sessionId: known, cwd: this.o.cwd, mcpServers });
      this.acpId = known;
    } else {
      // A conversation copied from one it can't resume: the new session starts with it.
      const from = this.o.resumeSessionId ? copiedFrom(this.transcripts, this.o.resumeSessionId) : null;
      const earlier = from ? carryOver(this.transcripts, this.o.resumeSessionId!) : "";
      const append = [this.o.appendSystemPrompt, earlier && `# The conversation so far\n\nThis conversation began in the Antigravity app and goes on here. What was said there, oldest first:\n\n${earlier}`].filter(Boolean).join("\n\n");
      r = await this.peer.request("session/new", {
        cwd: this.o.cwd,
        mcpServers,
        ...(append && this.agent.promptMeta ? { _meta: this.agent.promptMeta(append) } : {}),
      });
      this.acpId = String(r?.sessionId ?? "");
      setAcpSession(this.transcripts, ours, this.acpId);
    }
    this.readOptions(r);
    // What it's asked to run on (resumed, it comes back on its defaults).
    if (this.o.model) await this.setModel(this.o.model).catch(() => {});
    if (this.o.effort) await this.setEffort(this.o.effort).catch(() => {});
    if (this.o.permissionMode) await this.setPermissionMode(this.o.permissionMode).catch(() => {});
  }

  // The models and depths a session says it has (session/new and resume answer with them).
  private readOptions(r: any): void {
    const opts: any[] = Array.isArray(r?.configOptions) ? r.configOptions : [];
    const model = opts.find((c) => c.id === "model");
    const depth = opts.find((c) => c.id === "thought_level");
    if (model?.currentValue && !this.model) this.model = String(model.currentValue);
    if (model?.options) {
      const efforts = (depth?.options ?? []).map((x: any) => String(x.value));
      const models: ModelOption[] = this.agent.models(model.options).map((m) => ({ value: m.value, displayName: m.name, description: "", efforts }));
      this.o.onEvent({ type: "models", models });
    }
  }

  send(text: string, uuid: string, images?: ImageInput[]): void {
    this.transcripts.append(this.ref(), { type: "user", uuid, ts: Date.now(), text });
    this.queue.push({ text, uuid, ...(images?.length ? { images } : {}) });
    this.o.onEvent({ type: "words", uuid, state: "queued" });
    void this.pump();
  }

  // Words go in as they come. Ones that come while it works go in at once as
  // another prompt: Antigravity reads them at its next step and carries on
  // the turn with them (the earlier prompt then answers at once); the turn
  // ends when the last prompt does.
  private async pump(): Promise<void> {
    if (!this.queue.length || this._closed) return;
    try {
      await this.up;
    } catch (e) {
      this.o.onEvent({ type: "error", message: e instanceof Error ? e.message : String(e) });
      return;
    }
    if (!this.queue.length || this._closed) return;
    const batch = this.queue.splice(0);
    const uuids = batch.map((b) => b.uuid);
    if (this.running) {
      this.flushReply();
      this.running.uuids.push(...uuids);
    } else {
      this.running = { uuids };
      this.denied = false;
      this.lastText = "";
      this.o.onEvent({ type: "init", sessionId: this.ref().sessionId, model: this.model ?? "", tools: [], ...(this.o.permissionMode ? { permissionMode: this.o.permissionMode } : {}) });
    }
    this.o.onEvent({ type: "answering", uuids });
    for (const u of uuids) this.o.onEvent({ type: "words", uuid: u, state: "read" });
    const prompt: unknown[] = [];
    for (const b of batch) {
      prompt.push({ type: "text", text: b.text });
      for (const img of b.images ?? []) prompt.push({ type: "image", mimeType: img.mediaType, data: img.data });
    }
    const mine = ++this.prompts;
    let stop = "end_turn";
    let error = "";
    try {
      const r: any = await this.peer.request("session/prompt", { sessionId: this.acpId, prompt });
      stop = String(r?.stopReason ?? "end_turn");
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    // A later prompt took the turn over: it ends the turn.
    if (mine !== this.prompts) return;
    this.endTurn(!!error, error, stop);
  }

  // A turn ended (or its process did): what it said is closed, the result reported, and the next words go in.
  private endTurn(isError: boolean, error: string, stop = "end_turn"): void {
    const turn = this.running;
    if (!turn) return;
    this.flushReply();
    // Refused a step, it stops on the spot without a word: the owner sees why.
    if (!isError && this.denied && !this.lastText) {
      const id = newId("m_");
      const words = t("acp.deniedStopped");
      this.o.onEvent({ type: "assistant_text", text: words, parentToolUseId: null, messageId: id });
      this.transcripts.append(this.ref(), { type: "assistant", uuid: id, ts: Date.now(), text: words });
      this.lastText = words;
    }
    this.running = null;
    this.steps.clear();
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
      ...(stop === "refusal" ? { errorCategory: "refusal" } : {}),
    });
    if (!this._closed) void this.pump();
  }

  private flushReply(): void {
    if (this.quiet) clearTimeout(this.quiet);
    this.quiet = null;
    if (!this.reply.text.trim()) {
      this.reply = { id: "", text: "" };
      return;
    }
    const { id, text } = this.reply;
    this.o.onEvent({ type: "assistant_text", text, parentToolUseId: null, messageId: id });
    this.transcripts.append(this.ref(), { type: "assistant", uuid: id, ts: Date.now(), text, ...(this.model ? { model: this.model } : {}) });
    this.lastText = text;
    this.reply = { id: "", text: "" };
  }

  private onNotification(method: string, p: any): void {
    if (method !== "session/update") return;
    const u = p?.update ?? {};
    switch (u.sessionUpdate) {
      case "agent_message_chunk": {
        const text = u.content?.type === "text" ? String(u.content.text ?? "") : "";
        if (!text) return;
        if (!this.reply.id) this.reply.id = newId("m_");
        // (Replies show whole: the text block goes out when it ends.)
        this.reply.text += text;
        // Words while a step runs (its answer to words sent mid-turn): out once they pause, not after the step.
        if (this.steps.size) {
          if (this.quiet) clearTimeout(this.quiet);
          this.quiet = setTimeout(() => this.flushReply(), QUIET_MS);
        }
        return;
      }
      case "tool_call": {
        this.flushReply();
        this.steps.add(String(u.toolCallId));
        const k = asKnownTool(u);
        this.o.onEvent({ type: "tool_start", name: k.name, parentToolUseId: null });
        this.o.onEvent({ type: "tool_use", id: String(u.toolCallId), name: k.name, input: k.input, parentToolUseId: null });
        return;
      }
      case "tool_call_update":
        if (u.status === "completed" || u.status === "failed") {
          this.steps.delete(String(u.toolCallId));
          this.o.onEvent({ type: "tool_result", toolUseId: String(u.toolCallId), content: textOf(u.content) || (u.rawOutput ? JSON.stringify(u.rawOutput).slice(0, 2000) : ""), isError: u.status === "failed", parentToolUseId: null });
        }
        return;
      case "usage_update":
        if (typeof u.used === "number") this.context.used = u.used;
        if (typeof u.size === "number") this.context.size = u.size;
        return;
      case "available_commands_update":
        this.o.onEvent({ type: "commands", commands: (u.availableCommands ?? []).map((c: any) => ({ name: String(c.name), description: String(c.description ?? "") })) });
        return;
      case "config_option_update":
      case "current_mode_update":
        if (u.currentModeId) this.o.onEvent({ type: "mode", mode: String(u.currentModeId) });
        return;
      default:
        return;
    }
  }

  private async onRequest(method: string, p: any): Promise<unknown> {
    if (method === "session/request_permission") return this.permission(p);
    if (method === "elicitation/create") return this.form(p);
    throw new Error(`unsupported: ${method}`);
  }

  private ask(req: Omit<Parameters<SessionOptions["canUseTool"]>[0], "signal">): Promise<PermissionDecision> {
    const ac = new AbortController();
    this.aborts.add(ac);
    return this.o.canUseTool({ ...req, signal: ac.signal }).finally(() => this.aborts.delete(ac));
  }

  private async permission(p: any): Promise<unknown> {
    const call = p?.toolCall ?? {};
    const k = asKnownTool(call);
    const options: any[] = p?.options ?? [];
    const pick = (kind: string) => options.find((o) => o.kind === kind)?.optionId ?? options.find((o) => String(o.kind).startsWith(kind.split("_")[0]!))?.optionId;
    // Palo's own tools never ask the owner (as with Claude Code's allowedTools).
    const own = /^mcp[_]+paloally[_]+/i.test(String(call.name ?? ""));
    const d = own ? ({ behavior: "allow" } as const) : await this.ask({ toolName: k.name, input: k.input, toolUseId: String(call.toolCallId ?? ""), title: call.title });
    if (d.behavior === "allow") return { outcome: { outcome: "selected", optionId: pick("allow_once") ?? options[0]?.optionId } };
    this.denied = true;
    const reject = pick("reject_once");
    return reject ? { outcome: { outcome: "selected", optionId: reject } } : { outcome: { outcome: "cancelled" } };
  }

  // A form (Antigravity's questions): each property a question, its oneOf the choices.
  private async form(p: any): Promise<unknown> {
    const props: Record<string, any> = p?.requestedSchema?.properties ?? {};
    const keys = Object.keys(props).filter((k) => !k.endsWith("_other"));
    const questions = keys.map((k) => {
      const s = props[k];
      // (Antigravity marks its suggestion "(Recommended)" in the choice's words; the card shows them plain.)
      const plain = (t: unknown) => String(t ?? "").replace(/^\s*\(recommended\)\s*/i, "").replace(/\s*\(recommended\)\s*$/i, "");
      const choices: { const: string; title: string }[] = (s.oneOf ?? s.anyOf ?? []).map((c: any) => ({ const: String(c.const), title: plain(c.title ?? c.const) }));
      const items = s.items?.anyOf ?? s.items?.oneOf;
      return {
        key: k,
        multi: s.type === "array",
        choices: choices.length ? choices : (items ?? []).map((c: any) => ({ const: String(c.const), title: String(c.title ?? c.const) })),
        question: String(s.title ?? s.description ?? p?.message ?? ""),
      };
    });
    const d = await this.ask({
      toolName: vocabulary.ask,
      input: { questions: questions.map((q) => ({ question: q.question, header: "", options: q.choices.map((c: { title: string }) => ({ label: c.title, description: "" })), multiSelect: q.multi })) },
      toolUseId: String(p?.toolCallId ?? ""),
    });
    if (d.behavior !== "allow") return { action: "decline" };
    const answers = ((d.updatedInput ?? {}) as any).answers ?? {};
    const content: Record<string, unknown> = {};
    for (const q of questions) {
      const said = String(answers[q.question] ?? "").trim();
      if (!said) continue;
      const labels = q.multi ? said.split(/,\s*/) : [said];
      const consts = labels.map((l) => q.choices.find((c: { title: string; const: string }) => c.title === l)?.const).filter(Boolean) as string[];
      if (consts.length) content[q.key] = q.multi ? consts : consts[0];
      else if (props[`${q.key}_other`]) content[`${q.key}_other`] = said; // the owner's own words
      else content[q.key] = said;
    }
    return { action: "accept", content };
  }

  async interrupt(): Promise<void> {
    for (const ac of this.aborts) ac.abort();
    this.queue = [];
    if (this.acpId) this.peer.notify("session/cancel", { sessionId: this.acpId });
  }

  async stopTask(): Promise<void> {}

  async setModel(model?: string): Promise<void> {
    if (!model || !this.acpId) return;
    await this.peer.request("session/set_config_option", { sessionId: this.acpId, configId: "model", value: model });
    this.model = model;
  }

  async setEffort(effort?: string): Promise<void> {
    if (!effort || !this.acpId) return;
    await this.peer.request("session/set_config_option", { sessionId: this.acpId, configId: "thought_level", value: effort });
    this.o.onEvent({ type: "effort", level: effort });
  }

  async setPermissionMode(mode: string): Promise<void> {
    if (!this.acpId) return;
    await this.peer.request("session/set_mode", { sessionId: this.acpId, modeId: mode });
    this.o.onEvent({ type: "mode", mode });
  }

  close(): void {
    if (this._closed) return;
    this._closed = true;
    if (this.quiet) clearTimeout(this.quiet);
    for (const ac of this.aborts) ac.abort();
    this.tools?.close();
    this.peer.kill();
  }
}

export function acpTranscriptExists(transcripts: OwnTranscripts, sessionId: string): boolean {
  return existsSync(transcripts.path({ sessionId, cwd: "" }));
}
