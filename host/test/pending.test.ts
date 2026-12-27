import { describe, expect, test } from "bun:test";
import { Audit } from "../src/audit.ts";
import { Bus } from "../src/bus.ts";
import { CONTEXT_MAX, PendingStore, PUT_AWAY_MS, SNOOZE_AFTER_REMINDER_MS, STALE_MS } from "../src/pending.ts";
import { handleRpc } from "../src/rpc.ts";
import type { FakeScript } from "./fakeDriver.ts";
import { cleanup, makeHub, tick, tmpPaths } from "./helpers.ts";

// 等你的事: the host keeps what the owner must decide (docs/workbench-design/decisions-queue.html).

function store(now = { t: 1_000_000_000_000 }) {
  const paths = tmpPaths();
  const bus = new Bus();
  const events: any[] = [];
  bus.on((e, d) => e === "pending.updated" && events.push(d));
  const s = new PendingStore(`${paths.state}/pending.json`, bus, new Audit(paths.audit), () => "Palo", () => now.t);
  return { s, bus, paths, events, now };
}

describe("PendingStore", () => {
  test("add, the same one twice is one item, resolve, ignore, reopen; kept across a restart", () => {
    const { s, paths, events, now } = store();
    const a = s.add({ source: { kind: "palo", name: "Palo" }, title: "  报销要不要开一个 Pal  专门管 ", options: ["开吧", "不用", ""] });
    expect(a).toMatchObject({ title: "报销要不要开一个 Pal 专门管", options: ["开吧", "不用"], status: "open", blocking: false });
    expect(s.add({ source: { kind: "palo", name: "Palo" }, title: "报销要不要开一个 Pal 专门管" }).id).toBe(a.id);
    // the same words from a Pal are its own item
    const b = s.add({ source: { kind: "pal", id: "pal_1", name: "网站" }, title: "报销要不要开一个 Pal 专门管", pal: "pal_1" });
    expect(b.id).not.toBe(a.id);
    expect(s.openFor("pal", "pal_1").map((i) => i.id)).toEqual([b.id]);
    expect(s.resolve(a.id, "开报销帮手", "app")).toMatchObject({ status: "done", conclusion: "开报销帮手" });
    expect(s.update(b.id, "ignore", "app").status).toBe("ignored");
    expect(s.update(b.id, "reopen", "app").status).toBe("open");
    expect(() => s.update(b.id, "explode", "app")).toThrow();
    expect(events.length).toBe(5);
    now.t += 1000;
    const again = new PendingStore(`${paths.state}/pending.json`, new Bus(), new Audit(paths.audit), () => "Palo", () => now.t);
    expect(again.list()).toHaveLength(2);
    expect(again.get(a.id)!.status).toBe("done");
    expect(again.get(b.id)!.status).toBe("open");
    cleanup(paths);
  });

  test("a long background (a whole draft) is kept whole, up to the cap", () => {
    const { s } = store();
    const draft = "第一段。\n".repeat(2_000); // 10k characters
    const a = s.add({ source: { kind: "palo", name: "Palo" }, title: "这封信能发吗", context: draft });
    expect(a.context).toBe(draft.trim());
    const b = s.add({ source: { kind: "palo", name: "Palo" }, title: "这份更长的呢", context: "字".repeat(CONTEXT_MAX + 500) });
    expect(b.context!.length).toBeLessThanOrEqual(CONTEXT_MAX);
    expect(b.context!.length).toBeGreaterThan(CONTEXT_MAX - 10);
  });

  test("a brief mentions an item left open three days, once; days later it's put away (still listed)", () => {
    const { s, paths, now } = store();
    const old = s.add({ source: { kind: "palo", name: "Palo" }, title: "回国机票：现在买还是再等等" });
    expect(s.takeStale()).toHaveLength(0);
    now.t += STALE_MS + 1000;
    s.add({ source: { kind: "palo", name: "Palo" }, title: "新的一件" });
    expect(s.takeStale().map((i) => i.id)).toEqual([old.id]);
    expect(s.takeStale()).toHaveLength(0); // once
    now.t += SNOOZE_AFTER_REMINDER_MS + 1000;
    const listed = s.list().find((i) => i.id === old.id)!;
    expect(listed.status).toBe("snoozed");
    cleanup(paths);
  });

  test("a week open with no brief to mention it: put away; one a session is stopped on, or a card's, stays", () => {
    const { s, paths, now, events } = store();
    const old = s.add({ source: { kind: "palo", name: "Palo" }, title: "周末去哪" });
    const card = s.add({ source: { kind: "palo", name: "Palo" }, title: "发给妈妈吗", link: { kind: "allyDraft", id: "e_1" } });
    const stopped = s.add({ source: { kind: "pal", id: "pal_1", name: "网站" }, title: "方案选哪个", blocking: true, questionId: "q_9" });
    now.t += PUT_AWAY_MS - 1000;
    s.sweep();
    expect(s.open()).toHaveLength(3);
    now.t += 2000;
    events.length = 0;
    s.sweep(); // on the host's own clock, no app asking
    expect(events.map((e) => [e.id, e.status])).toEqual([[old.id, "snoozed"]]);
    expect(s.open().map((i) => i.id)).toEqual([card.id, stopped.id]);
    // put back by the owner: it stays a while
    s.update(old.id, "reopen", "app");
    s.sweep();
    expect(s.get(old.id)!.status).toBe("open");
    cleanup(paths);
  });

  test("mentioned by a brief late in the week: it still gets its days after that", () => {
    const { s, paths, now } = store();
    const old = s.add({ source: { kind: "palo", name: "Palo" }, title: "周末去哪" });
    now.t += PUT_AWAY_MS - 3600_000;
    expect(s.takeStale()).toHaveLength(1);
    now.t += 2 * 24 * 3600_000;
    s.sweep();
    expect(s.get(old.id)!.status).toBe("open");
    cleanup(paths);
  });

  test("past its time: put away; the time stays the store's own; put back, it has none", () => {
    const { s, paths, now } = store();
    const a = s.add({ source: { kind: "palo", name: "Palo" }, title: "今天四点的会去不去", expiresAt: now.t + 3600_000 });
    expect(a).not.toHaveProperty("expiresAt");
    // said again with another time: the item has the new one
    s.add({ source: { kind: "palo", name: "Palo" }, title: "今天四点的会去不去", expiresAt: now.t + 7200_000 });
    now.t += 3600_000;
    s.sweep();
    expect(s.get(a.id)!.status).toBe("open");
    now.t += 3600_000;
    s.sweep();
    expect(s.get(a.id)!.status).toBe("snoozed");
    s.update(a.id, "reopen", "app");
    s.sweep();
    expect(s.get(a.id)!.status).toBe("open");
    cleanup(paths);
  });

  test("an agent gone: what it asked closes for good; others' stay", () => {
    const { s, paths } = store();
    const mine = s.add({ source: { kind: "pal", id: "pal_1", name: "网站" }, title: "首页用哪张图", pal: "pal_1" });
    const away = s.add({ source: { kind: "pal", id: "pal_1", name: "网站" }, title: "要不要发版", pal: "pal_1" });
    const other = s.add({ source: { kind: "pal", id: "pal_2", name: "报销" }, title: "这张票报不报", pal: "pal_2" });
    s.update(away.id, "snooze", "app");
    s.palGone("pal_1");
    for (const id of [mine.id, away.id]) expect(s.get(id)).toMatchObject({ status: "done", conclusion: "提这件事的 agent 已经不在了" });
    expect(() => s.update(mine.id, "reopen", "app")).toThrow();
    expect(s.get(other.id)!.status).toBe("open");
    s.reconcilePals((id) => id !== "pal_2");
    expect(s.get(other.id)!.status).toBe("done");
    cleanup(paths);
  });

  test("a session's question and permission prompt are blocking items, closed when answered", () => {
    const { s, bus, paths } = store();
    const q = { id: "q_1", items: [{ question: "方案选哪个？", header: "方案", options: [{ label: "A" }, { label: "B" }], multiSelect: false }], status: "pending", createdAt: 1, source: { kind: "pal", id: "pal_1", name: "网站" } };
    bus.emit("question.updated", q);
    const item = s.open()[0]!;
    expect(item).toMatchObject({ title: "方案选哪个？", options: ["A", "B"], blocking: true, questionId: "q_1", pal: "pal_1", source: { kind: "pal", name: "网站" } });
    bus.emit("question.updated", { ...q, status: "answered", answers: { "方案选哪个？": "B" } });
    expect(s.get(item.id)).toMatchObject({ status: "done", conclusion: "B" });
    const a = { id: "a_1", tool: "Bash", title: "运行 npm test", detail: "npm test", careful: false, status: "pending", createdAt: 1 };
    bus.emit("approval.updated", a);
    const ap = s.open()[0]!;
    expect(ap).toMatchObject({ title: "运行 npm test", blocking: true, approvalId: "a_1", source: { kind: "palo", name: "Palo" } });
    expect(ap.options!.length).toBe(2);
    bus.emit("approval.updated", { ...a, status: "denied" });
    expect(s.get(ap.id)!.status).toBe("done");
    // a question that's gone can't be put back
    expect(() => s.update(item.id, "reopen", "app")).toThrow();
    cleanup(paths);
  });
});

describe("Hub: 等你的事", () => {
  test("add_pending / resolve_pending: the assistant's and a brief's items; the brief's card is their 看原文", async () => {
    const script: FakeScript = async (t, ctx) => {
      if (t.startsWith("[定时]") || t.includes("晨报")) {
        await ctx.opts.tools.add_pending({ title: "周四和王老师的会改不改时间", context: "他提议改到周五下午 3 点。", options: ["改到周五", "维持周四"] });
        ctx.emit({ type: "assistant_text", text: "- 周四的会要你定", parentToolUseId: null });
        return;
      }
      ctx.emit({ type: "assistant_text", text: "好", parentToolUseId: null });
    };
    const { hub, paths } = makeHub({ script });
    const tools = hub.toolHandlers();
    hub.userMessage("在吗", "app");
    await hub.idle();
    const r = await tools.add_pending({ title: "报销要不要开一个 Pal 专门管", options: ["开吧", "不用"] });
    const id = /id: (p_\w+)/.exec(r)![1]!;
    expect(await tools.add_pending({ title: "报销要不要开一个 Pal 专门管" })).toContain("没有重复放");
    const item = hub.pending.get(id)!;
    expect(item.source).toEqual({ kind: "palo", name: "Palo" });
    expect(item.messageId).toBe(hub.chat.since(0).filter((m) => m.role === "assistant").at(-1)!.id);
    // a brief's run
    (hub as any).onSchedule(hub.watches.add({ title: "晨报", instruction: "写晨报", at: ["07:30"] }, "user"));
    await hub.idle();
    const brief = hub.pending.open().find((i) => i.source.kind === "brief")!;
    expect(brief.source.name).toBe("晨报");
    const card = hub.chat.since(0).find((m) => m.card)!;
    expect(brief.messageId).toBe(card.id);
    const res = await tools.resolve_pending({ id, conclusion: "开报销帮手" });
    expect(res).toContain("开报销帮手");
    expect(res).toContain("周四和王老师的会改不改时间"); // what's left
    expect(await tools.resolve_pending({ id: "p_nope", conclusion: "x" })).toContain("没有这件事");
    cleanup(paths);
  });

  test("the owner's words bring what the assistant still has on the list: when it changed or an hour on, never with a command", async () => {
    const { hub, paths, driver } = makeHub({ script: async (_t, ctx) => ctx.emit({ type: "assistant_text", text: "好", parentToolUseId: null }) });
    const say = async (text: string) => {
      hub.userMessage(text, "app");
      await hub.idle();
      return driver.last!.sent.at(-1)!;
    };
    expect(await say("在吗")).toBe("在吗");
    const a = hub.pending.add({ source: { kind: "palo", name: "Palo" }, title: "周末去哪" });
    hub.pending.add({ source: { kind: "pal", id: "pal_x", name: "网站" }, title: "首页用哪张图", pal: "pal_x" });
    const first = await say("去海边吧");
    expect(first).toStartWith("去海边吧\n\n");
    expect(first).toContain(a.id);
    expect(first).toContain("resolve_pending");
    expect(first).not.toContain("首页用哪张图"); // the agent's own
    expect(hub.chat.since(0).filter((m) => m.role === "user").at(-1)!.text).toBe("去海边吧"); // nothing of it shows
    expect(await say("还有呢")).toBe("还有呢"); // said just now
    const b = hub.pending.add({ source: { kind: "brief", id: "g", name: "晨报" }, title: "会改不改时间" });
    expect(await say("嗯")).toContain(b.id); // changed
    (hub as any).pendingNoted.at -= 3600_001;
    expect(await say("/compact")).toBe("/compact");
    expect(await say("好")).toContain(a.id); // an hour on
    hub.pending.resolve(a.id, "海边", "assistant");
    hub.pending.resolve(b.id, "不改", "assistant");
    expect(await say("行")).toBe("行");
    cleanup(paths);
  });

  test("add_pending with a time it runs out: read on the owner's clock; one it can't read, or past, isn't added", async () => {
    const { hub, paths } = makeHub();
    const tools = hub.toolHandlers();
    expect(await tools.add_pending({ title: "去不去", expires: "明天下午" })).toContain("expires 看不懂");
    expect(await tools.add_pending({ title: "去不去", expires: "2020-01-01" })).toContain("已经过了");
    expect(hub.pending.open()).toHaveLength(0);
    expect(await tools.add_pending({ title: "去不去", expires: "2099-01-01 18:00" })).toContain("已放进");
    expect((hub.pending as any).items[0].expiresAt).toBe(Date.UTC(2099, 0, 1, 18, 0));
    cleanup(paths);
  });

  test("聊这件: a card at the bottom and a turn the owner doesn't see; answering it goes to the assistant", async () => {
    const seen: string[] = [];
    const script: FakeScript = async (t, ctx) => {
      seen.push(t);
      ctx.emit({ type: "assistant_text", text: "我倾向保留。", parentToolUseId: null });
    };
    const { hub, paths, driver } = makeHub({ script });
    const ctx = { clientId: "c", deviceId: "d", channel: "app" as const, local: false };
    const item = hub.pending.add({ source: { kind: "palo", name: "Palo" }, title: "供应商合同第 7 条要不要保留", context: "违约金比行业高一倍。", options: ["保留", "删掉"] });
    const r: any = await handleRpc(hub, { method: "pending.surface", params: { id: item.id } }, ctx);
    await hub.idle();
    const card = hub.chat.get(r.id)!;
    expect(card).toMatchObject({ kind: "pending", pendingId: item.id, role: "assistant" });
    expect(seen.at(-1)).toContain(item.id);
    expect(seen.at(-1)).toContain("违约金比行业高一倍");
    // nothing of the owner's shows for it
    expect(hub.chat.since(0).filter((m) => m.role === "user")).toHaveLength(0);
    const ans: any = await handleRpc(hub, { method: "pending.answer", params: { id: item.id, answer: "保留" } }, ctx);
    expect(ans.item).toMatchObject({ status: "done", conclusion: "保留" });
    await hub.idle();
    const mine = hub.chat.since(0).filter((m) => m.role === "user").at(-1)!;
    expect(mine).toMatchObject({ text: "保留", pendingId: item.id, replyTo: { messageId: card.id, excerpt: item.title } });
    expect(driver.last!.sent.at(-1)).toContain("清单里没有别的了"); // what's left
    // list / update over RPC
    const listed: any = await handleRpc(hub, { method: "pending.list" }, ctx);
    expect(listed.items.find((i: any) => i.id === item.id).status).toBe("done");
    const back: any = await handleRpc(hub, { method: "pending.update", params: { id: item.id, action: "reopen" } }, ctx);
    expect(back.item.status).toBe("open");
    cleanup(paths);
  });

  test("a Pal's add_pending is its own; the owner's answer goes to that Pal; its blocking question is answered through the item", async () => {
    const { hub, paths } = makeHub();
    const item = hub.pending.add({ source: { kind: "pal", id: "pal_x", name: "网站" }, title: "首页用哪张图", options: ["A", "B"], pal: "pal_x" });
    const sent: [string, string][] = [];
    (hub.pals as any).send = async (id: string, text: string) => (sent.push([id, text]), { id: "m", seq: 1 });
    await hub.answerPending(item.id, "B", "app");
    expect(sent).toEqual([["pal_x", "关于「首页用哪张图」：B"]]);
    expect(hub.pending.get(item.id)!.status).toBe("done");
    // a question of a session's: answered as the question
    const asked = hub.questions.ask(
      { toolName: "AskUserQuestion", input: { questions: [{ question: "合并吗？", options: [{ label: "合并" }, { label: "先别" }] }] }, signal: new AbortController().signal } as any,
      { source: { kind: "session", id: "s1", name: "修登录" }, notify: false },
    )!;
    await tick(0);
    const blocking = hub.pending.open().find((i) => i.questionId === asked.question.id)!;
    expect(blocking.blocking).toBe(true);
    await hub.answerPending(blocking.id, "合并", "app");
    const d = await asked.result;
    expect(d.behavior === "allow" && (d.updatedInput as any).answers).toEqual({ "合并吗？": "合并" });
    expect(hub.pending.get(blocking.id)).toMatchObject({ status: "done", conclusion: "合并" });
    cleanup(paths);
  });
});
