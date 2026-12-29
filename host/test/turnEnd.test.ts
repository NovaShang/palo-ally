// When a session's work is over (agent/session.ts, "the end of its work"):
// a result may leave out words it answered, or never come; what the harness
// says of the words (words: read, done) and of itself (state: idle) then ends
// the turn, so an agent that has finished isn't shown at work for good.
import { afterAll, afterEach, describe, expect, test } from "bun:test";
import { mapMessage, sessionOptions } from "../src/harness/claude/driver.ts";
import type { HarnessEvent } from "../src/harness/types.ts";
import { timing } from "../src/agent/turn.ts";
import { both, cleanupBoth, result } from "./bothRuntimes.ts";
import { tick } from "./helpers.ts";

afterAll(cleanupBoth);
afterEach(() => void (timing.takenMs = 30_000));

const hold = async () => new Promise<void>(() => {}); // the harness takes the words; the test answers
const idle: HarnessEvent = { type: "state", idle: true };
const running: HarnessEvent = { type: "state", idle: false };
const words = (uuid: string, state: "queued" | "read" | "done"): HarnessEvent => ({ type: "words", uuid, state });
const say = (text: string): HarnessEvent => ({ type: "assistant_text", text, parentToolUseId: null, messageId: `msg_${text}` });
const init = (sessionId: string): HarnessEvent => ({ type: "init", sessionId, model: "m", tools: [] });

describe("an agent", () => {
  async function setup() {
    const t = both({ palScript: hold });
    const a = await t.agent();
    const s = t.driver.pals.at(-1)!;
    const lines: string[] = [];
    (t.pal(a.id) as any).d.log = (l: string) => lines.push(l);
    const send = async (text: string) => {
      await t.call("pals.send", { id: a.id, text });
      return s.sentUuids.at(-1)!;
    };
    const emit = (...es: HarnessEvent[]) => es.forEach((e) => s.opts.onEvent(e));
    const missed = () => lines.filter((l) => /idle, but|left out/.test(l));
    return { ...t, id: a.id, s, send, emit, missed, status: () => t.statusOf(a.id), attention: () => t.attentionOf(a.id), done: () => t.hub.pals.stopAndWait() };
  }

  test("as Claude Code normally does it (2.1.355): the result ends the turn, its idle adds nothing and nothing is logged", async () => {
    const t = await setup();
    const a = await t.send("一");
    t.emit(running, words(a, "queued"), words(a, "read"), init(t.s.sessionId), say("好"));
    expect(t.status()).toBe("busy");
    t.emit(result(t.s.sessionId, [a]));
    expect(t.status()).toBe("idle");
    expect(t.attention()).toBe("done");
    const finishedAt = t.pal(t.id).rec.finishedAt;
    await tick(5);
    t.emit(words(a, "done"), idle);
    expect(t.status()).toBe("idle");
    expect(t.pal(t.id).rec.finishedAt).toBe(finishedAt);
    expect(t.missed()).toEqual([]);
    await t.done();
  });

  test("a result that leaves out words taken mid-turn: those the harness said it was done with are answered with it", async () => {
    const t = await setup();
    const a = await t.send("一");
    t.emit(running, words(a, "read"), init(t.s.sessionId));
    const b = await t.send("顺便");
    t.emit(words(b, "queued"), words(b, "read"), say("都好了"), words(b, "done"), result(t.s.sessionId, [a]));
    expect(t.status()).toBe("idle");
    expect(t.attention()).toBe("done");
    await t.done();
  });

  test("left out, and done with only after the result (a background agent keeps it from idle): finished then", async () => {
    const t = await setup();
    const a = await t.send("一");
    t.emit(running, words(a, "read"), init(t.s.sessionId));
    const b = await t.send("顺便");
    t.emit(words(b, "read"), say("都好了"), result(t.s.sessionId, [a]));
    expect(t.status()).toBe("busy");
    t.emit(words(b, "done"));
    expect(t.status()).toBe("idle");
    expect(t.attention()).toBe("done");
    expect(t.missed()).toHaveLength(1);
    await t.done();
  });

  test("left out and never said to be done: idle ends it, as finished, and the log says what was missed (no contents)", async () => {
    const t = await setup();
    const a = await t.send("一");
    t.emit(running, words(a, "read"), init(t.s.sessionId));
    const b = await t.send("机密的话");
    t.emit(words(b, "read"), say("都好了"), result(t.s.sessionId, [a]));
    expect(t.status()).toBe("busy");
    t.emit(idle);
    expect(t.status()).toBe("idle");
    expect(t.attention()).toBe("done");
    expect(t.missed()).toHaveLength(1);
    expect(t.missed()[0]).toContain(`${b.slice(0, 8)} read`);
    expect(t.missed()[0]).toContain(`result(${a.slice(0, 8)})`);
    expect(t.missed()[0]).not.toContain("机密");
    expect(t.missed()[0]).not.toContain("都好了");
    await t.done();
  });

  test("a result that never comes: idle ends the turn, as finished", async () => {
    const t = await setup();
    const a = await t.send("一");
    t.emit(running, words(a, "read"), init(t.s.sessionId), say("好了"));
    expect(t.status()).toBe("busy");
    t.emit(idle);
    expect(t.status()).toBe("idle");
    expect(t.attention()).toBe("done");
    expect(t.missed()).toHaveLength(1);
    // the next words work as usual
    const b = await t.send("二");
    expect(t.status()).toBe("busy");
    t.emit(running, words(b, "read"), init(t.s.sessionId), say("好"), result(t.s.sessionId, [b]), idle);
    expect(t.status()).toBe("idle");
    expect(t.missed()).toHaveLength(1);
    await t.done();
  });

  test("words sent as it goes idle: still in flight, answered by their own turn", async () => {
    const t = await setup();
    const a = await t.send("一");
    t.emit(running, words(a, "read"), init(t.s.sessionId), say("好"));
    const b = await t.send("二");
    t.emit(result(t.s.sessionId, [a]), words(a, "done"), idle);
    expect(t.status()).toBe("busy");
    t.emit(running, words(b, "queued"), words(b, "read"), init(t.s.sessionId), say("也好"));
    expect(t.status()).toBe("busy");
    t.emit(result(t.s.sessionId, [b]), words(b, "done"), idle);
    expect(t.status()).toBe("idle");
    expect(t.missed()).toEqual([]);
    await t.done();
  });

  test("words it never takes: not at work for good; unless it went to work meanwhile", async () => {
    timing.takenMs = 40;
    const t = await setup();
    const a = await t.send("一");
    t.emit(running, words(a, "read"), init(t.s.sessionId), say("好"));
    await t.send("丢了的");
    t.emit(result(t.s.sessionId, [a]), idle);
    expect(t.status()).toBe("busy");
    await tick(80);
    expect(t.status()).toBe("idle");
    expect(t.missed()[0]).toContain("never taken");
    // taken late: it stays at work
    const c = await t.send("三");
    t.emit(idle, running, words(c, "queued"));
    await tick(80);
    expect(t.status()).toBe("busy");
    await t.done();
  });

  test("a result that lists nothing (a background task's turn): words it hadn't read yet aren't taken for answered", async () => {
    const t = await setup();
    const a = await t.send("一");
    t.emit(running, words(a, "read"), init(t.s.sessionId), result(t.s.sessionId, [a]), idle);
    t.emit(running, init(t.s.sessionId), say("后台的跑完了"));
    const b = await t.send("二");
    t.emit(words(b, "queued"), result(t.s.sessionId));
    expect(t.status()).toBe("busy");
    t.emit(words(b, "read"), init(t.s.sessionId), result(t.s.sessionId, [b]), idle);
    expect(t.status()).toBe("idle");
    await t.done();
  });

  test("something said while it's idle (a command's own output) is shown and doesn't open a turn", async () => {
    const t = await setup();
    const a = await t.send("一");
    t.emit(running, words(a, "read"), init(t.s.sessionId), result(t.s.sessionId, [a]), idle);
    t.emit(init(t.s.sessionId), say("改好名了"));
    expect(t.status()).toBe("idle");
    expect(t.said(t.id)).toContain("assistant:改好名了");
    t.emit(running, init(t.s.sessionId));
    expect(t.status()).toBe("busy");
    await t.done();
  });

  test("stopped, and the harness only goes idle: idle, and not shown as finished", async () => {
    const t = await setup();
    const a = await t.send("一");
    t.emit(running, words(a, "read"), init(t.s.sessionId), say("写到一半"));
    const seen = t.attention();
    const stop = t.call("pals.stop", { id: t.id });
    t.emit(idle);
    await stop;
    expect(seen).toBe("working");
    expect(t.status()).toBe("idle");
    expect(t.attention()).toBe("idle");
    await t.done();
  });
});

describe("the assistant", () => {
  function setup() {
    const t = both({ script: hold });
    const u = t.hub.userMessage("一", "app")!;
    const s = t.driver.last!;
    const emit = (...es: HarnessEvent[]) => es.forEach((e) => s.opts.onEvent(e));
    return { ...t, a: u.uuid!, s, emit };
  }

  test("a result that never comes: idle ends the turn, its reply is the owner's, and what waited goes", async () => {
    const t = setup();
    t.hub.conversation.enqueue({ text: "[x] 定时的", origin: "schedule", proactive: true });
    t.emit(running, words(t.a, "read"), say("好了"));
    expect(t.hub.status().busy).toBe(true);
    expect(t.s.sent).toHaveLength(1);
    t.emit(idle);
    expect(t.replies().map((m) => `${m.text}:${!!m.proactive}`)).toEqual(["好了:false"]);
    expect(t.s.sent).toHaveLength(2);
    // sent as it went idle: its own turn isn't over before the harness gets to it
    t.emit(idle);
    expect(t.hub.status().busy).toBe(true);
    const p = t.s.sentUuids[1]!;
    t.emit(running, words(p, "read"), say("[skip]"), result(t.s.sessionId, [p]), words(p, "done"), idle);
    expect(t.hub.conversation.quiet).toBe(true);
  });

  test("words a result left out: idle takes them off and the queue goes on", async () => {
    const t = setup();
    const b = t.hub.userMessage("二", "app")!.uuid!;
    t.hub.conversation.enqueue({ text: "[x] 定时的", origin: "schedule", proactive: true });
    t.emit(running, words(t.a, "read"), words(b, "read"), say("都好"), result(t.s.sessionId, [t.a]));
    expect(t.hub.status().busy).toBe(false);
    expect(t.s.sent).toHaveLength(2);
    t.emit(idle);
    expect(t.s.sent).toHaveLength(3);
  });
});

test("Claude Code is asked to say where it stands, and what it says is read", () => {
  const st = { lastCost: 0, contextTokens: 0 };
  const read = (state: string) => mapMessage({ type: "system", subtype: "session_state_changed", state } as any, st);
  expect(read("idle")).toEqual([{ type: "state", idle: true }]);
  expect(read("running")).toEqual([{ type: "state", idle: false }]);
  expect(read("requires_action")).toEqual([{ type: "state", idle: false }]);
  const env = (sessionOptions({ cwd: "/", permissionMode: "auto", baseEnv: {}, onEvent: () => {}, canUseTool: async () => ({ behavior: "deny", message: "" }) } as any) as any).env;
  expect(env.CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS).toBe("1");
});
