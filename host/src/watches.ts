import type { Bus } from "./bus.ts";
import { atToCron, cronToAt, describeCron, normalizeCron } from "./cron.ts";
import { t } from "./i18n/index.ts";
import type { GoalState, Watch } from "./types.ts";
import { newId, parseHHMM, readJson, writeJson } from "./util.ts";

export type WatchInput = {
  title: string;
  instruction: string;
  kind?: "check" | "schedule";
  intervalMinutes?: number;
  at?: string[];
  dayOfMonth?: number;
  cron?: string;
  enabled?: boolean;
  skipIfActiveMinutes?: number;
};

const HISTORY = 8;
const PROGRESS_MAX = 80;
const GOAL_STATES: GoalState[] = ["tracking", "waiting", "done", "paused"];

export type GoalUpdate = { state?: GoalState; ratio?: number | null; outcome?: string };

// WatchStore persists the watch list (PRD §6.3.3). The agent registers watches
// with register_watch; the user can edit them from the client. The owner sees
// each one as a 「目标」: a progress line and a state on top of the mechanism.
export class WatchStore {
  private watches: Watch[];

  constructor(private path: string, private bus: Bus) {
    // Older lists have no goal fields: fill in the state from `enabled`.
    let migrated = false;
    this.watches = readJson<Watch[]>(path, []).map((w) => {
      const next = { ...w, state: w.state ?? (w.enabled ? "tracking" : "paused") };
      // Older schedules have only `at` times (and a day of the month): the same as cron.
      const cron = legacyCron(next);
      if (cron) {
        next.cron = cron;
        migrated = true;
      }
      return next;
    });
    if (migrated) this.save();
  }

  list(): Watch[] {
    return [...this.watches];
  }

  get(id: string): Watch | undefined {
    return this.watches.find((w) => w.id === id);
  }

  add(input: WatchInput, createdBy: "agent" | "user"): Watch {
    const w = validate(
      {
        id: newId("w_"),
        title: input.title,
        instruction: input.instruction,
        kind: input.kind ?? (input.at?.length || input.cron ? "schedule" : "check"),
        intervalMinutes: input.intervalMinutes,
        at: input.at,
        dayOfMonth: input.dayOfMonth,
        cron: input.cron,
        enabled: input.enabled ?? true,
        createdBy,
        createdAt: Date.now(),
        skipIfActiveMinutes: input.skipIfActiveMinutes,
        state: input.enabled === false ? "paused" : "tracking",
      },
      input,
    );
    this.watches.push(w);
    this.save();
    this.bus.emit("watch.updated", { watch: forClient(w) });
    return w;
  }

  update(id: string, patch: Partial<Watch>): Watch {
    const w = this.get(id);
    if (!w) throw new Error(t("watch.noGoal", { id }));
    const { id: _i, createdBy: _c, ...rest } = patch;
    // validate a copy first: a rejected patch must not half-apply
    const next = validate(syncState(w, { ...w, ...rest } as Watch, rest), rest);
    Object.assign(w, next);
    this.save();
    this.bus.emit("watch.updated", { watch: forClient(w) });
    return w;
  }

  /**
   * A new progress line for the goal (from update_goal, a probe check or a
   * schedule run). `state` done/paused also stops the mechanism; tracking or
   * waiting runs it again.
   */
  progress(id: string, text: string, upd: GoalUpdate = {}): Watch {
    const w = this.get(id);
    if (!w) throw new Error(t("watch.noGoal", { id }));
    const line = oneLine(text);
    if (upd.state && !GOAL_STATES.includes(upd.state)) throw new Error(t("watch.badState", { states: GOAL_STATES.join(" / ") }));
    const now = Date.now();
    if (line) {
      w.progress = line;
      w.progressAt = now;
      w.history = [...(w.history ?? []), { at: now, text: line }].slice(-HISTORY);
    }
    if (upd.ratio === null) delete w.ratio;
    else if (upd.ratio !== undefined && Number.isFinite(upd.ratio)) w.ratio = Math.min(1, Math.max(0, upd.ratio));
    if (upd.outcome) w.outcome = oneLine(upd.outcome);
    if (upd.state) {
      w.state = upd.state;
      w.enabled = upd.state === "tracking" || upd.state === "waiting";
    }
    this.save();
    this.bus.emit("watch.updated", { watch: forClient(w) });
    return w;
  }

  // touch updates bookkeeping fields without broadcasting a user-visible change.
  touch(id: string, patch: Partial<Watch>): void {
    const w = this.get(id);
    if (!w) return;
    Object.assign(w, patch);
    this.save();
  }

  remove(id: string): boolean {
    const before = this.watches.length;
    this.watches = this.watches.filter((w) => w.id !== id);
    if (before === this.watches.length) return false;
    this.save();
    this.bus.emit("watch.updated", { removed: id });
    return true;
  }

  private save(): void {
    writeJson(this.path, this.watches);
  }
}

/**
 * A schedule watch's cron: its own, or (a list saved before cron) the one its
 * `at` times and day of the month stand for. Undefined for interval schedules.
 */
export function watchCron(w: Pick<Watch, "kind" | "cron" | "at" | "dayOfMonth">): string | undefined {
  if (w.kind !== "schedule") return undefined;
  return w.cron || legacyCron(w);
}

function legacyCron(w: Pick<Watch, "kind" | "cron" | "at" | "dayOfMonth">): string | undefined {
  if (w.kind !== "schedule" || w.cron || !w.at?.length) return undefined;
  try {
    return atToCron(w.at, w.dayOfMonth);
  } catch {
    return undefined;
  }
}

/** A watch as the app gets it: with `when`, its timing in the host's words (the app can't read every cron). */
export function forClient(w: Watch): Watch & { when: string } {
  return { ...w, when: scheduleText(w) };
}

/** How a watch's timing reads to people: 「每月最后一天 20:00」「每周五 09:00」「每 30 分钟检查」. */
export function scheduleText(w: Pick<Watch, "kind" | "at" | "dayOfMonth" | "intervalMinutes"> & { cron?: string }): string {
  if (w.kind === "check") return t("watch.sched.check", { n: w.intervalMinutes ?? "" });
  if (w.cron && !w.at?.length) return describeCron(w.cron);
  if (!w.at?.length) return t("watch.sched.every", { n: w.intervalMinutes ?? "" });
  const day = !w.dayOfMonth ? t("watch.sched.daily") : w.dayOfMonth === -1 ? t("watch.sched.lastDay") : t("watch.sched.monthDay", { d: w.dayOfMonth });
  return t("watch.sched.withTimes", { day, times: w.at.join(t("watch.timeSep")) });
}

// A progress line is one short line the owner reads at a glance.
export function oneLine(text: string): string {
  const plain = text.replace(/[*_`#>|]+/g, "").replace(/^\s*[-•·]\s*/gm, "");
  const first = plain.replace(/\s+/g, " ").trim().split(/(?<=[。！？!?])\s*/)[0] ?? "";
  return first.length > PROGRESS_MAX ? `${first.slice(0, PROGRESS_MAX - 1)}…` : first;
}

// Keep `enabled` (the mechanism) and `state` (what the owner sees) in step
// when a patch changes only one of them.
function syncState(before: Watch, next: Watch, patch: Partial<Watch>): Watch {
  if (patch.state && !GOAL_STATES.includes(patch.state)) throw new Error(t("watch.badState", { states: GOAL_STATES.join(" / ") }));
  if (patch.state !== undefined && patch.enabled === undefined) {
    next.enabled = patch.state === "tracking" || patch.state === "waiting";
  } else if (patch.enabled !== undefined && patch.state === undefined && patch.enabled !== before.enabled) {
    next.state = patch.enabled ? (before.state === "waiting" ? "waiting" : "tracking") : "paused";
  }
  return next;
}

// Which schedule fields a new watch or a change gave.
type Given = Partial<Pick<Watch, "cron" | "at" | "dayOfMonth" | "intervalMinutes">>;

function validate(w: Watch, given: Given): Watch {
  if (!w.title?.trim()) throw new Error(t("watch.needTitle"));
  if (!w.instruction?.trim()) throw new Error(t("watch.needInstruction"));
  resolveSchedule(w, given);
  if (w.at) {
    if (!Array.isArray(w.at) || w.at.some((t) => parseHHMM(t) === null)) throw new Error(t("watch.badAt"));
    if (!w.at.length) w.at = undefined;
  }
  if (w.dayOfMonth === null || w.dayOfMonth === 0) w.dayOfMonth = undefined;
  if (w.dayOfMonth !== undefined) {
    const d = Number(w.dayOfMonth);
    if (!Number.isInteger(d) || !(d === -1 || (d >= 1 && d <= 31))) throw new Error(t("watch.badDay"));
    if (w.kind !== "schedule" || !w.at) throw new Error(t("watch.monthlyNeeds"));
    w.dayOfMonth = d;
  }
  if (w.kind === "check") {
    w.intervalMinutes = Math.max(5, Math.round(w.intervalMinutes ?? 60));
  } else if (!w.cron && !w.intervalMinutes) {
    throw new Error(t("watch.needTiming"));
  } else if (w.intervalMinutes !== undefined && w.intervalMinutes !== null) {
    w.intervalMinutes = Math.max(5, Math.round(Number(w.intervalMinutes) || 5));
  }
  return w;
}

/**
 * A schedule is kept as cron (`cron`). `at` times and a day of the month are
 * another way to give one: they become its cron, and a cron that is one of
 * them (daily, or one day a month) shows as them too, for apps that read
 * only those. An interval schedule has no cron. Whatever a change names wins:
 * a cron, else `at` / a day of the month, else an interval; a change naming
 * none keeps the schedule.
 */
function resolveSchedule(w: Watch, given: Given): void {
  // Given means present, or null (the app clears a field with null).
  const hasCron = given.cron !== undefined;
  const hasAt = given.at !== undefined || given.dayOfMonth !== undefined;
  const cron = typeof w.cron === "string" ? w.cron.trim() : "";
  if (w.kind !== "schedule") {
    if (hasCron && cron) throw new Error(t("watch.cronNeedsSchedule"));
    w.cron = undefined;
    return;
  }
  if (hasCron && cron) {
    if (given.at?.length || given.dayOfMonth) throw new Error(t("watch.cronAndAt"));
    w.cron = normalizeCron(cron);
    const at = cronToAt(w.cron);
    w.at = at?.at;
    w.dayOfMonth = at?.dayOfMonth;
    w.intervalMinutes = undefined;
  } else if (hasAt) {
    // (with an empty cron too: the app sends cron null beside daily times)
    if (w.at !== undefined && w.at !== null && !Array.isArray(w.at)) throw new Error(t("watch.badAt"));
    if (w.at?.some((s) => parseHHMM(s) === null)) throw new Error(t("watch.badAt"));
    w.cron = w.at?.length ? atToCron(w.at, validDay(w.dayOfMonth)) : undefined;
  } else if (hasCron) {
    // An empty cron clears the timed schedule (an interval may remain).
    w.cron = w.at = w.dayOfMonth = undefined;
  } else if (given.intervalMinutes) {
    w.cron = w.at = w.dayOfMonth = undefined;
  } else if (!cron) {
    w.cron = legacyCron(w);
  }
  if (w.cron) w.intervalMinutes = undefined;
}

function validDay(d: number | undefined | null): number | undefined {
  if (d === null || d === undefined || d === 0) return undefined;
  if (!Number.isInteger(d) || !(d === -1 || (d >= 1 && d <= 31))) throw new Error(t("watch.badDay"));
  return d;
}
