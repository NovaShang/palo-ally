import { describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OwnHarness } from "../src/harness/own/base.ts";
import { OwnTranscripts } from "../src/harness/own/transcript.ts";
import type { HarnessDriver } from "../src/harness/types.ts";
import { FakeDriver } from "./fakeDriver.ts";
import { makeHub, tick } from "./helpers.ts";
import { handleRpc } from "../src/rpc.ts";
import type { HelperProposal } from "../src/types.ts";
import { assistantToolSpecs } from "../src/tools/paloally.ts";

// A harness of the "own" kind (Antigravity, DeepSeek Harness) on the fake driver.
class OtherHarness extends OwnHarness {
  constructor(
    readonly driver: HarnessDriver,
    dir: string,
    private here = true,
    id = "other",
  ) {
    super(
      {
        id,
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

describe("the assistant proposes an agent on an engine", () => {
  const app = { clientId: "app_1", deviceId: "dev-test", channel: "app" as const, local: false };
  const propose = (hub: ReturnType<typeof makeHub>["hub"]) => assistantToolSpecs(hub.toolHandlers()).find((s) => s.name === "pal_propose")!;

  test("with Antigravity here: engine offers claude and gemini; the card says gemini, the owner's pick on 开吧 wins, and pals_list says which", async () => {
    const dir = mkdtempSync(join(tmpdir(), "palo-other-"));
    const project = realpathSync(mkdtempSync(join(tmpdir(), "palo-proj-")));
    const otherDriver = new FakeDriver();
    const gemini = new OtherHarness(otherDriver, dir, true, "antigravity");
    const { hub, driver } = makeHub({ pals: { otherHarness: (id) => (id === "antigravity" ? gemini : undefined) } });
    const spec = propose(hub);
    const engine = (spec.schema as any).engine;
    expect(engine.safeParse("gemini").success).toBe(true);
    expect(engine.safeParse("claude").success).toBe(true);
    expect(engine.safeParse("deepseek").success).toBe(false);
    expect(engine.description).toContain("claude / gemini");

    // Proposed on Gemini, opened as proposed (an app that sends no harness).
    expect(await spec.run({ name: "报销", dir: project, duty: "管报销", engine: "gemini" })).toContain("主人点「开吧」才会开");
    const card = hub.chat.recent(1)[0]!;
    expect(card.proposal).toMatchObject({ name: "报销", harness: "antigravity", status: "pending" });
    const out = (await handleRpc(hub, { method: "helper.decide", params: { proposalId: card.proposal!.id, action: "create" } }, app)) as any;
    expect(out.pal.harness).toBe("antigravity");
    expect(otherDriver.pals.length).toBe(1);
    expect(otherDriver.pals[0]!.opts.permissionMode).toBe("ask");
    expect(driver.pals.length).toBe(0);
    expect(hub.chat.get(card.id)!.proposal).toMatchObject({ status: "created", harness: "antigravity" });

    // Proposed on Gemini, the owner picks Claude on the card.
    await spec.run({ name: "网站", dir: project, duty: "做网站", engine: "gemini" });
    const card2 = hub.chat.recent(1)[0]!;
    const out2 = (await handleRpc(hub, { method: "helper.decide", params: { proposalId: card2.proposal!.id, action: "create", harness: "claude-code" } }, app)) as any;
    expect(out2.pal.harness).toBeUndefined();
    expect(driver.pals.length).toBe(1);
    expect((hub.chat.get(card2.id)!.proposal as HelperProposal).harness).toBeUndefined();

    const list = JSON.parse(await hub.toolHandlers().pals_list()).pals;
    expect(list.find((p: any) => p.name === "报销").engine).toBe("gemini");
    expect(list.find((p: any) => p.name === "网站").engine).toBeUndefined();
    await hub.pals.stopAndWait();
  });

  test("with Claude Code alone: no engine to pick; one asked for anyway is said to be missing, and the agent is Claude", async () => {
    const project = realpathSync(mkdtempSync(join(tmpdir(), "palo-proj-")));
    const { hub, driver } = makeHub({ pals: { otherHarness: () => undefined } });
    const spec = propose(hub);
    expect(Object.keys(spec.schema)).not.toContain("engine");
    const r = await spec.run({ name: "报销", dir: project, duty: "管报销", engine: "deepseek" });
    expect(r).toContain("这台电脑上没有 deepseek");
    expect(r).toContain("主人点「开吧」才会开");
    const card = hub.chat.recent(1)[0]!;
    expect((card.proposal as HelperProposal).harness).toBeUndefined();
    // An app's pick of a harness that isn't here: refused, the card says why and stays on offer.
    await expect(handleRpc(hub, { method: "helper.decide", params: { proposalId: card.proposal!.id, action: "create", harness: "dsh" } }, app)).rejects.toThrow();
    expect(hub.chat.get(card.id)!.proposal).toMatchObject({ status: "pending", note: expect.any(String) });
    const out = (await handleRpc(hub, { method: "helper.decide", params: { proposalId: card.proposal!.id, action: "create" } }, app)) as any;
    expect(out.pal.harness).toBeUndefined();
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

// ---------------- taking over a conversation opened in another harness' own app or CLI ----------------

/** The other harness with conversations of its own: listed, one refused while in use, the rest copied on take-over. */
class KeepingHarness extends OtherHarness {
  convs: { sessionId: string; cwd: string; title: string; at: number; said: string[] }[] = [];
  inUse = new Set<string>();
  native = new Map<string, string>(); // Palo's id → its own
  protected override async listSessions(o: { limit: number }) {
    return [...this.convs].sort((a, b) => b.at - a.at).slice(0, o.limit).map((c) => ({ sessionId: c.sessionId, summary: c.title, lastModified: c.at, cwd: c.cwd, firstPrompt: "" }));
  }
  protected override async sessionInfo(id: string) {
    return (await this.listSessions({ limit: 100 })).find((c) => c.sessionId === id);
  }
  protected override async adoptSession(ref: { sessionId: string; cwd: string }) {
    if (this.inUse.has(ref.sessionId)) throw new Error("still open over there");
    const c = this.convs.find((x) => x.sessionId === ref.sessionId)!;
    this.transcripts.replace(ref, c.said.map((text, i) => ({ type: i % 2 ? "assistant" : "user", uuid: `e${i}`, ts: c.at - 1000 + i, text, ...(i % 2 ? { model: "m1" } : {}) }) as any));
  }
  protected override nativeId(id: string) {
    return this.native.get(id) ?? id;
  }
}

function keeping() {
  const dir = mkdtempSync(join(tmpdir(), "palo-keep-"));
  const work = mkdtempSync(join(tmpdir(), "palo-keep-work-"));
  const otherDriver = new FakeDriver();
  const other = new KeepingHarness(otherDriver, dir);
  const now = Date.now();
  other.convs.push({ sessionId: "conv-1", cwd: work, title: "Fix the build", at: now - 60_000, said: ["fix the build", "fixed", "the secret is PAPAYA", "noted"] });
  const made = makeHub({ pals: { otherHarness: (id) => (id === "other" ? other : undefined), otherHarnesses: () => [other] } });
  return { ...made, other, otherDriver, work };
}

describe("taking over another harness' conversation", () => {
  test("it is listed with its harness, and taken over it is an agent on that harness with its earlier conversation, resumed", async () => {
    const { hub, other, otherDriver, driver } = keeping();
    const { items } = await hub.pals.earlier();
    const item = items.find((i) => i.sessionId === "conv-1")!;
    expect(item).toMatchObject({ kind: "recent", key: "recent:other:conv-1", harness: "other", name: "Fix the build" });
    expect((await hub.pals.recent()).find((r) => r.sessionId === "conv-1")?.harness).toBe("other");
    const { pal } = await hub.pals.resume({ key: item.key }, "app");
    await tick(50);
    expect(pal.harness).toBe("other");
    expect(pal.sessionId).toBe("conv-1");
    expect(otherDriver.pals.length).toBe(1);
    expect(otherDriver.pals[0]!.opts.resumeSessionId).toBe("conv-1");
    expect(otherDriver.pals[0]!.opts.permissionMode).toBe("ask");
    expect(otherDriver.pals[0]!.opts.model).toBe("m1");
    expect(driver.pals.length).toBe(0);
    const page = await hub.pals.history(pal.id, undefined, 50);
    expect(page.messages.map((m) => [m.role, m.text])).toEqual([["user", "fix the build"], ["assistant", "fixed"], ["user", "the secret is PAPAYA"], ["assistant", "noted"]]);
    // Taken: no longer listed.
    expect((await hub.pals.earlier()).items.some((i) => i.kind === "recent" && i.sessionId === "conv-1")).toBe(false);
    expect(other.convs.length).toBe(1);
    await hub.pals.stopAndWait();
  });

  test("pals.adopt says which harness; without one it is Claude Code's, as before", async () => {
    const { hub, otherDriver } = keeping();
    await expect(hub.pals.adopt("conv-1", "app")).rejects.toThrow();
    expect(otherDriver.pals.length).toBe(0);
    const r = await hub.pals.adopt("conv-1", "app", { harness: "other" });
    expect("pal" in r && r.pal.harness).toBe("other");
    await hub.pals.stopAndWait();
  });

  test("one still in use there is refused in the harness' words, and nothing is started", async () => {
    const { hub, other, otherDriver } = keeping();
    other.inUse.add("conv-1");
    await expect(hub.pals.resume({ key: "recent:other:conv-1" }, "app")).rejects.toThrow("still open over there");
    expect(otherDriver.pals.length).toBe(0);
    expect(hub.pals.list().length).toBe(0);
    // Not in use any more: taken over.
    other.inUse.clear();
    const { pal } = await hub.pals.resume({ key: "recent:other:conv-1" }, "app");
    expect(pal.harness).toBe("other");
    await hub.pals.stopAndWait();
  });

  test("an agent's own session isn't listed under the harness' id, and one archived comes back on its harness", async () => {
    const { hub, other, otherDriver, work } = keeping();
    const pal = hub.pals.createSession({ cwd: work, harness: "other", model: "m1" }, "app");
    await tick(50);
    other.native.set(pal.sessionId, "native-9");
    other.convs.push({ sessionId: "native-9", cwd: work, title: "Palo's own", at: Date.now(), said: [] });
    expect((await hub.pals.earlier()).items.some((i) => i.sessionId === "native-9")).toBe(false);
    const asked = hub.pending.add({ source: { kind: "pal", id: pal.id, name: "x" }, title: "要不要发版", pal: pal.id });
    // Archived: listed once (as archived), and brought back on its harness.
    await hub.pals.end(pal.id, "app");
    expect(hub.pending.get(asked.id)!.status).toBe("done"); // no answer can reach it now
    const items = (await hub.pals.earlier()).items.filter((i) => i.sessionId !== "conv-1");
    expect(items.map((i) => [i.kind, i.harness])).toEqual([["ended", "other"]]);
    const back = await hub.pals.resume({ key: items[0]!.key }, "app");
    await tick(50);
    expect(back.pal.harness).toBe("other");
    expect(otherDriver.pals.at(-1)!.opts.resumeSessionId ?? otherDriver.pals.at(-1)!.opts.sessionId).toBe(pal.sessionId);
    await hub.pals.stopAndWait();
  });

  test("the assistant's list stays Claude Code's", async () => {
    const { hub } = keeping();
    expect(JSON.parse(await hub.pals.toolRecent()).sessions).toEqual([]);
  });
});
