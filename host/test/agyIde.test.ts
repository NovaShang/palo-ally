import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IdeStore, stepEntry } from "../src/harness/antigravity/ideStore.ts";
import { AntigravityHarness } from "../src/harness/antigravity/index.ts";
import { carryOver, copiedFrom } from "../src/harness/acp/session.ts";
import type { AcpDirectory } from "../src/harness/acp/directory.ts";

// Protobuf, as the IDE writes it: varints and length-delimited fields.
function varint(n: number): number[] {
  const out: number[] = [];
  while (n > 127) {
    out.push((n % 128) | 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
}
const num = (f: number, v: number) => [...varint(f * 8), ...varint(v)];
const len = (f: number, b: number[] | string) => {
  const bytes = typeof b === "string" ? [...new TextEncoder().encode(b)] : b;
  return [...varint(f * 8 + 2), ...varint(bytes.length), ...bytes];
};
const when = (secs: number) => len(5, len(1, num(1, secs)));
const userStep = (text: string, secs: number) => new Uint8Array([...num(1, 14), ...when(secs), ...len(19, [...len(2, text), ...len(3, len(1, text))])]);
const replyStep = (text: string, secs: number) => new Uint8Array([...num(1, 15), ...when(secs), ...len(20, [...len(1, text), ...len(3, "thinking"), ...len(7, len(2, "read_file"))])]);

function ideRoot(o: { busy?: boolean; modifiedAt: number }) {
  const root = mkdtempSync(join(tmpdir(), "agy-ide-"));
  mkdirSync(join(root, "conversations"));
  const id = "11111111-2222-3333-4444-555555555555";
  const db = new Database(join(root, "conversations", `${id}.db`));
  db.run("create table steps (idx integer primary key, step_type integer, status integer, step_payload blob)");
  db.run("create table trajectory_metadata_blob (id text, data blob)");
  db.run("insert into trajectory_metadata_blob values ('main', ?)", [new Uint8Array(len(1, len(1, "file:///Users/demo/site")))]);
  const steps: [number, Uint8Array][] = [
    [14, userStep("把首页的图片压一下", 1_800_000_000)],
    [15, replyStep("好，我先看看有哪些图片。", 1_800_000_005)],
    [132, new Uint8Array(num(1, 132))],
    [14, userStep("只压大于 1MB 的", 1_800_000_060)],
    [15, replyStep("压好了 12 张。", 1_800_000_090)],
  ];
  steps.forEach(([type, p], i) => db.run("insert into steps values (?, ?, 3, ?)", [i, type, p]));
  db.close();
  const idx = new Database(join(root, "conversation_summaries.db"));
  idx.run("create table conversation_summaries (conversation_id text, title text, preview text, workspace_uris text, last_modified_time datetime, not_fully_idle numeric, nesting_depth integer)");
  idx.run("insert into conversation_summaries values (?, '压首页图片', '', '[\"file:///Users/demo/site\"]', ?, ?, 0)", [id, new Date(o.modifiedAt).toISOString().replace("T", " ").replace("Z", "+00:00"), o.busy ? 1 : 0]);
  idx.run("insert into conversation_summaries values ('99999999-0000-0000-0000-000000000000', 'a subagent', '', '', ?, 0, 1)", [new Date(o.modifiedAt).toISOString()]);
  idx.close();
  return { root, id };
}

const noCli: AcpDirectory = { list: async () => [], load: async () => [] };

describe("the Antigravity IDE's conversations", () => {
  test("a step's words and time: the owner's (type 14) and its replies (type 15); tool steps are none", () => {
    expect(stepEntry(14, userStep("hi", 100))).toEqual({ type: "user", text: "hi", ts: 100_000 });
    expect(stepEntry(15, replyStep("hello", 101))).toEqual({ type: "assistant", text: "hello", ts: 101_000 });
    expect(stepEntry(132, new Uint8Array(num(1, 132)))).toBeNull();
  });

  test("listed from its index with title, folder and whether it's busy; subagents' left out; read in order", () => {
    const { root, id } = ideRoot({ modifiedAt: 1_800_000_090_000 });
    const store = new IdeStore(root);
    expect(store.list()).toEqual([{ sessionId: id, cwd: "/Users/demo/site", title: "压首页图片", updatedAt: 1_800_000_090_000, busy: false }]);
    expect(store.load(id).map((e) => [e.type, e.text])).toEqual([
      ["user", "把首页的图片压一下"],
      ["assistant", "好，我先看看有哪些图片。"],
      ["user", "只压大于 1MB 的"],
      ["assistant", "压好了 12 张。"],
    ]);
  });

  test("taken over: listed among Antigravity's, its conversation copied, the agent to go on from it in a new session", async () => {
    const now = 1_800_000_090_000 + 60 * 60_000;
    const { root, id } = ideRoot({ modifiedAt: 1_800_000_090_000 });
    const state = mkdtempSync(join(tmpdir(), "agy-state-"));
    const h = new AntigravityHarness({ state, run: state, bin: "/bin/true", directory: noCli, ide: [new IdeStore(root)], now: () => now });
    const list = await h.sessions.recent.list({ limit: 10, includeProgrammatic: false });
    expect(list.map((s) => [s.sessionId, s.cwd, s.summary])).toEqual([[id, "/Users/demo/site", "压首页图片"]]);
    await h.sessions.adopting!({ sessionId: id, cwd: "/Users/demo/site" });
    expect(h.transcripts.read({ sessionId: id, cwd: "" })).toHaveLength(4);
    expect(copiedFrom(h.transcripts, id)).toBe(id);
    expect(h.sessions.nativeId!(id)).toBe(id);
    const carried = carryOver(h.transcripts, id);
    expect(carried.startsWith("User: 把首页的图片压一下")).toBe(true);
    expect(carried.endsWith("You: 压好了 12 张。")).toBe(true);
  });

  test("one it is still working on, or changed minutes ago, is refused in Antigravity's words", async () => {
    const busy = ideRoot({ modifiedAt: 1_000, busy: true });
    const state = mkdtempSync(join(tmpdir(), "agy-state-"));
    const h = new AntigravityHarness({ state, run: state, bin: "/bin/true", directory: noCli, ide: [new IdeStore(busy.root)], now: () => 1_800_000_000_000 });
    await expect(h.sessions.adopting!({ sessionId: busy.id, cwd: "" })).rejects.toThrow(/还在干活|still working/);
    const recent = ideRoot({ modifiedAt: 1_800_000_000_000 - 2 * 60_000 });
    const h2 = new AntigravityHarness({ state, run: state, bin: "/bin/true", directory: noCli, ide: [new IdeStore(recent.root)], now: () => 1_800_000_000_000 });
    await expect(h2.sessions.adopting!({ sessionId: recent.id, cwd: "" })).rejects.toThrow(/8/);
  });
});

