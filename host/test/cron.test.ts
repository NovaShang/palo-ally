import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { Bus } from "../src/bus.ts";
import { atToCron, cronToAt, describeCron, latestSlot, normalizeCron, parseCron } from "../src/cron.ts";
import { dueSlot } from "../src/probe.ts";
import type { Watch } from "../src/types.ts";
import { WatchStore, forClient, scheduleText } from "../src/watches.ts";
import { cleanup, tmpPaths } from "./helpers.ts";

const w = (over: Partial<Watch>): Watch => ({ id: "w", title: "t", kind: "schedule", instruction: "i", enabled: true, createdBy: "user", createdAt: 0, ...over });
const utc = (y: number, m: number, d: number, hh: number, mm: number) => Date.UTC(y, m - 1, d, hh, mm);

describe("cron expressions", () => {
  test("fields: lists, ranges, steps, names, Sunday as 0 or 7", () => {
    expect(normalizeCron("  0   9 * *   FRI ")).toBe("0 9 * * FRI");
    expect(normalizeCron("0 9 * * 5;0 10 * * sun")).toBe("0 9 * * 5; 0 10 * * sun");
    // 2026-12-20 is a Sunday
    expect(latestSlot("0 9 * * 7", utc(2026, 12, 20, 9, 0), "UTC", 0)?.key).toBe("2026-12-20 09:00");
    expect(latestSlot("0 9 * * 0", utc(2026, 12, 20, 9, 0), "UTC", 0)?.key).toBe("2026-12-20 09:00");
    expect(latestSlot("0 9 * * mon-fri", utc(2026, 12, 20, 9, 0), "UTC", 0)).toBeNull();
    expect(latestSlot("0 9 * * 5-7", utc(2026, 12, 20, 9, 0), "UTC", 0)?.key).toBe("2026-12-20 09:00");
    expect(latestSlot("*/15 9-17/2 * dec *", utc(2026, 12, 21, 11, 45), "UTC", 0)?.key).toBe("2026-12-21 11:45");
    expect(latestSlot("*/15 9-17/2 * dec *", utc(2026, 12, 21, 10, 45), "UTC", 0)).toBeNull();
    expect(latestSlot("*/15 * * nov *", utc(2026, 12, 21, 10, 45), "UTC", 0)).toBeNull();
  });

  test("a bad expression says what is wrong and how cron is written", () => {
    expect(() => parseCron("0 9 * *")).toThrow("5");
    expect(() => parseCron("0 9 * * 5")).not.toThrow();
    expect(() => parseCron("0 24 * * *")).toThrow("0–23");
    expect(() => parseCron("0 9 * * fry")).toThrow("fry");
    expect(() => parseCron("0 9 5-1 * *")).toThrow("5-1");
    expect(() => parseCron("* * * * *")).toThrow("5 分钟");
    expect(() => parseCron("*/5 * * * *")).not.toThrow();
    expect(() => parseCron("0 9 * * 5; nope")).toThrow('"0 9 * * 5"');
    expect(() => parseCron("")).toThrow();
  });

  test("day of month and weekday both given: either one matches, as in cron", () => {
    // the 1st, or any Monday; 2026-12-21 is a Monday
    expect(latestSlot("0 9 1 * 1", utc(2026, 12, 21, 9, 0), "UTC", 0)?.key).toBe("2026-12-21 09:00");
    expect(latestSlot("0 9 1 * 1", utc(2027, 1, 1, 9, 0), "UTC", 0)?.key).toBe("2027-01-01 09:00");
    expect(latestSlot("0 9 1 * 1", utc(2026, 12, 22, 9, 0), "UTC", 0)).toBeNull();
    // L: the month's last day
    expect(latestSlot("0 20 L * *", utc(2027, 2, 28, 20, 0), "UTC", 0)?.key).toBe("2027-02-28 20:00");
    expect(latestSlot("0 20 L * *", utc(2028, 2, 28, 20, 0), "UTC", 0)).toBeNull();
  });

  test("at times and a day of the month as cron, and back", () => {
    expect(atToCron(["08:30"])).toBe("30 8 * * *");
    expect(atToCron(["20:00", "08:00", "08:30"])).toBe("0 8,20 * * *; 30 8 * * *");
    expect(atToCron(["09:00"], 1)).toBe("0 9 1 * *");
    expect(atToCron(["09:00"], -1)).toBe("0 9 L * *");
    expect(atToCron(["09:00"], 31)).toBe("0 9 L * *");
    expect(atToCron(["09:00"], 30)).toBe("0 9 30 1,3-12 *; 0 9 L 2 *");
    expect(cronToAt("30 8 * * *")).toEqual({ at: ["08:30"] });
    expect(cronToAt("0 8 * * *; 0 20 * * *; 30 8 * * *")).toEqual({ at: ["08:00", "08:30", "20:00"] });
    expect(cronToAt("0 9 L * *")).toEqual({ at: ["09:00"], dayOfMonth: -1 });
    expect(cronToAt("0 9 30 1,3-12 *; 0 9 L 2 *")).toEqual({ at: ["09:00"], dayOfMonth: 30 });
    expect(cronToAt("0 9 15 * *")).toEqual({ at: ["09:00"], dayOfMonth: 15 });
    // not one of them
    expect(cronToAt("0 9 * * 5")).toBeUndefined();
    expect(cronToAt("0 9 31 * *")).toBeUndefined(); // cron's 31st skips short months
    expect(cronToAt("0 9 1,15 * *")).toBeUndefined();
    expect(cronToAt("0 9 */2 * *")).toBeUndefined();
    expect(cronToAt("*/5 * * * *")).toBeUndefined();
    expect(cronToAt("0 9 * 6 *")).toBeUndefined();
  });

  test("reads as plain words, or as itself", () => {
    expect(describeCron("0 9 * * 5")).toBe("每周五 09:00");
    expect(describeCron("0 9 * * 1,3,5")).toBe("每周一、三、五 09:00");
    expect(describeCron("0 20 * * 0")).toBe("每周日 20:00");
    expect(describeCron("30 8 * * 1-5; 0 10 * * 0,6")).toBe("工作日 08:30；周末 10:00");
    expect(describeCron("0 9 1,15 * *")).toBe("每月 1、15 号 09:00");
    expect(describeCron("0 9 * * *")).toBe("每天 09:00");
    expect(describeCron("*/15 9-17 * * 1-5")).toBe("按 cron「*/15 9-17 * * 1-5」");
    expect(describeCron("0 9 */2 * 5")).toBe("按 cron「0 9 */2 * 5」");
    expect(describeCron("0 9 1 * 5")).toBe("按 cron「0 9 1 * 5」");
  });
});

describe("cron schedules fire", () => {
  test("weekly: only on its weekday", () => {
    const fri = w({ cron: "0 9 * * 5" });
    expect(dueSlot(fri, utc(2026, 12, 25, 9, 5), "UTC")).toBe("2026-12-25 09:00"); // a Friday
    expect(dueSlot(fri, utc(2026, 12, 24, 9, 5), "UTC")).toBeNull();
    expect(dueSlot({ ...fri, firedSlots: ["2026-12-25 09:00"] }, utc(2026, 12, 25, 9, 5), "UTC")).toBeNull();
    // in the owner's zone: Friday 09:00 in Shanghai is Friday 01:00 UTC
    expect(dueSlot(fri, utc(2026, 12, 25, 1, 5), "Asia/Shanghai")).toBe("2026-12-25 09:00");
    expect(dueSlot(fri, utc(2026, 12, 25, 9, 5), "Asia/Shanghai")).toBeNull();
  });

  test("only the latest missed slot is caught up", () => {
    const twice = w({ at: ["08:00", "12:00"] });
    expect(dueSlot(twice, utc(2026, 12, 21, 13, 0), "UTC")).toBe("2026-12-21 12:00");
    expect(dueSlot({ ...twice, firedSlots: ["2026-12-21 12:00"] }, utc(2026, 12, 21, 13, 0), "UTC")).toBeNull();
    expect(dueSlot(w({ cron: "*/5 * * * *" }), utc(2026, 12, 21, 13, 7), "UTC")).toBe("2026-12-21 13:05");
  });

  test("clock changes: a skipped time runs after the jump, a repeated one once", () => {
    const LA = "America/Los_Angeles";
    // 2027-03-14 02:00 PST jumps to 03:00 PDT (10:00 UTC)
    const early = w({ cron: "30 2 * * *" });
    expect(dueSlot(early, utc(2027, 3, 14, 9, 59), LA)).toBeNull(); // 01:59 PST
    expect(dueSlot(early, utc(2027, 3, 14, 10, 0), LA)).toBe("2027-03-14 02:30"); // 03:00 PDT
    expect(dueSlot(early, utc(2027, 3, 14, 11, 0), LA)).toBe("2027-03-14 02:30"); // still caught up later
    expect(dueSlot(w({ at: ["02:30"] }), utc(2027, 3, 14, 10, 1), LA)).toBe("2027-03-14 02:30");
    // 2026-11-01 02:00 PDT goes back to 01:00 PST: 01:30 comes twice (08:30 and 09:30 UTC)
    const night = w({ cron: "30 1 * * *" });
    expect(dueSlot(night, utc(2026, 11, 1, 8, 30), LA)).toBe("2026-11-01 01:30");
    expect(dueSlot({ ...night, firedSlots: ["2026-11-01 01:30"] }, utc(2026, 11, 1, 9, 30), LA)).toBeNull();
    // a weekday cron the Friday after: plain 09:00 PST
    expect(dueSlot(w({ cron: "0 9 * * 5" }), utc(2026, 11, 6, 17, 0), LA)).toBe("2026-11-06 09:00");
  });
});

describe("watches keep their schedule as cron", () => {
  const base = { title: "周报", instruction: "整理这周的进展" };

  test("cron given: stored, kind schedule; at and dayOfMonth only when it is one of them", () => {
    const paths = tmpPaths();
    const store = new WatchStore(paths.watches, new Bus());
    const weekly = store.add({ ...base, cron: "0 9  * * 5" }, "agent");
    expect(weekly).toMatchObject({ kind: "schedule", cron: "0 9 * * 5" });
    expect(weekly.at).toBeUndefined();
    expect(weekly.dayOfMonth).toBeUndefined();
    expect(scheduleText(weekly)).toBe("每周五 09:00");
    const daily = store.add({ ...base, cron: "30 8 * * *" }, "agent");
    expect(daily).toMatchObject({ cron: "30 8 * * *", at: ["08:30"] });
    expect(scheduleText(daily)).toBe("每天 08:30");
    const sugar = store.add({ ...base, at: ["20:00"], dayOfMonth: -1 }, "agent");
    expect(sugar).toMatchObject({ cron: "0 20 L * *", at: ["20:00"], dayOfMonth: -1 });
    expect(scheduleText(sugar)).toBe("每月最后一天 20:00");
    expect(store.add({ ...base, intervalMinutes: 30, kind: "schedule" }, "agent").cron).toBeUndefined();

    expect(() => store.add({ ...base, cron: "0 9 * *" }, "agent")).toThrow("5 段");
    expect(() => store.add({ ...base, cron: "0 9 * * 5", at: ["09:00"] }, "agent")).toThrow("只给一个");
    expect(() => store.add({ ...base, kind: "check", cron: "0 9 * * 5" }, "agent")).toThrow("kind=schedule");
    cleanup(paths);
  });

  test("changes: a cron, at times, an interval; a change naming none keeps it", () => {
    const paths = tmpPaths();
    const store = new WatchStore(paths.watches, new Bus());
    const g = store.add({ ...base, at: ["09:00"] }, "agent");
    expect(store.update(g.id, { cron: "0 9 * * 5" })).toMatchObject({ cron: "0 9 * * 5", at: undefined });
    expect(store.update(g.id, { title: "周五周报" }).cron).toBe("0 9 * * 5");
    expect(store.update(g.id, { enabled: false }).cron).toBe("0 9 * * 5");
    // a rejected change doesn't half-apply
    expect(() => store.update(g.id, { cron: "0 9 * * 8" })).toThrow("0–7");
    expect(store.get(g.id)!.cron).toBe("0 9 * * 5");
    // a monthly day needs at times, which a weekly cron doesn't have
    expect(() => store.update(g.id, { dayOfMonth: 1 })).toThrow();
    // the app's editor sends at, dayOfMonth and intervalMinutes together
    const app = store.update(g.id, { at: ["10:00"], dayOfMonth: 15, intervalMinutes: null as unknown as number });
    expect(app).toMatchObject({ cron: "0 10 15 * *", at: ["10:00"], dayOfMonth: 15 });
    const iv = store.update(g.id, { at: null as unknown as string[], dayOfMonth: null as unknown as number, intervalMinutes: 30 });
    expect(iv.cron).toBeUndefined();
    expect(iv.intervalMinutes).toBe(30);
    expect(store.update(g.id, { cron: "0 20 * * 0" })).toMatchObject({ cron: "0 20 * * 0", intervalMinutes: undefined });
    // the assistant's interval alone moves it to an interval
    expect(store.update(g.id, { intervalMinutes: 60 })).toMatchObject({ cron: undefined, intervalMinutes: 60 });
    // a check has no cron
    store.update(g.id, { cron: "0 9 * * 5" });
    expect(store.update(g.id, { kind: "check" }).cron).toBeUndefined();
    cleanup(paths);
  });

  test("the app: sends its weekly cron or daily times with the other fields null, and gets `when`", () => {
    const paths = tmpPaths();
    const events: unknown[] = [];
    const bus = new Bus();
    bus.on((name, data) => name === "watch.updated" && events.push(data));
    const s2 = new WatchStore(paths.watches, bus);
    const g = s2.add({ ...base, at: ["09:00"] }, "user");
    const nulls = { at: null, dayOfMonth: null, intervalMinutes: null, cron: null } as unknown as Partial<Watch>;
    expect(s2.update(g.id, { ...nulls, cron: "0 9 * * 1,3" })).toMatchObject({ cron: "0 9 * * 1,3", at: undefined });
    expect(forClient(s2.get(g.id)!).when).toBe("每周一、三 09:00");
    expect(events.at(-1)).toMatchObject({ watch: { cron: "0 9 * * 1,3", when: "每周一、三 09:00" } });
    expect(s2.update(g.id, { ...nulls, at: ["08:00"] })).toMatchObject({ cron: "0 8 * * *", at: ["08:00"] });
    expect(forClient(s2.get(g.id)!).when).toBe("每天 08:00");
    cleanup(paths);
  });

  test("a list saved before cron gets one on load, and fires as before", () => {
    const paths = tmpPaths();
    const old = [
      { id: "w_a", title: "晨报", kind: "schedule", instruction: "i", at: ["08:30", "20:00"], enabled: true, createdBy: "user", firedSlots: ["2026-12-21 08:30"] },
      { id: "w_b", title: "对账", kind: "schedule", instruction: "i", at: ["20:00"], dayOfMonth: 30, enabled: true, createdBy: "agent" },
      { id: "w_c", title: "电量", kind: "check", instruction: "i", intervalMinutes: 15, enabled: true, createdBy: "agent" },
      { id: "w_d", title: "喝水", kind: "schedule", instruction: "i", intervalMinutes: 60, enabled: true, createdBy: "agent" },
    ];
    writeFileSync(paths.watches, JSON.stringify(old));
    const store = new WatchStore(paths.watches, new Bus());
    expect(store.get("w_a")).toMatchObject({ cron: "30 8 * * *; 0 20 * * *", at: ["08:30", "20:00"], firedSlots: ["2026-12-21 08:30"] });
    expect(store.get("w_b")).toMatchObject({ cron: "0 20 30 1,3-12 *; 0 20 L 2 *", dayOfMonth: 30 });
    expect(store.get("w_c")!.cron).toBeUndefined();
    expect(store.get("w_d")!.cron).toBeUndefined();
    const saved = JSON.parse(readFileSync(paths.watches, "utf8")) as Watch[];
    expect(saved.find((x) => x.id === "w_a")!.cron).toBe("30 8 * * *; 0 20 * * *");
    // the slot fired before the move isn't fired again
    expect(dueSlot(store.get("w_a")!, utc(2026, 12, 21, 9, 0), "UTC")).toBeNull();
    expect(dueSlot(store.get("w_b")!, utc(2027, 2, 28, 20, 5), "UTC")).toBe("2027-02-28 20:00");
    expect(scheduleText(store.get("w_b")!)).toBe("每月 30 号 20:00");
    cleanup(paths);
  });
});
