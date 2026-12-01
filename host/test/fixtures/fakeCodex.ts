// A stand-in for `codex app-server`: the requests it gets go to $FAKE_CODEX_LOG
// (a JSON line each); words in a turn decide what it does.
import { appendFileSync } from "node:fs";

const log = (m: unknown) => process.env.FAKE_CODEX_LOG && appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify(m) + "\n");
const out = (m: unknown) => process.stdout.write(JSON.stringify(m) + "\n");
const note = (method: string, params: unknown) => out({ method, params });
let nextId = 1000;
const waiting = new Map<number, (r: any) => void>();
const ask = (method: string, params: unknown) => new Promise<any>((r) => { const id = nextId++; waiting.set(id, r); out({ id, method, params }); });
let thread = "th-new";
let turnN = 0;
let live: { id: string; end: (status: string) => void; steered: string[] } | null = null;
const said = (turn: string, text: string) => note("item/completed", { threadId: thread, turnId: turn, item: { type: "agentMessage", id: `msg-${turn}-${text.length}`, text, phase: "final_answer" } });

async function runTurn(id: string, text: string) {
  note("turn/started", { threadId: thread, turn: { id, status: "inProgress", items: [] } });
  const done = (status = "completed", error?: string) => {
    note("thread/tokenUsage/updated", { threadId: thread, turnId: id, tokenUsage: { last: { totalTokens: 1234 }, total: { totalTokens: 5000 }, modelContextWindow: 272000 } });
    note("turn/completed", { threadId: thread, turn: { id, status, ...(error ? { error: { message: error } } : {}) } });
    live = null;
  };
  if (text.includes("run")) {
    note("item/started", { threadId: thread, turnId: id, item: { type: "commandExecution", id: "exec-1", command: "/bin/zsh -lc 'touch x'", commandActions: [{ type: "unknown", command: "touch x" }], status: "inProgress" } });
    const r = await ask("item/commandExecution/requestApproval", { threadId: thread, turnId: id, itemId: "exec-1", command: "/bin/zsh -lc 'touch x'", commandActions: [{ type: "unknown", command: "touch x" }], reason: "outside" });
    log({ approval: r });
    note("item/completed", { threadId: thread, turnId: id, item: { type: "commandExecution", id: "exec-1", command: "touch x", status: r.decision === "accept" ? "completed" : "declined", aggregatedOutput: "", exitCode: r.decision === "accept" ? 0 : null } });
    if (r.decision === "accept") said(id, "ran it");
    return done();
  }
  if (text.includes("ask")) {
    const r = await ask("item/tool/requestUserInput", { threadId: thread, turnId: id, itemId: "q-1", questions: [{ id: "color", header: "Color", question: "Which color?", isOther: true, options: [{ label: "Blue (Recommended)", description: "" }, { label: "Green", description: "" }] }] });
    log({ answers: r });
    said(id, `chose ${r.answers?.color?.answers?.[0]}`);
    return done();
  }
  if (text.includes("busy")) {
    note("item/started", { threadId: thread, turnId: id, item: { type: "commandExecution", id: "exec-busy", command: "sleep 60", status: "inProgress" } });
  }
  if (text.includes("slow") || text.includes("busy")) {
    live = { id, steered: [], end: (status) => { if (status === "completed") said(id, `done with ${live?.steered.join("+") || "nothing"}`); done(status); } };
    return;
  }
  if (text.includes("fail")) return done("failed", "usage limit reached");
  said(id, `hello: ${text}`);
  done();
}

let buf = "";
process.stdin.on("data", (d) => {
  buf += d;
  let i: number;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const m = JSON.parse(line);
    if (m.id != null && !m.method) { waiting.get(m.id)?.(m.result); waiting.delete(m.id); continue; }
    log({ method: m.method, params: m.params });
    const reply = (result: unknown) => m.id != null && out({ id: m.id, result });
    switch (m.method) {
      case "initialize": reply({ userAgent: "fake" }); break;
      case "thread/start": thread = "th-new"; reply({ thread: { id: thread }, model: "gpt-fake", reasoningEffort: "high" }); break;
      case "thread/resume": thread = m.params.threadId; reply({ thread: { id: thread }, model: "gpt-fake" }); break;
      case "model/list": reply({ data: [{ model: "gpt-fake", displayName: "GPT Fake", hidden: false, supportedReasoningEfforts: [{ reasoningEffort: "low" }, { reasoningEffort: "high" }] }, { model: "gpt-hidden", hidden: true, supportedReasoningEfforts: [] }] }); break;
      case "turn/start": { const id = `turn-${++turnN}`; reply({ turn: { id } }); void runTurn(id, m.params.input.map((x: any) => x.text ?? "").join(" ")); break; }
      case "turn/steer":
        if (!live || live.id !== m.params.expectedTurnId) { out({ id: m.id, error: { code: -32600, message: "no active turn" } }); break; }
        live.steered.push(m.params.input.map((x: any) => x.text).join(" "));
        reply({ turnId: live.id });
        if (live.steered.some((s) => s.includes("finish"))) live.end("completed");
        break;
      case "turn/interrupt": reply({}); live?.end("interrupted"); break;
      case "thread/compact/start": {
        reply({});
        const id = `turn-${++turnN}`;
        note("turn/started", { threadId: thread, turn: { id } });
        note("thread/compacted", { threadId: thread, turnId: id });
        note("turn/completed", { threadId: thread, turn: { id, status: "completed" } });
        break;
      }
      default: if (m.id != null) reply({});
    }
  }
});
