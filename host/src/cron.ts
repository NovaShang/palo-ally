import { t, type MsgKey } from "./i18n/index.ts";
import { parseHHMM, zonedParts } from "./util.ts";

// A watch's schedule as crontab expressions (minute hour day-of-month month
// day-of-week), read in the owner's time zone. Several may be given, joined
// by ";": a minute matching any of them is a slot. Each field takes *, a
// number, a range a-b, a list a,b and a step */n or a-b/n; months and
// weekdays also take names (jan, fri); weekday 0 and 7 are Sunday. The
// day-of-month field also takes L, the month's last day. As in cron, when
// both the day of the month and the weekday are restricted, a day matching
// either one is a slot.

interface CronExpr {
  minutes: Set<number>;
  hours: Set<number>;
  days: Set<number>;
  lastDay: boolean;
  months: Set<number>;
  weekdays: Set<number>;
  daysAny: boolean; // the day-of-month field starts with *
  weekdaysAny: boolean;
  src: string;
}

interface Field {
  key: "minute" | "hour" | "day" | "month" | "weekday";
  min: number;
  max: number;
  names?: string[];
}

const FIELDS: Field[] = [
  { key: "minute", min: 0, max: 59 },
  { key: "hour", min: 0, max: 23 },
  { key: "day", min: 1, max: 31 },
  { key: "month", min: 1, max: 12, names: ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"] },
  { key: "weekday", min: 0, max: 7, names: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] },
];

// Slots closer than this would run the assistant more often than an interval schedule may.
const MIN_GAP_MINUTES = 5;

class CronError extends Error {}

function bad(why: string): never {
  throw new CronError(why);
}

function num(s: string, f: Field): number {
  const i = f.names?.indexOf(s.toLowerCase()) ?? -1;
  const n = i >= 0 ? i + (f.min === 1 ? 1 : 0) : /^\d+$/.test(s) ? Number(s) : NaN;
  if (!Number.isInteger(n) || n < f.min || n > f.max) bad(t("cron.badValue", { field: t(`cron.field.${f.key}`), value: s, min: f.min, max: f.max }));
  return n;
}

function parseField(src: string, f: Field): { values: Set<number>; last: boolean } {
  const values = new Set<number>();
  let last = false;
  for (const part of src.split(",")) {
    if (f.key === "day" && part.toUpperCase() === "L") {
      last = true;
      continue;
    }
    const m = /^(\*|[a-z0-9]+(?:-[a-z0-9]+)?)(?:\/(\d+))?$/i.exec(part);
    if (!m) bad(t("cron.badPart", { field: t(`cron.field.${f.key}`), value: part }));
    const step = m[2] === undefined ? 1 : Number(m[2]);
    if (!(step >= 1)) bad(t("cron.badPart", { field: t(`cron.field.${f.key}`), value: part }));
    let lo: number;
    let hi: number;
    if (m[1] === "*") {
      lo = f.min;
      hi = f.key === "weekday" ? 6 : f.max;
    } else {
      const [a, b] = m[1]!.split("-");
      lo = num(a!, f);
      hi = b === undefined ? (m[2] === undefined ? lo : f.max) : num(b, f);
      if (hi < lo) bad(t("cron.badPart", { field: t(`cron.field.${f.key}`), value: part }));
    }
    for (let v = lo; v <= hi; v += step) values.add(f.key === "weekday" && v === 7 ? 0 : v);
  }
  return { values, last };
}

function parseOne(src: string): CronExpr {
  const parts = src.trim().split(/\s+/);
  if (parts.length !== 5) bad(t("cron.fieldCount", { n: parts.length }));
  const [mi, h, d, mo, wd] = parts.map((p, i) => parseField(p, FIELDS[i]!));
  const minutes = [...mi!.values].sort((a, b) => a - b);
  for (let i = 1; i < minutes.length; i++) {
    if (minutes[i]! - minutes[i - 1]! < MIN_GAP_MINUTES) bad(t("cron.tooOften", { n: MIN_GAP_MINUTES }));
  }
  return {
    minutes: mi!.values,
    hours: h!.values,
    days: d!.values,
    lastDay: d!.last,
    months: mo!.values,
    weekdays: wd!.values,
    daysAny: parts[2]!.startsWith("*"),
    weekdaysAny: parts[4]!.startsWith("*"),
    src: parts.join(" "),
  };
}

const cache = new Map<string, CronExpr[]>();

/** The expressions of a schedule, or an error saying what is wrong with it. */
export function parseCron(src: string): CronExpr[] {
  const hit = cache.get(src);
  if (hit) return hit;
  const pieces = src.split(";").map((s) => s.trim()).filter(Boolean);
  if (!pieces.length) throw new Error(t("watch.badCron", { expr: src, why: t("cron.fieldCount", { n: 0 }) }));
  let exprs: CronExpr[];
  try {
    exprs = pieces.map(parseOne);
  } catch (e) {
    if (e instanceof CronError) throw new Error(t("watch.badCron", { expr: src.trim(), why: e.message }));
    throw e;
  }
  if (cache.size > 200) cache.clear();
  cache.set(src, exprs);
  return exprs;
}

/** The stored form: single spaces, expressions joined by "; ". Throws on a bad one. */
export function normalizeCron(src: string): string {
  return parseCron(src).map((e) => e.src).join("; ");
}

export interface WallMinute {
  year: number;
  month: number; // 1–12
  day: number;
  hour: number;
  minute: number;
}

function lastDayOf(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function matchesOne(e: CronExpr, w: WallMinute): boolean {
  if (!e.minutes.has(w.minute) || !e.hours.has(w.hour) || !e.months.has(w.month)) return false;
  const dayHit = e.days.has(w.day) || (e.lastDay && w.day === lastDayOf(w.year, w.month));
  const weekdayHit = e.weekdays.has(new Date(Date.UTC(w.year, w.month - 1, w.day)).getUTCDay());
  return e.daysAny || e.weekdaysAny ? dayHit && weekdayHit : dayHit || weekdayHit;
}

export function cronMatches(exprs: CronExpr[], w: WallMinute): boolean {
  return exprs.some((e) => matchesOne(e, w));
}

// Wall-clock minutes as if the zone's local time were UTC: plain arithmetic on dates.
function wallOf(ms: number, tz: string): number {
  const p = zonedParts(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

function wallParts(wall: number): WallMinute & { key: string } {
  const d = new Date(wall);
  const pad = (n: number) => String(n).padStart(2, "0");
  const w = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes() };
  return { ...w, key: `${w.year}-${pad(w.month)}-${pad(w.day)} ${pad(w.hour)}:${pad(w.minute)}` };
}

/**
 * The latest slot of the schedule within `windowMs` before `now`, in the
 * zone's wall time: its key ("YYYY-MM-DD HH:MM") and when it came. A wall
 * time skipped when the clocks go forward comes at the first minute after the
 * jump; one repeated when they go back has the same key both times.
 */
export function latestSlot(cron: string, now: number, tz: string, windowMs: number): { key: string; at: number } | null {
  const exprs = parseCron(cron);
  const base = Math.floor(now / 60_000) * 60_000;
  const steps = Math.floor(windowMs / 60_000);
  // Without a clock change in the window the offset is one number; with one, ask the zone each minute.
  const offNow = wallOf(base, tz) - base;
  const steady = wallOf(base - steps * 60_000, tz) - (base - steps * 60_000) === offNow;
  const wallAt = (ms: number) => (steady ? ms + offNow : wallOf(ms, tz));
  let wall = wallAt(base);
  for (let k = 0; k <= steps; k++) {
    const at = base - k * 60_000;
    const prev = wallAt(at - 60_000);
    // Wall minutes this instant stands for: itself, and any the clocks jumped over to reach it.
    const from = wall - prev > 60_000 ? prev + 60_000 : wall;
    for (let m = wall; m >= from; m -= 60_000) {
      const p = wallParts(m);
      if (cronMatches(exprs, p)) return { key: p.key, at };
    }
    wall = prev;
  }
  return null;
}

// ---- the old shape: daily times, optionally on one day of the month ----

/**
 * `at` times (and a day of the month: 1–31, -1 the last) as cron. The 29th
 * to 31st fall on a shorter month's last day, as they always have.
 */
export function atToCron(at: string[], dayOfMonth?: number): string {
  const mins = [...new Set(at.map((s) => parseHHMM(s)).filter((m): m is number => m !== null))].sort((a, b) => a - b);
  if (!mins.length) throw new Error(t("watch.badAt"));
  const byMinute = new Map<number, number[]>();
  for (const m of mins) byMinute.set(m % 60, [...(byMinute.get(m % 60) ?? []), Math.floor(m / 60)]);
  const times = [...byMinute].map(([m, hs]) => `${m} ${hs.join(",")}`);
  const d = dayOfMonth ?? 0;
  const days = !d ? ["* * *"] : d === -1 || d === 31 ? ["L * *"] : d <= 28 ? [`${d} * *`] : [`${d} 1,3-12 *`, "L 2 *"];
  return days.flatMap((day) => times.map((time) => `${time} ${day}`)).join("; ");
}

// One firing pattern per (minute, hour) pair, so groupings of the same times compare equal.
function atoms(cron: string): Set<string> {
  const out = new Set<string>();
  for (const e of parseCron(cron)) {
    const set = (s: Set<number>) => [...s].sort((a, b) => a - b).join(",");
    const day = `${set(e.days)}${e.lastDay ? "L" : ""}${e.daysAny ? "*" : ""}|${set(e.months)}|${set(e.weekdays)}${e.weekdaysAny ? "*" : ""}`;
    for (const h of e.hours) for (const m of e.minutes) out.add(`${h}:${m}|${day}`);
  }
  return out;
}

const SUGAR_MAX_TIMES = 24;

/**
 * The same schedule as `at` times and a day of the month, when it is one
 * (daily, or monthly on one day): what apps that don't read cron show and
 * edit. Undefined for any other schedule (weekly, several days, …).
 */
export function cronToAt(cron: string): { at: string[]; dayOfMonth?: number } | undefined {
  let exprs: CronExpr[];
  try {
    exprs = parseCron(cron);
  } catch {
    return undefined;
  }
  const times = new Set<string>();
  for (const e of exprs) {
    if (e.hours.size * e.minutes.size > SUGAR_MAX_TIMES) return undefined;
    for (const h of e.hours) for (const m of e.minutes) times.add(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
  }
  const first = exprs[0]!;
  const dayOfMonth = first.daysAny ? undefined : first.lastDay ? -1 : first.days.size === 1 ? [...first.days][0] : NaN;
  if (Number.isNaN(dayOfMonth)) return undefined;
  const at = [...times].sort();
  try {
    const want = atoms(atToCron(at, dayOfMonth));
    const have = atoms(cron);
    if (want.size !== have.size || [...want].some((a) => !have.has(a))) return undefined;
  } catch {
    return undefined;
  }
  return dayOfMonth === undefined ? { at } : { at, dayOfMonth };
}

// ---- how a schedule reads to people ----

const DESCRIBE_MAX_TIMES = 8;
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAY_KEYS: MsgKey[] = ["watch.weekday.0", "watch.weekday.1", "watch.weekday.2", "watch.weekday.3", "watch.weekday.4", "watch.weekday.5", "watch.weekday.6"];

function sameSet(s: Set<number>, values: number[]): boolean {
  return s.size === values.length && values.every((v) => s.has(v));
}

function describeOne(e: CronExpr): { day: string; times: string[] } | undefined {
  if (e.hours.size * e.minutes.size > DESCRIBE_MAX_TIMES) return undefined;
  // Every month, and a * that really is every day or weekday (*/2 is not).
  if (e.months.size !== 12 || (e.daysAny && e.days.size !== 31) || (e.weekdaysAny && e.weekdays.size !== 7)) return undefined;
  const times: string[] = [];
  for (const h of e.hours) for (const m of e.minutes) times.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
  times.sort();
  let day: string;
  if (e.daysAny && e.weekdaysAny) day = t("watch.sched.daily");
  else if (e.daysAny) {
    if (sameSet(e.weekdays, [1, 2, 3, 4, 5])) day = t("watch.sched.workdays");
    else if (sameSet(e.weekdays, [0, 6])) day = t("watch.sched.weekend");
    else day = t("watch.sched.weekly", { days: WEEK_ORDER.filter((d) => e.weekdays.has(d)).map((d) => t(WEEKDAY_KEYS[d]!)).join(t("watch.weekdaySep")) });
  } else if (e.weekdaysAny) {
    if (e.lastDay && !e.days.size) day = t("watch.sched.lastDay");
    else if (e.lastDay) return undefined;
    else day = t("watch.sched.monthDay", { d: [...e.days].sort((a, b) => a - b).join(t("watch.timeSep")) });
  } else return undefined;
  return { day, times };
}

/** 「每周五 09:00」「工作日 09:00；周末 10:00」, or the expression itself when there are no plain words for it. */
export function describeCron(cron: string): string {
  let exprs: CronExpr[];
  try {
    exprs = parseCron(cron);
  } catch {
    return t("watch.sched.cron", { expr: cron });
  }
  const groups = new Map<string, string[]>();
  for (const e of exprs) {
    const d = describeOne(e);
    if (!d) return t("watch.sched.cron", { expr: exprs.map((x) => x.src).join("; ") });
    groups.set(d.day, [...new Set([...(groups.get(d.day) ?? []), ...d.times])].sort());
  }
  return [...groups].map(([day, times]) => t("watch.sched.withTimes", { day, times: times.join(t("watch.timeSep")) })).join(t("watch.groupSep"));
}
