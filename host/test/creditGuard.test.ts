import { describe, expect, test } from "bun:test";
import { CreditGuard, type GuardAgent, nearLimit } from "../src/creditGuard.ts";
import { TurnQueue } from "../src/agent/turnQueue.ts";
import { planReport } from "../src/harness/claude/usage.ts";
import type { LimitHit, PlanLimit } from "../src/harness/types.ts";
import { LimitWatch } from "../src/limitWatch.ts";
import type { UsageStatus } from "../src/types.ts";
import { cleanup, tmpPaths } from "./helpers.ts";

// 用 credit off: a limit near its end stops the work before extra usage is
// spent, and it goes on at the reset.

const HOUR = 3600_000;
const NOW = 1_800_000_000_000;

const session = (used: number, over: Partial<PlanLimit> = {}): PlanLimit => ({ kind: "session", group: "session", used, resetsAt: NOW + 2 * HOUR, ...over });
const weekly = (used: number, over: Partial<PlanLimit> = {}): PlanLimit => ({ kind: "weekly_all", group: "weekly", used, resetsAt: NOW + 50 * HOUR, ...over });
const status = (limits: PlanLimit[], extraUsage: boolean | "unsaid" = true): UsageStatus => ({ state: "limits", limits, ...(extraUsage === "unsaid" ? {} : { extraUsage }) });

describe("when a limit is near its end", () => {
  test("the 5-hour one at 95%, any other at 99%; one that has reset isn't", () => {
    expect(nearLimit(status([session(94), weekly(98)]), NOW)).toBeUndefined();
    expect(nearLimit(status([session(95), weekly(10)]), NOW)?.kind).toBe("session");
    expect(nearLimit(status([session(10), weekly(99)]), NOW)?.kind).toBe("weekly_all");
    expect(nearLimit(status([weekly(99, { kind: "weekly_scoped", scope: "Opus" })]), NOW)?.scope).toBe("Opus");
    expect(nearLimit(status([session(100, { resetsAt: NOW - 1 })]), NOW)).toBeUndefined();
    // one for everything before one model's
    expect(nearLimit(status([weekly(100, { kind: "weekly_scoped", scope: "Opus" }), session(96)]), NOW)?.kind).toBe("session");
  });

  test("only where credit would be spent: extra usage on", () => {
    expect(nearLimit(status([session(99)], false), NOW)).toBeUndefined();
    expect(nearLimit(status([session(99)], "unsaid"), NOW)).toBeUndefined();
    expect(nearLimit({ state: "loading", limits: [] }, NOW)).toBeUndefined();
  });

  test("what's spent this month is read; money in minor units", () => {
    const r = planReport({ subscription_type: "team", rate_limits: { five_hour: { utilization: 40, resets_at: null }, extra_usage: { is_enabled: true, monthly_limit: 500000, used_credits: 123456.4, utilization: 25, currency: "usd" } } });
    expect(r.extraUsage).toBe(true);
    expect(r.credit).toEqual({ used: 123456, limit: 500000, currency: "USD" });
    const open = planReport({ rate_limits: { five_hour: { utilization: 40, resets_at: null }, extra_usage: { is_enabled: true, monthly_limit: null, used_credits: 0, utilization: null } } });
    expect(open.credit).toEqual({ used: 0 });
    expect(planReport({ rate_limits: { five_hour: { utilization: 40, resets_at: null } } }).credit).toBeUndefined();
  });
});

describe("the guard", () => {
  function make() {
    const c = {
      allowed: false,
      usage: status([session(50)]),
      agents: [] as GuardAgent[],
      told: [] as string[],
      held: [] as [string, LimitHit][],
      released: 0,
    };
    const g = new CreditGuard({
      allowed: () => c.allowed,
      usage: () => c.usage,
      agents: () => c.agents,
      tell: async (id) => void c.told.push(id),
      hold: (a, l) => void c.held.push([a.id, l]),
      released: () => void c.released++,
      windDown: (l) => `wind down ${l.kind}`,
      changed: () => {},
      log: () => {},
      now: () => NOW,
    });
    return { g, c };
  }

  test("agents at work are told once per piece of work; the owner's work isn't; idle ones aren't", () => {
    const { g, c } = make();
    c.agents = [
      { id: "a", name: "网站", since: NOW - 1000, owner: false },
      { id: "b", name: "笔记", since: NOW - 1000, owner: true },
      { id: "c", name: "照片", since: 0, owner: false },
    ];
    g.check();
    expect(g.active).toBe(false);
    expect(c.told).toEqual([]);
    c.usage = status([session(95)]);
    g.check();
    expect(g.active).toBe(true);
    expect(c.told).toEqual(["a"]);
    expect(c.held).toEqual([["a", { kind: "session", resetsAt: NOW + 2 * HOUR }]]);
    g.check();
    expect(c.told).toEqual(["a"]);
    // its own schedule starts it again: told again
    c.agents[0]!.since = NOW;
    g.check();
    expect(c.told).toEqual(["a", "a"]);
    expect(g.status()).toEqual({ kind: "session", group: "session", used: 95, resetsAt: NOW + 2 * HOUR });
  });

  test("credit allowed, or the limit reset: off, and what waits goes on", () => {
    const { g, c } = make();
    c.usage = status([session(97)]);
    g.check();
    expect(g.active).toBe(true);
    expect(g.still({ kind: "session" })).toBe(NOW + 2 * HOUR);
    c.allowed = true;
    expect(g.still({ kind: "session" })).toBeNull();
    g.check();
    expect(g.active).toBe(false);
    expect(c.released).toBe(1);
    c.allowed = false;
    g.check();
    c.usage = status([session(3, { resetsAt: NOW + 5 * HOUR })]);
    g.check();
    expect(c.released).toBe(2);
    expect(g.status()).toBeUndefined();
  });

  test("close to it: asked more often", () => {
    const { g, c } = make();
    expect(g.close).toBe(false);
    c.usage = status([session(86)]);
    expect(g.close).toBe(true);
    c.allowed = true;
    expect(g.close).toBe(false);
  });
});

describe("what waits", () => {
  test("an agent told to wind down still waits when its turn ends well; the owner's hand clears it", async () => {
    const paths = tmpPaths();
    const resumed: [string[], boolean][] = [];
    let still: number | null = NOW + 2 * HOUR;
    const w = new LimitWatch({
      path: `${paths.state}/limit.json`,
      now: () => NOW + 3 * HOUR,
      random: () => 0,
      still: async () => still,
      blocked: () => false,
      canGoOn: () => true,
      resume: (m, _since, guard) => void resumed.push([Object.keys(m.pals), guard]),
      changed: () => {},
      audit: () => {},
      log: () => {},
    });
    w.hit({ kind: "pal", id: "a", name: "网站" }, { kind: "session", resetsAt: NOW + 2 * HOUR }, true);
    w.hit({ kind: "pal", id: "b", name: "笔记" }, { kind: "session", resetsAt: NOW + 2 * HOUR }, true);
    w.settled({ pal: "a" });
    expect(w.guarded).toEqual(["a", "b"]);
    w.forget("b");
    expect(w.guarded).toEqual(["a"]);
    still = null;
    w.recheck(true);
    // (due a moment from now)
    const later = new LimitWatch({
      path: `${paths.state}/limit.json`,
      now: () => NOW + 4 * HOUR,
      random: () => 0,
      still: async () => null,
      blocked: () => false,
      canGoOn: () => true,
      resume: (m, _since, guard) => void resumed.push([Object.keys(m.pals), guard]),
      changed: () => {},
      audit: () => {},
      log: () => {},
    });
    await later.tick();
    expect(resumed).toEqual([[["a"], true]]);
    cleanup(paths);
  });

  test("the assistant's own turns wait in its queue; the owner's and housekeeping go", () => {
    let held = true;
    const started: string[] = [];
    const q = new TurnQueue({
      busy: () => false,
      inFlight: () => 0,
      expire: () => {},
      quiet: () => true,
      overBudget: () => false,
      held: () => held,
      day: () => "d",
      budgetNotice: () => "",
      start: (t) => void started.push(t.text),
      out: () => ({}) as any,
      push: () => {},
      metric: () => {},
      log: () => {},
    });
    q.add({ text: "schedule", origin: "schedule", proactive: true });
    q.add({ text: "language", origin: "system", proactive: true, maintenance: true });
    expect(started).toEqual(["language"]);
    expect(q.length).toBe(1);
    held = false;
    q.pump();
    expect(started).toEqual(["language", "schedule"]);
  });
});
