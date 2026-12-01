import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AntigravityHarness, AGY_QUIET_MS } from "../src/harness/antigravity/index.ts";
import { Replay, type AcpListed } from "../src/harness/acp/directory.ts";
import { acpSessionOf } from "../src/harness/acp/session.ts";
import { DshHarness } from "../src/harness/dsh/index.ts";
import type { OwnEntry } from "../src/harness/own/transcript.ts";

const map = { pal: "pal_1", assistantName: "Palo", paloName: "Palo" };

// ---------------- DeepSeek Harness: its logs on disk ----------------

/** A dsh home with one conversation in `cwd`, its log written as dsh writes it (zstd JSONL). */
function dshHome(o: { id: string; cwd: string; delegated?: boolean; old?: boolean }) {
  const home = mkdtempSync(join(tmpdir(), "palo-dshhome-"));
  const dir = join(home, "sessions", `-${o.cwd.replace(/\//g, "-")}--`, o.id);
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now() - 3600_000;
  const lines = [
    { type: "session", version: 4, id: o.id, createdAt: t0, cwd: o.cwd, isSeeded: false, delegationDepth: o.delegated ? 1 : 0 },
    { type: "user/message", seq: 8, time: t0 + 1, data: { content: [{ type: "text", text: "make note.txt; the secret is MANGO" }], source: { kind: "user" }, role: "user", id: "u-1" } },
    { type: "user/message", seq: 9, time: t0 + 2, data: { content: [{ type: "text", text: "<system-reminder>cwd</system-reminder>" }], source: { kind: "system-reminder" }, role: "user" } },
    { type: "session/title", seq: 13, time: t0 + 3, data: { title: "make note.txt; the" } },
    { type: "assistant/message", seq: 17, time: t0 + 4, data: { message: { role: "assistant", content: [{ type: "reasoning", text: "hm" }, { type: "tool-call", id: "c1", name: "write", arguments: "{}" }] } } },
    { type: "session/title", seq: 22, time: t0 + 5, data: { title: "Note with the secret" } },
    { type: "assistant/message", seq: 24, time: t0 + 6, data: { message: { role: "assistant", content: [{ type: "text", text: "Done, MANGO noted." }], source: { kind: "model", model: "deepseek-v4-flash" } }, id: "a-1" } },
    { type: "compaction/end", seq: 30, time: t0 + 7, data: {} },
    { type: "turn/end", seq: 31, time: t0 + 8, data: { reason: { kind: "completed" } } },
  ];
  const log = join(dir, "session.v4.jsonl.zstd");
  writeFileSync(log, Bun.zstdCompressSync(Buffer.from(lines.map((l) => JSON.stringify(l)).join("\n") + "\n")));
  writeFileSync(join(dir, "session.lock"), "");
  if (o.old) utimesSync(log, new Date(t0), new Date(t0));
  return { home, dir, log };
}

function dsh(home: string, holders: (p: string) => Promise<number[] | null>) {
  const state = mkdtempSync(join(tmpdir(), "palo-dshstate-"));
  return new DshHarness({ state, run: state, bin: "/bin/true", launch: { env: { DSH_HOME: home } }, holders });
}

describe("DeepSeek Harness' own conversations", () => {
  test("listed from its logs: its folder, its last title, not its subagents'", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "palo-dshcwd-"));
    const { home } = dshHome({ id: "session-abc", cwd });
    const sub = dshHome({ id: "sub-1", cwd, delegated: true });
    const h = dsh(home, async () => []);
    const list = await h.sessions.recent.list({ limit: 10, includeProgrammatic: false });
    expect(list.map((i) => [i.sessionId, i.cwd, i.summary, i.firstPrompt])).toEqual([["session-abc", cwd, "Note with the secret", "make note.txt; the secret is MANGO"]]);
    expect((await h.sessions.recent.info("session-abc"))?.cwd).toBe(cwd);
    expect(await h.sessions.recent.info("nope")).toBeUndefined();
    expect(await dsh(sub.home, async () => []).sessions.recent.list({ limit: 10, includeProgrammatic: false })).toEqual([]);
  });

  test("taken over: refused while a process holds it, else its conversation is Palo's under the same id", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "palo-dshcwd-"));
    const { home, dir } = dshHome({ id: "session-abc", cwd });
    let held: number[] | null = [4242];
    const asked: string[] = [];
    const h = dsh(home, async (p) => (asked.push(p), held));
    const ref = { sessionId: "session-abc", cwd };
    await expect(h.sessions.adopting!(ref)).rejects.toThrow("4242");
    expect(asked).toEqual([join(dir, "session.lock")]);
    expect(h.history.exists(ref)).toBe(false);
    // Can't tell (no lsof), and it changed a moment ago: refused too.
    held = null;
    await expect(h.sessions.adopting!(ref)).rejects.toThrow();
    held = [];
    await h.sessions.adopting!(ref);
    const page = await h.history.page(ref, { map, pick: (all) => all, limit: 50 });
    expect(page.map((m) => [m.role, m.text])).toEqual([
      ["user", "make note.txt; the secret is MANGO"],
      ["assistant", "Done, MANGO noted."],
      ["system", expect.any(String)],
    ]);
    expect(h.history.model(h.history.tail(ref))).toBe("deepseek-v4-flash");
  });

  test("one untouched for a while is taken over when it can't tell whether a process holds it", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "palo-dshcwd-"));
    const { home } = dshHome({ id: "s-old", cwd, old: true });
    const h = dsh(home, async () => null);
    await h.sessions.adopting!({ sessionId: "s-old", cwd });
    expect(h.history.exists({ sessionId: "s-old", cwd })).toBe(true);
  });
});

// ---------------- Antigravity: its list and its replay over ACP ----------------

function agy(listed: AcpListed[], replay: OwnEntry[] = [], now = Date.now()) {
  const state = mkdtempSync(join(tmpdir(), "palo-agystate-"));
  const loads: string[] = [];
  const h = new AntigravityHarness({
    state,
    run: state,
    bin: "/bin/true",
    now: () => now,
    directory: {
      list: async () => listed,
      load: async (sid, cwd) => (loads.push(`${sid}@${cwd}`), replay),
    },
  });
  return { h, loads };
}

describe("Antigravity's own conversations", () => {
  const now = Date.UTC(2026, 11, 1, 12);

  test("listed newest first, without the ones it never wrote to", async () => {
    const { h } = agy(
      [
        { sessionId: "a", cwd: "/x", title: "Older", updatedAt: now - 3 * 3600_000 },
        { sessionId: "b", cwd: "/y", title: "Newer", updatedAt: now - 3600_000 },
        { sessionId: "c", cwd: "/z", title: "test", updatedAt: 0 },
        { sessionId: "d", cwd: "", title: "nowhere", updatedAt: now },
      ],
      [],
      now,
    );
    const list = await h.sessions.recent.list({ limit: 10, includeProgrammatic: false });
    expect(list.map((i) => [i.sessionId, i.summary, i.lastModified])).toEqual([
      ["b", "Newer", now - 3600_000],
      ["a", "Older", now - 3 * 3600_000],
    ]);
  });

  test("one used in the last 10 minutes is refused; an older one is replayed into Palo's transcript under its own id", async () => {
    const replay: OwnEntry[] = [
      { type: "user", uuid: "u_1", ts: 1, text: "the secret is PAPAYA" },
      { type: "assistant", uuid: "m_1", ts: 2, text: "noted" },
    ];
    const { h, loads } = agy(
      [
        { sessionId: "fresh", cwd: "/x", title: "Fresh", updatedAt: now - 60_000 },
        { sessionId: "quiet", cwd: "/y", title: "Quiet", updatedAt: now - AGY_QUIET_MS - 1 },
      ],
      replay,
      now,
    );
    await expect(h.sessions.adopting!({ sessionId: "fresh", cwd: "/x" })).rejects.toThrow();
    expect(loads).toEqual([]);
    const ref = { sessionId: "quiet", cwd: "/y" };
    await h.sessions.adopting!(ref);
    expect(loads).toEqual(["quiet@/y"]);
    expect(acpSessionOf(h.transcripts, "quiet")).toBe("quiet");
    expect(h.sessions.nativeId!("quiet")).toBe("quiet");
    const page = await h.history.page(ref, { map, pick: (all) => all, limit: 50 });
    expect(page.map((m) => [m.role, m.text])).toEqual([["user", "the secret is PAPAYA"], ["assistant", "noted"]]);
  });

  test("a conversation that said nothing yet still resumes (its transcript is there, empty)", async () => {
    const { h } = agy([{ sessionId: "empty", cwd: "/y", title: "", updatedAt: now - AGY_QUIET_MS - 1 }], [], now);
    await h.sessions.adopting!({ sessionId: "empty", cwd: "/y" });
    expect(h.history.exists({ sessionId: "empty", cwd: "/y" })).toBe(true);
  });

  test("its replay: each run of chunks one entry, a tool call ends the words before it, thoughts left out", () => {
    const r = new Replay();
    for (const u of [
      { sessionUpdate: "user_message_chunk", content: { type: "text", text: "make " } },
      { sessionUpdate: "user_message_chunk", content: { type: "text", text: "a note" } },
      { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "planning" } },
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "On it." } },
      { sessionUpdate: "tool_call", toolCallId: "1", kind: "edit" },
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done" } },
      { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "." } },
    ])
      r.add(u);
    const out = r.entries(10_000);
    expect(out.map((e) => [e.type, e.text, e.ts])).toEqual([
      ["user", "make a note", 8000],
      ["assistant", "On it.", 9000],
      ["assistant", "Done.", 10_000],
    ]);
  });
});
