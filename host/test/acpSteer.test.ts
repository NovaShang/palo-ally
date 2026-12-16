import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AcpSession } from "../src/harness/acp/session.ts";
import { OwnTranscripts } from "../src/harness/own/transcript.ts";
import type { HarnessEvent } from "../src/harness/types.ts";

test("words sent while an ACP agent works go in at once, and the turn ends once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "acp-steer-"));
  const events: HarnessEvent[] = [];
  let done!: () => void;
  const ended = new Promise<void>((r) => (done = r));
  const s = new AcpSession(
    { command: process.execPath, args: [join(import.meta.dir, "fixtures", "fakeAcp.ts")], models: (m) => m },
    {
      cwd: dir,
      sessionId: "p1",
      permissionMode: "default",
      canUseTool: async () => ({ behavior: "allow" }),
      onEvent: (e) => {
        events.push(e);
        if (e.type === "result") done();
      },
    },
    new OwnTranscripts(dir),
    null,
  );
  s.send("first", "u1");
  await new Promise((r) => setTimeout(r, 150));
  s.send("second", "u2");
  // Read straight away, not held for the turn's end.
  await new Promise((r) => setTimeout(r, 100));
  expect(events.some((e) => e.type === "words" && e.uuid === "u2" && e.state === "read")).toBe(true);
  expect(events.some((e) => e.type === "result")).toBe(false);
  // Its answer, said while the step runs, shows before the step ends.
  await new Promise((r) => setTimeout(r, 900));
  expect(events.some((e) => e.type === "assistant_text" && (e as any).text === "got: second")).toBe(true);
  expect(events.some((e) => e.type === "tool_result")).toBe(false);
  await ended;
  await new Promise((r) => setTimeout(r, 600));
  s.close();
  const results = events.filter((e) => e.type === "result");
  expect(results.length).toBe(1);
  expect((results[0] as any).consumedUuids).toEqual(["u1", "u2"]);
  const said = events.filter((e) => e.type === "assistant_text").map((e) => (e as any).text);
  expect(said).toEqual(["got: first", "got: second"]);
});
