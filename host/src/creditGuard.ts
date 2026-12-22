import type { LimitHit, PlanLimit } from "./harness/types.ts";
import type { CreditStop, UsageStatus } from "./types.ts";

// 用 credit off (settings.useCredit): past a limit of the plan, an account
// with extra usage goes on paid by use, and Claude Code has no way to say no
// to that. So before it does, when a limit is near its end (the 5-hour one at
// 95%, any other at 99%), the work winds down: each agent at work is told to
// finish the step it's on and stop (commands already running finish, servers
// stay up), and waits for the reset (LimitWatch, which tells it to go on);
// the assistant's own turns wait in its queue. The owner's own words go on:
// an agent at work for them isn't told, and one they speak to isn't held.

export const NEAR: Record<string, number> = { session: 95 };
const NEAR_OTHER = 99;
const CLOSE_BY = 10; // this many points short of it, the numbers are asked for more often

export interface GuardAgent {
  id: string;
  name: string;
  /** When its work now began (0: it isn't at work). */
  since: number;
  /** That work is the owner's. */
  owner: boolean;
}

export interface CreditGuardDeps {
  allowed: () => boolean;
  usage: () => UsageStatus;
  agents: () => GuardAgent[];
  tell: (id: string, text: string) => Promise<void>;
  /** Waits for the reset, told to go on then. */
  hold: (agent: { id: string; name: string }, l: LimitHit) => void;
  /** The limit is no longer near (or credit is allowed now): what waits goes on. */
  released: () => void;
  windDown: (l: PlanLimit) => string;
  changed: () => void;
  log: (s: string) => void;
  now?: () => number;
  tickMs?: number;
}

const near = (l: PlanLimit): number => NEAR[l.group] ?? NEAR_OTHER;

/** The limit that stops work now: one for everything before one model's, the one that resets last. */
export function nearLimit(u: UsageStatus, now: number, by = 0): PlanLimit | undefined {
  if (u.state !== "limits" || u.extraUsage !== true) return undefined;
  const up = u.limits.filter((l) => !(l.resetsAt !== undefined && l.resetsAt <= now) && l.used >= near(l) - by);
  return up.sort((a, b) => Number(!!a.scope) - Number(!!b.scope) || (b.resetsAt ?? 0) - (a.resetsAt ?? 0))[0];
}

export class CreditGuard {
  private told = new Map<string, number>(); // agent → the work it was told in
  private on: PlanLimit | undefined;
  private timer: ReturnType<typeof setInterval> | null = null;
  private now: () => number;

  constructor(private d: CreditGuardDeps) {
    this.now = d.now ?? Date.now;
  }

  start(): void {
    // New work (an agent's own schedule, words from another) is caught within this.
    this.timer ??= setInterval(() => this.check(), this.d.tickMs ?? 15_000);
    (this.timer as any).unref?.();
    this.check();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private limit(by = 0): PlanLimit | undefined {
    return this.d.allowed() ? undefined : nearLimit(this.d.usage(), this.now(), by);
  }

  /** Work is stopped for a limit near its end. */
  get active(): boolean {
    return !!this.on;
  }

  /** Close to it: the numbers are asked for more often. */
  get close(): boolean {
    return !!this.limit(CLOSE_BY);
  }

  status(): CreditStop | undefined {
    const l = this.on;
    return l ? { kind: l.kind, group: l.group, used: l.used, ...(l.scope ? { scope: l.scope } : {}), ...(l.resetsAt ? { resetsAt: l.resetsAt } : {}) } : undefined;
  }

  /** The numbers or the setting changed, or a while passed. */
  check(): void {
    const l = this.limit();
    const was = this.on;
    this.on = l;
    if (!l) {
      if (was) {
        this.told.clear();
        this.d.log("credit guard: off");
        this.d.released();
        this.d.changed();
      }
      return;
    }
    if (!was) this.d.log(`credit guard: ${l.kind}${l.scope ? ` (${l.scope})` : ""} at ${l.used}%`);
    if (!was || was.kind !== l.kind || was.scope !== l.scope || was.used !== l.used) this.d.changed();
    const hit: LimitHit = { kind: l.kind, ...(l.scope ? { scope: l.scope } : {}), ...(l.resetsAt ? { resetsAt: l.resetsAt } : {}) };
    for (const a of this.d.agents()) {
      if (!a.since || a.owner || this.told.get(a.id) === a.since) continue;
      this.told.set(a.id, a.since);
      this.d.hold(a, hit);
      void this.d.tell(a.id, this.d.windDown(l)).catch((e) => this.d.log(`credit guard: couldn't tell ${a.name}: ${e instanceof Error ? e.message : e}`));
    }
  }

  /** For LimitWatch: whether an agent held by this should still wait (until when); null: it can go on. */
  still(h: LimitHit): number | null {
    const l = this.limit();
    if (!l) return null;
    // The limit it was held for may be over and another near now: it waits for that one.
    return l.resetsAt ?? h.resetsAt ?? this.now() + 30 * 60_000;
  }
}
