import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DemoHost } from "./demoHost";
import { RPCClient } from "@/protocol/rpcClient";
import type {
  Artifact,
  ArtifactReadResult,
  Backlog,
  ChatDeltaEvent,
  ChatMessage,
  EarlierItem,
  FileEntry,
  FileReadResult,
  FileSearchHit,
  HelloResult,
  Pal,
  PalDetail,
  PairedDevice,
  PendingItem,
  Settings,
  SyncResult,
  TabsState,
  UsageStatus,
  Workspace,
} from "@/protocol/types";
import { LayoutTree } from "@/workbench/layoutTree";

describe("demo/demoHost end-to-end RPC & streaming", () => {
  let host: DemoHost;
  let client: RPCClient;

  beforeEach(async () => {
    host = new DemoHost({ speed: 0, autoConnect: true });
    client = new RPCClient(host.transport);
    await client.start();
  });

  afterEach(async () => {
    await client.stop();
    host.dispose();
  });

  it("handshakes hello/sync and omits Allies completely", async () => {
    const hello = await client.call<HelloResult>("hello", { client: "web" });
    expect(hello.hostName).toBe("我的 MacBook");
    expect(hello.language).toBe("zh");

    const sync = await client.call<SyncResult>("sync");
    expect(sync.messages.length).toBeGreaterThan(0);
    expect(sync.workspaces.length).toBeGreaterThan(0);
    expect(sync.pending.length).toBeGreaterThan(0);
    expect(sync.artifacts.length).toBeGreaterThan(0);

    await expect(client.call("ally.list")).rejects.toThrow(/unknown method/);
  });

  it("streams chat.delta chunks followed by final chat.message on chat.send", async () => {
    const deltas: ChatDeltaEvent[] = [];
    const messages: ChatMessage[] = [];

    client.onEvent("chat.delta", (d) => deltas.push(d as ChatDeltaEvent));
    client.onEvent("chat.message", (m) => messages.push(m as ChatMessage));

    const sent = await client.call<{ id: string; seq: number }>("chat.send", {
      text: "汇报一下今天的进度",
    });
    expect(sent.id).toBeTruthy();

    await new Promise((r) => setTimeout(r, 30));

    expect(messages.some((m) => m.role === "user" && m.text.includes("汇报"))).toBe(true);
    expect(deltas.some((d) => !d.done && d.delta.length > 0)).toBe(true);
    expect(deltas.some((d) => d.done)).toBe(true);
    expect(messages.some((m) => m.role === "assistant" && m.text.includes("网站帮手"))).toBe(
      true,
    );
  });

  it("supports full pals lifecycle including detail, model, mode, compact, stopTask, end, earlier, resume", async () => {
    const list = await client.call<{ pals: Pal[]; archived: number }>("pals.list");
    expect(list.pals.some((p) => p.id === "pal-site")).toBe(true);

    const created = await client.call<{ pal: Pal }>("pals.create", {
      name: "测试助手",
      cwd: "/Users/demo/code/site",
    });
    expect(created.pal.name).toBe("测试助手");

    const palDeltas: ChatDeltaEvent[] = [];
    client.onEvent("chat.delta", (d) => {
      const ev = d as ChatDeltaEvent;
      if (ev.pal === created.pal.id) palDeltas.push(ev);
    });
    await client.call("pals.send", { id: created.pal.id, text: "帮我看下测试" });
    await new Promise((r) => setTimeout(r, 30));
    expect(palDeltas.some((d) => d.done)).toBe(true);

    const hist = await client.call<{ messages: ChatMessage[] }>("pals.history", {
      id: created.pal.id,
    });
    expect(hist.messages.length).toBeGreaterThanOrEqual(2);

    await client.call("pals.setModel", {
      id: created.pal.id,
      model: "claude-opus-4-6",
      effort: "high",
    });
    await client.call("pals.setMode", { id: created.pal.id, mode: "acceptEdits" });
    await client.call("pals.compact", { id: created.pal.id });
    await client.call("pals.seen", { id: created.pal.id });

    const detail = await client.call<PalDetail>("pals.detail", { id: "pal-site" });
    expect(detail.tasks.length).toBeGreaterThan(0);
    const stopped = await client.call<{ ok: boolean }>("pals.stopTask", {
      id: "pal-site",
      taskId: detail.tasks[0].id,
    });
    expect(stopped.ok).toBe(true);

    await client.call("pals.end", { id: created.pal.id });
    const earlier = await client.call<{ items: EarlierItem[] }>("pals.earlier", {
      query: "测试助手",
    });
    expect(earlier.items.length).toBe(1);

    const resumed = await client.call<{ pal: Pal }>("pals.resume", {
      key: earlier.items[0].key,
    });
    expect(resumed.pal.name).toBe("测试助手");
  });

  it("supports workspaces and workbench.tabs RPCs", async () => {
    const wsRes = await client.call<{ workspace: Workspace }>("workspaces.create", {
      name: "重构专项",
      memberIds: ["pal-notes"],
    });
    const nextLayout = LayoutTree.insert("pal-photos", LayoutTree.single("pal-notes"));
    await client.call("workspaces.update", {
      id: wsRes.workspace.id,
      layout: nextLayout,
    });
    await client.call("workspaces.move", {
      palId: "pal-photos",
      workspaceId: wsRes.workspace.id,
    });

    const list = await client.call<{ workspaces: Workspace[] }>("workspaces.list");
    expect(list.workspaces.some((w) => w.id === wsRes.workspace.id)).toBe(true);

    const tabs = await client.call<TabsState>("workbench.tabs.set", {
      key: "main",
      open: false,
      active: 1,
      tabs: [{ kind: "pending" }, { kind: "library" }],
    });
    expect(tabs.open).toBe(false);
    const fetched = await client.call<TabsState>("workbench.tabs.get", { key: "main" });
    expect(fetched.open).toBe(false);

    await client.call("workspaces.delete", { id: wsRes.workspace.id });
  });

  it("handles pending, approval, question, and helper.decide flows", async () => {
    const before = await client.call<{ items: PendingItem[] }>("pending.list");
    expect(before.items.some((i) => i.id === "p_pa1" && i.status === "open")).toBe(true);

    await client.call("pending.answer", { id: "p_pa1", answer: "允许" });
    await client.call("question.answer", {
      id: "q_layout",
      answers: { "官网文章页的目录默认收起还是展开？": "默认展开" },
    });
    await client.call("helper.decide", { proposalId: "hp1", action: "create" });

    const after = await client.call<{ items: PendingItem[] }>("pending.list");
    expect(after.items.find((i) => i.id === "p_pa1")?.status).toBe("done");
    expect(after.items.find((i) => i.id === "p_q_layout")?.status).toBe("done");
    expect(after.items.find((i) => i.id === "p_hp1")?.status).toBe("done");
  });

  it("handles backlog, artifacts, files, usage, devices, and settings RPCs", async () => {
    const added = await client.call<{ item: { id: string }; backlog: Backlog }>(
      "backlog.add",
      { folder: "/Users/demo/code/site", text: "补充无障碍标签" },
    );
    await client.call("backlog.move", {
      folder: "/Users/demo/code/site",
      id: added.item.id,
      to: 0,
    });
    await client.call("backlog.start", {
      folder: "/Users/demo/code/site",
      id: added.item.id,
    });
    await client.call("backlog.done", {
      folder: "/Users/demo/code/site",
      id: added.item.id,
      done: true,
    });
    await client.call("backlog.remove", {
      folder: "/Users/demo/code/site",
      id: added.item.id,
    });

    const arts = await client.call<{ artifacts: Artifact[] }>("artifact.list");
    const artRead = await client.call<ArtifactReadResult>("artifact.read", {
      id: arts.artifacts[0].id,
    });
    expect(artRead.content.length).toBeGreaterThan(0);
    await client.call("artifact.pin", { id: arts.artifacts[1].id, pinned: true });

    const dir = await client.call<{ entries: FileEntry[] }>("files.list", {
      scope: { kind: "pal", id: "pal-site" },
      path: "",
    });
    expect(dir.entries.some((e) => e.name === "README.md")).toBe(true);

    const file = await client.call<FileReadResult>("files.read", {
      scope: { kind: "pal", id: "pal-site" },
      path: "README.md",
    });
    expect(file.content).toContain("官网项目");

    const hits = await client.call<{ hits: FileSearchHit[] }>("files.search", {
      scope: { kind: "pal", id: "pal-site" },
      query: "ListPage",
    });
    expect(hits.hits.length).toBeGreaterThan(0);

    const usage = await client.call<{ usage: UsageStatus }>("usage.get");
    expect(usage.usage.limits.length).toBeGreaterThan(0);

    const devs = await client.call<{ devices: PairedDevice[] }>("device.list");
    expect(devs.devices.some((d) => d.current)).toBe(true);

    const updated = await client.call<{ settings: Settings }>("settings.update", {
      patch: { color: "teal", useCredit: true },
    });
    expect(updated.settings.color).toBe("teal");
    expect(updated.settings.useCredit).toBe(true);
  });

  it("supports Phase 2A task.get/stop, approval remember+note, question skipped, pending later, and pal_adopt", async () => {
    const tRes = await client.call<{
      task: { id: string; status: string };
      activity: Array<{ tool?: string; diff?: string }>;
    }>("task.get", { id: "task_1" });
    expect(tRes.task.id).toBe("task_1");
    expect(tRes.activity.some((s) => Boolean(s.diff))).toBe(true);

    const stopRes = await client.call<{ ok: boolean }>("task.stop", { id: "task_1" });
    expect(stopRes.ok).toBe(true);
    const tAfter = await client.call<{ task: { status: string } }>("task.get", {
      id: "task_1",
    });
    expect(tAfter.task.status).toBe("stopped");

    await client.call("approval.answer", {
      id: "pa1",
      allow: true,
      remember: true,
      note: "以后自动跑构建",
    });
    const pendingAfterApr = await client.call<{ items: PendingItem[] }>("pending.list");
    expect(
      pendingAfterApr.items.find((i) => i.id === "p_pa1")?.conclusion,
    ).toContain("同类放行");
    expect(
      pendingAfterApr.items.find((i) => i.id === "p_pa1")?.conclusion,
    ).toContain("以后自动跑构建");

    const qRes = await client.call<{
      question: { status: string; skipped?: string[]; answers?: Record<string, string> };
    }>("question.answer", {
      id: "q_layout",
      answers: { "文章页需要附带哪些辅助能力？": "预计阅读时间, 代码块一键复制" },
      skipped: ["官网文章页的目录默认收起还是展开？"],
    });
    expect(qRes.question.status).toBe("answered");
    expect(qRes.question.skipped).toEqual(["官网文章页的目录默认收起还是展开？"]);

    await client.call("pending.update", { id: "p_flight", action: "later" });
    const homeBacklog = await client.call<{ backlog: Backlog }>("backlog.list", {
      folder: "/Users/demo/.paloally/home",
    });
    expect(
      homeBacklog.backlog.items.some((b) => b.text.includes("回国机票")),
    ).toBe(true);

    const adoptRes = await client.call<{
      proposal: { status: string; palId?: string };
    }>("helper.decide", { proposalId: "ad1", action: "adopt" });
    expect(adoptRes.proposal.status).toBe("adopted");
    expect(adoptRes.proposal.palId).toBeTruthy();

    const fileRes = await client.call<FileReadResult>("files.read", {
      scope: { kind: "pal", id: "pal-site" },
      path: "tests/list-page.spec.ts",
    });
    expect(fileRes.content).toContain("ListPage date sort");
  });
});
