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

  it("supports Phase 2B media upload/chunk, commands, suggestions, history/search/around, rewind", async () => {
    // 1x1 transparent PNG base64
    const pngB64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const imgAtt = await client.call<{ id: string; kind: string; mediaType: string }>(
      "media.upload",
      { mediaType: "image/png", data: pngB64 },
    );
    expect(imgAtt.kind).toBe("image");
    const imgData = await client.call<{ mediaType: string; data: string }>("media.get", {
      id: imgAtt.id,
    });
    expect(imgData.data).toBe(pngB64);

    // Chunked file upload
    const textA = btoa("hello ");
    const textB = btoa("world!");
    const up1 = await client.call<{ uploadId: string }>("media.uploadChunk", {
      name: "note.txt",
      mediaType: "text/plain",
      offset: 0,
      data: textA,
      done: false,
    });
    const fileAtt = await client.call<{ id: string; kind: string; size: number }>(
      "media.uploadChunk",
      {
        uploadId: up1.uploadId,
        name: "note.txt",
        mediaType: "text/plain",
        offset: 6,
        data: textB,
        done: true,
      },
    );
    expect(fileAtt.kind).toBe("file");
    expect(fileAtt.size).toBe(12);
    const readRes = await client.call<{ data: string; eof: boolean }>("media.read", {
      id: fileAtt.id,
      offset: 0,
      length: 64,
    });
    expect(atob(readRes.data)).toBe("hello world!");
    expect(readRes.eof).toBe(true);

    // Commands & suggestions
    const cmds = await client.call<{ commands: Array<{ name: string }> }>("commands.list");
    expect(cmds.commands.some((c) => c.name === "review")).toBe(true);
    const sugsBefore = await client.call<{ suggestions: Array<{ id: string }> }>(
      "suggestions.list",
    );
    expect(sugsBefore.suggestions.length).toBeGreaterThanOrEqual(2);
    await client.call("suggestions.dismiss", { id: sugsBefore.suggestions[0].id });
    const sugsAfter = await client.call<{ suggestions: Array<{ id: string }> }>(
      "suggestions.list",
    );
    expect(sugsAfter.suggestions.length).toBe(sugsBefore.suggestions.length - 1);

    // Sync returns 7 recent messages, history paginates earlier ones
    const sync = await client.call<SyncResult>("sync");
    expect(sync.messages.length).toBe(7);
    const older = await client.call<{ messages: ChatMessage[] }>("chat.history", {
      beforeSeq: sync.messages[0].seq,
      limit: 20,
    });
    expect(older.messages.length).toBe(4);

    // Search & around
    const searchRes = await client.call<{ messages: ChatMessage[] }>("chat.search", {
      query: "配色",
    });
    expect(searchRes.messages.length).toBeGreaterThanOrEqual(1);
    const aroundRes = await client.call<{ messages: ChatMessage[] }>("chat.around", {
      seq: searchRes.messages[0].seq,
      before: 1,
      after: 1,
    });
    expect(aroundRes.messages.length).toBeGreaterThanOrEqual(2);

    // Send with attachment + replyTo, then rewind
    const sent = await client.call<{ id: string; seq: number }>("chat.send", {
      text: "请看这个附件",
      attachments: [imgAtt.id, fileAtt.id],
      replyTo: { messageId: sync.messages[0].id, excerpt: "早上好" },
    });
    await new Promise((r) => setTimeout(r, 30));
    const rw = await client.call<{ text: string }>("chat.rewind", { messageId: sent.id });
    expect(rw.text).toBe("请看这个附件");

    // Pal rewind check + rewind
    const palHist = await client.call<{ messages: ChatMessage[] }>("pals.history", {
      id: "pal-site",
    });
    const userMsg = palHist.messages.find((m) => m.role === "user" && !m.from);
    expect(userMsg).toBeTruthy();
    const check = await client.call<{ canRestoreFiles: boolean }>("pals.rewind", {
      id: "pal-site",
      messageId: userMsg!.id,
      check: true,
    });
    expect(check.canRestoreFiles).toBe(true);
    const prw = await client.call<{ text: string; filesRestored: boolean }>(
      "pals.rewind",
      { id: "pal-site", messageId: userMsg!.id, restoreFiles: true },
    );
    expect(prw.text).toBe(userMsg!.text);
    expect(prw.filesRestored).toBe(true);
  });

  it("supports stopping streams, queueing while busy, unqueue, and handleNow on paced host", async () => {
    const pacedHost = new DemoHost({ speed: 0.4, autoConnect: true });
    const pacedClient = new RPCClient(pacedHost.transport);
    await pacedClient.start();
    try {
      const first = await pacedClient.call<{ id: string }>("chat.send", {
        text: "第一条长一点的消息",
      });
      expect(first.id).toBeTruthy();

      const q1 = await pacedClient.call<{ id: string; queued?: boolean }>("chat.send", {
        text: "第二条排队消息",
      });
      expect(q1.queued).toBe(true);

      const q2 = await pacedClient.call<{ id: string; queued?: boolean }>("chat.send", {
        text: "第三条排队消息",
      });
      expect(q2.queued).toBe(true);

      const unq = await pacedClient.call<{ text: string }>("chat.unqueue", { id: q2.id });
      expect(unq.text).toBe("第三条排队消息");

      await pacedClient.call("chat.handleNow");
      const syncNow = await pacedClient.call<SyncResult>("sync");
      expect(syncNow.status.queued).toBeUndefined();

      await pacedClient.call("stop");
    } finally {
      await pacedClient.stop();
      pacedHost.dispose();
    }
  });

  it("supports Phase 2C model, watch, memory conflict checks, and pals rename/terminal/reveal", async () => {
    const mInfo = await client.call<{
      model: string;
      models: Array<{ value: string }>;
    }>("model.get");
    expect(mInfo.models.length).toBeGreaterThanOrEqual(3);
    const setRes = await client.call<{ status: { model: string; effort?: string } }>(
      "model.set",
      { model: "claude-sonnet-4-6", effort: "medium" },
    );
    expect(setRes.status.model).toBe("claude-sonnet-4-6");
    expect(setRes.status.effort).toBe("medium");

    const wAdded = await client.call<{ watch: { id: string; title: string; enabled: boolean } }>(
      "watch.add",
      { title: "日报提醒", kind: "schedule", instruction: "每天 18:00 汇总", at: ["18:00"] },
    );
    expect(wAdded.watch.enabled).toBe(true);
    const wUpd = await client.call<{ watch: { enabled: boolean } }>("watch.update", {
      id: wAdded.watch.id,
      patch: { enabled: false },
    });
    expect(wUpd.watch.enabled).toBe(false);
    const wRem = await client.call<{ ok: boolean }>("watch.remove", { id: wAdded.watch.id });
    expect(wRem.ok).toBe(true);

    // Assistant memory list/read/write + conflict check
    const memList = await client.call<{ files: Array<{ path: string }>; coreSize: number }>(
      "memory.list",
    );
    expect(memList.files.some((f) => f.path === "SOUL.md")).toBe(true);
    expect(memList.coreSize).toBeGreaterThan(0);

    const soul = await client.call<{ content: string; updatedAt: number }>("memory.read", {
      path: "SOUL.md",
    });
    const wrote = await client.call<{ ok: boolean; updatedAt: number }>("memory.write", {
      path: "SOUL.md",
      content: `${soul.content}\n- 测试追加`,
      baseUpdatedAt: soul.updatedAt,
    });
    expect(wrote.ok).toBe(true);
    expect(wrote.updatedAt).toBeGreaterThan(soul.updatedAt);

    // Writing with stale baseUpdatedAt must throw conflict error
    await expect(
      client.call("memory.write", {
        path: "SOUL.md",
        content: "stale overwrite",
        baseUpdatedAt: soul.updatedAt,
      }),
    ).rejects.toThrow(/改过/);

    // Agent missing CLAUDE.md appears with missing: true and can be created
    const notesMem = await client.call<{
      files: Array<{ path: string; missing?: boolean }>;
    }>("memory.list", { agent: "pal-notes" });
    expect(notesMem.files[0].path).toBe("CLAUDE.md");
    expect(notesMem.files[0].missing).toBe(true);
    await client.call("memory.write", {
      agent: "pal-notes",
      path: "CLAUDE.md",
      content: "# 笔记助手规则",
      baseUpdatedAt: 0,
    });

    // Pal rename, terminalCommand, openTerminal, reveal
    const renamed = await client.call<{ pal: { name: string } }>("pals.rename", {
      id: "pal-site",
      name: "官网帮手",
    });
    expect(renamed.pal.name).toBe("官网帮手");

    const cmd = await client.call<{ command: string }>("pals.terminalCommand", {
      id: "pal-site",
    });
    expect(cmd.command).toContain("claude --resume");

    const openTerm = await client.call<{ ok: boolean }>("pals.openTerminal", {
      id: "pal-site",
    });
    expect(openTerm.ok).toBe(true);

    const rev = await client.call<{ ok: boolean; path: string }>("pals.reveal", {
      id: "pal-site",
      kind: "finder",
    });
    expect(rev.ok).toBe(true);
    expect(rev.path).toContain("/site");
  });

  it("supports Phase 3A workbench.order.set, pals.folders, files.folders.*, and auto-named pals.create", async () => {
    // Reorder standalone sessions
    const orderedSessions = await client.call<{
      sessionOrder: string[];
      workspaceOrder: string[];
    }>("workbench.order.set", {
      kind: "sessions",
      ids: ["pal-photos", "pal-notes"],
    });
    expect(orderedSessions.sessionOrder).toEqual(["pal-photos", "pal-notes"]);

    // Create a second workspace and reorder workspaces
    const ws2 = await client.call<{ workspace: Workspace }>("workspaces.create", {
      name: "笔记专题",
    });
    const orderedWs = await client.call<{
      sessionOrder: string[];
      workspaceOrder: string[];
    }>("workbench.order.set", {
      kind: "workspaces",
      ids: [ws2.workspace.id, "ws-site"],
    });
    expect(orderedWs.workspaceOrder[0]).toBe(ws2.workspace.id);

    // Recent folders
    const recent = await client.call<{
      folders: Array<{ path: string; name: string; lastUsedAt: number }>;
    }>("pals.folders", { limit: 10 });
    expect(recent.folders.length).toBeGreaterThanOrEqual(3);
    expect(recent.folders.some((f) => f.path === "/Users/demo/code/site")).toBe(true);

    // Favorite folders CRUD & browse
    const favBefore = await client.call<{
      folders: Array<{ id: string; path: string; name: string }>;
    }>("files.folders.list");
    expect(favBefore.folders.length).toBeGreaterThanOrEqual(2);

    const browsed = await client.call<{
      path: string;
      parent: string | null;
      entries: FileEntry[];
    }>("files.folders.browse", { path: "/Users/demo/code" });
    expect(browsed.path).toBe("/Users/demo/code");
    expect(browsed.entries.some((e) => e.name === "site" && e.kind === "dir")).toBe(true);

    const hiddenBrowsed = await client.call<{ entries: FileEntry[] }>(
      "files.folders.browse",
      { path: "/Users/demo", showHidden: true },
    );
    expect(hiddenBrowsed.entries.some((e) => e.name.startsWith("."))).toBe(true);

    const added = await client.call<{
      folder: { id: string; path: string; name: string };
    }>("files.folders.add", { path: "/Users/demo/code/recipes" });
    expect(added.folder.name).toBe("recipes");

    const removed = await client.call<{ ok: boolean }>("files.folders.remove", {
      id: added.folder.id,
    });
    expect(removed.ok).toBe(true);

    // Auto-named pal from first sentence when name is blank and text is given
    const autoPal = await client.call<{ pal: Pal }>("pals.create", {
      name: "",
      cwd: "/Users/demo/code/site",
      text: "优化首页首屏加载速度。顺便检查一下图片压缩。",
    });
    expect(autoPal.pal.name).toContain("优化首页首屏加载速度");

    // Blank name without first text starts as "新 agent" and auto-renames on first send
    const blankPal = await client.call<{ pal: Pal }>("pals.create", {
      name: "",
      cwd: "/Users/demo/code/site",
    });
    expect(blankPal.pal.name).toBe("新 agent");
    await client.call("pals.send", {
      id: blankPal.pal.id,
      text: "排查登录接口超时。重点看重试逻辑。",
    });
    const listAfterSend = await client.call<{ pals: Pal[] }>("pals.list");
    expect(listAfterSend.pals.find((p) => p.id === blankPal.pal.id)?.name).toBe(
      "排查登录接口超时",
    );

    // Unnamed workspace preserves empty name (UI renders member names)
    const unnamedWs = await client.call<{ workspace: Workspace }>("workspaces.create", {
      name: "",
      memberIds: [blankPal.pal.id],
    });
    expect(unnamedWs.workspace.name).toBe("");

    // Default browse starts at /Users/demo with parent /Users and can walk up to /
    const homeBrowse = await client.call<{
      path: string;
      parent: string | null;
      entries: FileEntry[];
    }>("files.folders.browse", {});
    expect(homeBrowse.path).toBe("/Users/demo");
    expect(homeBrowse.parent).toBe("/Users");
    const usersBrowse = await client.call<{
      path: string;
      parent: string | null;
      entries: FileEntry[];
    }>("files.folders.browse", { path: homeBrowse.parent });
    expect(usersBrowse.path).toBe("/Users");
    expect(usersBrowse.parent).toBe("/");
    const rootBrowse = await client.call<{
      path: string;
      parent: string | null;
      entries: FileEntry[];
    }>("files.folders.browse", { path: usersBrowse.parent });
    expect(rootBrowse.path).toBe("/");
    expect(rootBrowse.parent).toBeNull();
  });

  it("supports Phase 3B per-context tabs, files.write/watch, artifact.keep/remove, and backlog update/assign/restore", async () => {
    // Per-context tabs isolation + multi-key get
    await client.call("workbench.tabs.set", {
      key: "pal:pal-site",
      open: true,
      active: 4,
      tabs: [
        { kind: "pending" },
        { kind: "library" },
        { kind: "backlog" },
        { kind: "files" },
        { kind: "preview", path: "src/pages/ListPage.tsx", scope: { kind: "pal", id: "pal-site" } },
      ],
    });
    const allTabs = await client.call<{ states: Record<string, TabsState> }>("workbench.tabs.get");
    expect(allTabs.states["pal:pal-site"]?.tabs.length).toBe(5);
    expect(allTabs.states["pal:pal-site"]?.active).toBe(4);

    // files.read -> files.watch -> files.write -> conflict check
    const readRes = await client.call<FileReadResult>("files.read", {
      scope: { kind: "pal", id: "pal-site" },
      path: "src/pages/ListPage.tsx",
    });
    const watchRes = await client.call<{ size: number; mtime: number; lease: number }>(
      "files.watch",
      { scope: { kind: "pal", id: "pal-site" }, path: "src/pages/ListPage.tsx" },
    );
    expect(watchRes.lease).toBeGreaterThan(0);

    const changedEvents: Array<{ path: string; size: number }> = [];
    client.onEvent("files.changed", (ev) => changedEvents.push(ev as { path: string; size: number }));

    const wrote = await client.call<{ version: string; size: number; mtime: number }>(
      "files.write",
      {
        scope: { kind: "pal", id: "pal-site" },
        path: "src/pages/ListPage.tsx",
        content: `${readRes.content}\n// edited\n`,
        baseVersion: readRes.version,
      },
    );
    expect(wrote.version).not.toBe(readRes.version);

    // Stale version conflict
    await expect(
      client.call("files.write", {
        scope: { kind: "pal", id: "pal-site" },
        path: "src/pages/ListPage.tsx",
        content: "stale write",
        baseVersion: readRes.version,
      }),
    ).rejects.toThrow(/修改/);

    // External change triggers files.changed event
    host.simulateExternalFileChange(
      { kind: "pal", id: "pal-site" },
      "src/pages/ListPage.tsx",
      `${readRes.content}\n// external\n`,
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(changedEvents.some((e) => e.path === "src/pages/ListPage.tsx")).toBe(true);

    const unwatch = await client.call<{ ok: boolean }>("files.unwatch", {
      scope: { kind: "pal", id: "pal-site" },
      path: "src/pages/ListPage.tsx",
    });
    expect(unwatch.ok).toBe(true);

    // artifact.keep & artifact.remove
    const kept = await client.call<{ artifact: Artifact }>("artifact.keep", {
      path: "/Users/demo/code/site/docs/preview.html",
      title: "官网预览页",
      source: "pal-site",
    });
    expect(kept.artifact.title).toBe("官网预览页");
    const removedArt = await client.call<{ ok: boolean }>("artifact.remove", {
      id: kept.artifact.id,
    });
    expect(removedArt.ok).toBe(true);
    const artsAfter = await client.call<{ artifacts: Artifact[] }>("artifact.list");
    expect(artsAfter.artifacts.some((a) => a.id === kept.artifact.id)).toBe(false);

    // backlog.update, backlog.assign, backlog.remove, backlog.restore
    const added = await client.call<{ item: { id: string; text: string; state: string }; backlog: Backlog }>(
      "backlog.add",
      { folder: "/Users/demo/code/site", text: "补充空态插画" },
    );
    const updated = await client.call<{ item: { text: string; note?: string }; backlog: Backlog }>(
      "backlog.update",
      {
        folder: "/Users/demo/code/site",
        id: added.item.id,
        text: "补充列表空态插画",
        note: "适配浅暗色",
      },
    );
    expect(updated.item.text).toBe("补充列表空态插画");
    expect(updated.item.note).toBe("适配浅暗色");

    const assigned = await client.call<{ backlog: Backlog }>("backlog.assign", {
      folder: "/Users/demo/code/site",
      id: added.item.id,
      agent: "pal-blog",
    });
    expect(assigned.backlog.items.find((i) => i.id === added.item.id)?.palName).toBe("博客改版");

    await client.call("backlog.remove", {
      folder: "/Users/demo/code/site",
      id: added.item.id,
    });
    const restored = await client.call<{ backlog: Backlog }>("backlog.restore", {
      folder: "/Users/demo/code/site",
      item: { ...added.item, text: "补充列表空态插画", note: "适配浅暗色" },
      to: 0,
    });
    expect(restored.backlog.items.some((i) => i.id === added.item.id)).toBe(true);
  });
});
