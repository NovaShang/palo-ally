import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CodexSession, codexThreadOf, setCodexThread } from "../src/harness/codex/session.ts";
import { entriesOf } from "../src/harness/codex/directory.ts";
import { configuredModel } from "../src/harness/codex/index.ts";
import { OwnTranscripts } from "../src/harness/own/transcript.ts";
import type { HarnessEvent, PermissionDecision, SessionOptions } from "../src/harness/types.ts";

const FAKE = join(import.meta.dir, "fixtures", "fakeCodex.ts");

function start(o: Partial<SessionOptions> & { answer?: (req: any) => PermissionDecision } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "codex-test-"));
  const log = join(dir, "requests.jsonl");
  const transcripts = new OwnTranscripts(join(dir, "transcripts"));
  const events: HarnessEvent[] = [];
  const asked: any[] = [];
  const session = new CodexSession(
    { command: process.execPath, args: [FAKE], env: { FAKE_CODEX_LOG: log } },
    {
      cwd: dir,
      permissionMode: "workspace-write",
      sessionId: "s1",
      appendSystemPrompt: "PALO RULES",
      canUseTool: async (req) => {
        asked.push(req);
        return o.answer ? o.answer(req) : { behavior: "allow" };
      },
      onEvent: (e) => events.push(e),
      ...o,
    },
    transcripts,
    null,
  );
  const requests = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const results = () => events.filter((e) => e.type === "result") as Extract<HarnessEvent, { type: "result" }>[];
  const until = async (f: () => boolean) => {
    for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 20));
    expect(f()).toBe(true);
  };
  return { session, events, asked, requests, results, until, transcripts, dir };
}

describe("an agent on Codex", () => {
  test("opens a thread with Palo's rules, its tools never asking, approvals to the owner; a turn's reply and context come back", async () => {
    const t = start();
    await t.session.ready();
    const open = t.requests().find((r) => r.method === "thread/start")!.params;
    expect(open.developerInstructions).toBe("PALO RULES");
    expect(open.approvalsReviewer).toBe("user");
    expect(open.sandbox).toBe("workspace-write");
    expect(codexThreadOf(t.transcripts, "s1")).toBe("th-new");
    t.session.send("hi there", "u1");
    await t.until(() => t.results().length === 1);
    const r = t.results()[0]!;
    expect(r.isError).toBe(false);
    expect(r.text).toBe("hello: hi there");
    expect(r.consumedUuids).toEqual(["u1"]);
    expect(r.contextTokens).toBe(1234);
    expect(r.contextWindow).toBe(272000);
    const turn = t.requests().find((x) => x.method === "turn/start")!.params;
    expect(turn.sandboxPolicy.type).toBe("workspaceWrite");
    expect(turn.sandboxPolicy.writableRoots).toEqual([t.dir]);
    // Its models, the hidden ones left out.
    const models = t.events.find((e) => e.type === "models") as any;
    expect(models.models.map((m: any) => m.value)).toEqual(["gpt-fake"]);
    expect(t.transcripts.read({ sessionId: "s1", cwd: "" }).map((e) => e.type)).toEqual(["user", "assistant"]);
    t.session.close();
  });

  test("a command it wants to run is the owner's card, with the command as typed; refused, it says it stopped", async () => {
    const t = start({ answer: () => ({ behavior: "deny", message: "no" }) });
    t.session.send("run something", "u1");
    await t.until(() => t.results().length === 1);
    expect(t.asked[0].toolName).toBe("Bash");
    expect(t.asked[0].input.command).toBe("touch x");
    expect(t.requests().find((r) => r.approval)!.approval.decision).toBe("decline");
    expect(t.results()[0]!.text).toContain("拒绝");
    t.session.close();
  });

  test("its question is the owner's question card; the plain choice picked goes back as it named it", async () => {
    const t = start({ answer: (req) => ({ behavior: "allow", updatedInput: { answers: { [req.input.questions[0].question]: "Blue" } } }) });
    t.session.send("ask me", "u1");
    await t.until(() => t.results().length === 1);
    expect(t.asked[0].input.questions[0].options.map((o: any) => o.label)).toEqual(["Blue", "Green"]);
    expect(t.results()[0]!.text).toBe("chose Blue (Recommended)");
    t.session.close();
  });

  test("words while it works go into the running turn; stop interrupts it", async () => {
    const t = start();
    t.session.send("slow work", "u1");
    await t.until(() => t.requests().some((r) => r.method === "turn/start"));
    await new Promise((r) => setTimeout(r, 100));
    t.session.send("also this, then finish", "u2");
    await t.until(() => t.results().length === 1);
    expect(t.requests().filter((r) => r.method === "turn/start")).toHaveLength(1);
    expect(t.results()[0]!.text).toBe("done with also this, then finish");
    expect(t.results()[0]!.consumedUuids).toEqual(["u1", "u2"]);
    t.session.send("slow again", "u3");
    await t.until(() => t.requests().filter((r) => r.method === "turn/start").length === 2);
    await new Promise((r) => setTimeout(r, 100));
    await t.session.interrupt();
    await t.until(() => t.results().length === 2);
    expect(t.requests().some((r) => r.method === "turn/interrupt")).toBe(true);
    t.session.close();
  });

  test("stopped while a command of its runs, its process ends and comes back on the same thread", async () => {
    const t = start();
    t.session.send("busy with a command", "u1");
    await t.until(() => t.requests().some((r) => r.method === "turn/start"));
    await new Promise((r) => setTimeout(r, 100));
    await t.session.interrupt();
    expect(t.results()).toHaveLength(1);
    expect(t.requests().some((r) => r.method === "thread/resume" && r.params.threadId === "th-new")).toBe(true);
    expect(t.session.closed).toBe(false);
    t.session.send("hi after", "u2");
    await t.until(() => t.results().length === 2);
    expect(t.results()[1]!.text).toBe("hello: hi after");
    t.session.close();
  });

  test("/compact is its own compaction; the next words start a turn on the model and mode now chosen", async () => {
    const t = start();
    t.session.send("/compact", "c1");
    await t.until(() => t.results().length === 1);
    expect(t.events.some((e) => e.type === "compact" && e.trigger === "manual")).toBe(true);
    expect(t.transcripts.read({ sessionId: "s1", cwd: "" })).toHaveLength(0);
    await t.session.setModel("gpt-other");
    await t.session.setEffort("low");
    await t.session.setPermissionMode("danger-full-access");
    t.session.send("hi", "u1");
    await t.until(() => t.results().length === 2);
    const turn = t.requests().find((r) => r.method === "turn/start")!.params;
    expect(turn.model).toBe("gpt-other");
    expect(turn.effort).toBe("low");
    expect(turn.approvalPolicy).toBe("never");
    expect(turn.sandboxPolicy.type).toBe("dangerFullAccess");
    t.session.close();
  });

  test("a failed turn says why", async () => {
    const t = start();
    t.session.send("fail now", "u1");
    await t.until(() => t.results().length === 1);
    expect(t.results()[0]!.isError).toBe(true);
    expect(t.results()[0]!.text).toBe("usage limit reached");
    t.session.close();
  });

  test("resumed, it goes on in the thread it was on, with Palo's rules again", async () => {
    const dir = mkdtempSync(join(tmpdir(), "codex-resume-"));
    const transcripts = new OwnTranscripts(join(dir, "transcripts"));
    setCodexThread(transcripts, "s9", "th-old");
    const log = join(dir, "requests.jsonl");
    const s = new CodexSession(
      { command: process.execPath, args: [FAKE], env: { FAKE_CODEX_LOG: log } },
      { cwd: dir, permissionMode: "read-only", resumeSessionId: "s9", appendSystemPrompt: "RULES", canUseTool: async () => ({ behavior: "allow" }), onEvent: () => {} },
      transcripts,
      null,
    );
    await s.ready();
    const resume = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)).find((r) => r.method === "thread/resume")!.params;
    expect(resume.threadId).toBe("th-old");
    expect(resume.developerInstructions).toBe("RULES");
    expect(resume.sandbox).toBe("read-only");
    s.close();
  });
});

describe("Codex's own conversations", () => {
  test("a thread's turns become Palo's transcript: the owner's words and its replies, in order", () => {
    const e = entriesOf([
      { startedAt: 100, completedAt: 105, items: [{ type: "userMessage", content: [{ type: "text", text: "hi" }] }, { type: "commandExecution" }, { type: "agentMessage", id: "a1", text: "hello" }] },
      { startedAt: 0, items: [{ type: "userMessage", content: [{ type: "text", text: "again" }] }] },
    ]);
    expect(e.map((x) => [x.type, x.text])).toEqual([["user", "hi"], ["assistant", "hello"], ["user", "again"]]);
    expect(e[0]!.ts).toBe(100_000);
    expect(e[2]!.ts).toBeGreaterThan(e[1]!.ts);
  });

  test("the model its config starts on is read from the top of config.toml only", () => {
    expect(configuredModel('model = "gpt-5.6-sol"\nmodel_reasoning_effort = "high"\n[profiles.x]\nmodel = "other"')).toBe("gpt-5.6-sol");
    expect(configuredModel('[profiles.x]\nmodel = "other"')).toBeUndefined();
  });
});
