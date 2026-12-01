import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OwnHarness } from "../src/harness/own/base.ts";
import { OwnTranscripts } from "../src/harness/own/transcript.ts";
import type { HarnessDriver } from "../src/harness/types.ts";
import { FakeDriver } from "./fakeDriver.ts";
import { makeHub, tick } from "./helpers.ts";

// A harness of the "own" kind (Antigravity, DeepSeek Harness) on the fake driver.
class OtherHarness extends OwnHarness {
  constructor(
    readonly driver: HarnessDriver,
    dir: string,
    private here = true,
  ) {
    super(
      {
        id: "other",
        name: "Other",
        models: [{ value: "m1", displayName: "M1", description: "", efforts: ["low", "high"] }],
        efforts: ["low", "high"],
        permissionModes: ["ask", "free"],
        defaultPermissionMode: "ask",
        labels: {},
        projectFile: "AGENTS.md",
        questions: { multiSelect: false, maxOptions: 4 },
        liveModelSwitch: true,
        contextWindow: 1000,
        prices: () => ({ input: 1, output: 2, cacheRead: 0 }),
        loginFailure: /login/,
        limit: /quota/,
      },
      { state: dir, run: dir },
    );
  }
  available(): boolean {
    return this.here;
  }
}

describe("agents on another harness", () => {
  test("an agent created with another harness' model runs on it for good, and says so", async () => {
    const dir = mkdtempSync(join(tmpdir(), "palo-other-"));
    const otherDriver = new FakeDriver();
    const other = new OtherHarness(otherDriver, dir);
    const { hub, driver } = makeHub({ pals: { otherHarness: (id) => (id === "other" ? other : undefined) } });
    const pal = hub.pals.createSession({ cwd: dir, harness: "other", model: "m1" }, "app");
    await tick(50);
    expect(pal.harness).toBe("other");
    expect(otherDriver.pals.length).toBe(1);
    expect(otherDriver.pals[0]!.opts.model).toBe("m1");
    expect(otherDriver.pals[0]!.opts.permissionMode).toBe("ask");
    expect(driver.pals.length).toBe(0);
    // Its details list its own harness' models; a mode of Claude Code's is refused.
    const d = await hub.pals.detail(pal.id);
    expect(d.models.map((m) => m.id)).toEqual(["m1"]);
    await expect(hub.pals.setMode(pal.id, "acceptEdits")).rejects.toThrow();
    await hub.pals.stopAndWait();
  });

  test("a harness that isn't here is refused, and Claude Code's agents stay as they were", async () => {
    const dir = mkdtempSync(join(tmpdir(), "palo-other-"));
    const { hub, driver } = makeHub({ pals: { otherHarness: () => undefined } });
    expect(() => hub.pals.createSession({ cwd: dir, harness: "other", model: "m1" }, "app")).toThrow();
    const pal = hub.pals.createSession({ cwd: dir }, "app");
    await tick(50);
    expect(pal.harness).toBeUndefined();
    expect(driver.pals.length).toBe(1);
    await hub.pals.stopAndWait();
  });
});

describe("Palo's own transcript", () => {
  test("pages the conversation, the owner's words as sent, and prices what a day spent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "palo-tr-"));
    const tr = new OwnTranscripts(dir);
    const ref = { sessionId: "s1", cwd: "/x" };
    const day = Date.UTC(2026, 10, 30, 12);
    tr.append(ref, { type: "user", uuid: "u1", ts: day, text: "hi" });
    tr.append(ref, { type: "assistant", uuid: "m1", ts: day + 1, text: "hello\nthere", model: "m1", usage: { input: 1_000_000, output: 500_000 } });
    const store = tr.store({ prices: () => ({ input: 1, output: 2, cacheRead: 0 }) });
    expect(store.exists(ref)).toBe(true);
    const map = { pal: "pal_1", assistantName: "Palo", paloName: "Palo", recall: (u: string) => (u === "u1" ? { text: "hi (as typed)", attachments: [] } : undefined) };
    const page = await store.page(ref, { map, pick: (all) => all, limit: 50 });
    expect(page.map((m) => [m.role, m.text])).toEqual([["user", "hi (as typed)"], ["assistant", "hello\nthere"]]);
    expect(store.lastLine(store.tail(ref))).toBe("hello");
    expect(store.took(ref, "u1")).toBe(true);
    expect(store.spentOn(ref, "2026-11-30", "UTC")).toBe(2);
  });
});
