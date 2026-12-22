import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toPalMessages } from "../src/harness/claude/history.ts";
import { acrossCompactions, pageFromTail, readTranscriptTail, TAIL_FIRST_BYTES } from "../src/harness/claude/tail.ts";

const SID = "11111111-2222-4333-8444-555555555555";
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A transcript: `old` messages before a compaction (none: 0), each with a `pad`-byte picture a tool gave, then `fresh` after. */
function transcript(old: number, fresh: number, pad: number): { dir: string; path: string } {
  const lines: string[] = [];
  let parent: string | null = null;
  let n = 0;
  const add = (e: any) => {
    const uuid = uid(++n);
    lines.push(JSON.stringify({ uuid, parentUuid: parent, sessionId: SID, isSidechain: false, cwd: "/tmp", version: "2.1.0",
      timestamp: new Date(1_790_000_000_000 + n * 1000).toISOString(), ...e }));
    parent = uuid;
  };
  const say = (text: string) => add({ type: "user", message: { role: "user", content: text } });
  for (let i = 0; i < old; i++) {
    say(`old ${i}`);
    add({ type: "assistant", message: { role: "assistant", id: `m${i}`, content: [{ type: "tool_use", id: `t${i}`, name: "Read", input: {} }] } });
    add({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: `t${i}`,
      content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "A".repeat(pad) } }] }] } });
  }
  if (old > 0 && fresh > 0) {
    const before = parent;
    parent = null;
    add({ type: "system", subtype: "compact_boundary", content: "Conversation compacted", isMeta: false, logicalParentUuid: before, compactMetadata: { trigger: "auto", preTokens: 1 } });
    say("This session is being continued from a previous conversation that ran out of context.");
  }
  for (let i = 0; i < fresh; i++) say(`new ${i}`);
  const dir = mkdtempSync(join(tmpdir(), "tail-"));
  const path = join(dir, `${SID}.jsonl`);
  writeFileSync(path, lines.join("\n") + "\n");
  return { dir, path };
}

const convert = (raw: any[]) => raw.map((m) => ({ id: m.uuid as string, ts: Date.parse(m.timestamp ?? "") || 0, text: typeof m.message?.content === "string" ? m.message.content : "" }));

async function page(path: string, before?: string, limit = 100) {
  const windows: number[] = [];
  const all = await pageFromTail(path, SID, "/tmp", convert, (a) => a, before, limit, (p, s, c, bytes) => {
    windows.push(bytes);
    return readTranscriptTail(p, s, c, bytes);
  });
  return { all, windows };
}

test("a session just compacted: the messages from before it too, read only as far back as a page needs", async () => {
  const { dir, path } = transcript(80, 3, 1 << 20); // 80 MB before the compaction
  try {
    const { all, windows } = await page(path);
    expect(all.filter((m) => m.text.startsWith("new ")).map((m) => m.text)).toEqual(["new 0", "new 1", "new 2"]);
    // Its summary, then what came after; before it, the newest of what came before.
    const summary = all.findIndex((m) => m.text.startsWith("This session is being continued"));
    expect(all.slice(summary + 1).map((m) => m.text)).toEqual(["new 0", "new 1", "new 2"]);
    expect(all.slice(0, summary).some((m) => m.text === "old 79")).toBe(true);
    expect(all.length).toBeGreaterThan(100);
    // Not the whole 80 MB: windows grow until the page has enough.
    expect(windows.at(-1)!).toBeLessThan(80 << 20);
    // The page before its summary: older messages, from before the compaction.
    const earlier = (await page(path, all[summary]!.id)).all;
    const at = earlier.findIndex((m) => m.id === all[summary]!.id);
    expect(at).toBeGreaterThan(100);
    expect(earlier.slice(0, at).every((m) => !m.text.startsWith("new "))).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("each compaction's earlier part, oldest first; what one kept shows once, where it was said", async () => {
  const E = (uuid: string, parentUuid: string | null, n: number, e: any) =>
    ({ uuid, parentUuid, sessionId: SID, isSidechain: false, cwd: "/tmp", timestamp: new Date(1_790_000_000_000 + n * 1000).toISOString(), ...e });
  const U = (uuid: string, parent: string | null, n: number, text: string) => E(uuid, parent, n, { type: "user", message: { role: "user", content: text } });
  const A = (uuid: string, parent: string, n: number, text: string) => E(uuid, parent, n, { type: "assistant", message: { role: "assistant", id: `m_${uuid}`, content: [{ type: "text", text }] } });
  const boundary = (uuid: string, n: number, before: string, meta: object = {}) =>
    ({ ...E(uuid, null, n, { type: "system", subtype: "compact_boundary", content: "Conversation compacted" }), logicalParentUuid: before, compactMetadata: { trigger: "auto", ...meta } });
  const summary = (uuid: string, parent: string, n: number) =>
    ({ ...U(uuid, parent, n, "This session is being continued from a previous conversation that ran out of context."), isCompactSummary: true });
  const entries = [
    U("u1", null, 1, "one"), A("a1", "u1", 2, "r1"),
    boundary("cb1", 3, "a1"), summary("s1", "cb1", 4),
    U("u2", "s1", 5, "two"), A("a2", "u2", 6, "r2"),
    // The second keeps u2 and a2 (Claude Code's preserved segment, relinked after its summary).
    boundary("cb2", 7, "a2", { preservedSegment: { headUuid: "u2", anchorUuid: "s2", tailUuid: "a2" } }), summary("s2", "cb2", 8),
    U("u3", "a2", 9, "three"), A("a3", "u3", 10, "r3"),
  ];
  const ids = (await acrossCompactions(entries, SID, "/tmp")).map((m) => m.uuid);
  expect(ids).toEqual(["u1", "a1", "s1", "u2", "a2", "s2", "u3", "a3"]);
  // Without a compaction: as the SDK has it.
  expect((await acrossCompactions(entries.slice(0, 2), SID, "/tmp")).map((m) => m.uuid)).toEqual(["u1", "a1"]);
});

test("an agent's conversation after a compaction: what came before its notice", async () => {
  const fixture = join(import.meta.dir, "fixtures", "transcripts", "compaction.jsonl");
  const entries = readFileSync(fixture, "utf8").trim().split("\n").map((l) => ({ ...JSON.parse(l), sessionId: SID }));
  const shown = toPalMessages(await acrossCompactions(entries, SID, "/tmp"), { pal: "pal_x", assistantName: "Palo", paloName: "paloally" });
  expect(shown.map((m) => [m.id, m.kind])).toEqual([
    ["u1", "text"], ["msg_a1", "text"], ["u2", "text"], ["msg_a2", "text"], ["sum", "notice"], ["u3", "text"], ["msg_a3", "text"],
  ]);
});

test("without a compaction the window still grows to what was asked for", async () => {
  const { dir, path } = transcript(60, 0, 1 << 18); // 15 MB
  try {
    const { all, windows } = await page(path, undefined, 170);
    expect(all.filter((m) => m.text.startsWith("old ")).length).toBe(60);
    expect(windows.at(-1)).toBeGreaterThanOrEqual(TAIL_FIRST_BYTES * 4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pictures tools gave aren't kept", async () => {
  const { dir, path } = transcript(2, 0, 1 << 20);
  try {
    const { messages } = await readTranscriptTail(path, SID, "/tmp", 64 << 20);
    expect(JSON.stringify(messages).length).toBeLessThan(20_000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pages asked for at once are read one at a time", async () => {
  const { dir, path } = transcript(2, 3, 100);
  let now = 0;
  let most = 0;
  try {
    await Promise.all(Array.from({ length: 6 }, () => pageFromTail(path, SID, "/tmp", convert, (a) => a, undefined, 100, async (p, s, c, b) => {
      most = Math.max(most, ++now);
      await Bun.sleep(5);
      try {
        return await readTranscriptTail(p, s, c, b);
      } finally {
        now--;
      }
    })));
    expect(most).toBe(1);
    // One that fails doesn't hold up the next.
    await expect(pageFromTail(path, SID, "/tmp", convert, (a) => a, undefined, 100, async () => { throw new Error("no"); })).rejects.toThrow("no");
    expect((await page(path)).all.length).toBeGreaterThan(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
