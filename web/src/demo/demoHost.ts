import { newIdentity } from "@/protocol/e2e";
import { buildPairingLink } from "@/protocol/pairing";
import { InMemoryTransport } from "@/protocol/transport";
import type {
  Approval,
  Artifact,
  Attachment,
  Backlog,
  BacklogItem,
  ChatDeltaEvent,
  ChatMessage,
  EarlierItem,
  FileEntry,
  FileScope,
  FileSearchHit,
  FolderBrowseResult,
  HarnessInfo,
  HelloResult,
  HelperProposal,
  LayoutNode,
  MemoryFile,
  ModelInfo,
  OwnerFolder,
  Pal,
  PalAdoptProposal,
  PalDetail,
  PalTask,
  PaneTab,
  PastPalTask,
  PairedDevice,
  PendingItem,
  Question,
  QueuedMessage,
  RecentFolder,
  ReplyTo,
  Settings,
  SlashCommand,
  Status,
  SuggestionItem,
  TabsState,
  Task,
  TaskActivity,
  UsageStatus,
  Watch,
  Workspace,
} from "@/protocol/types";
import { LayoutTree } from "@/workbench/layoutTree";

interface RpcRequestEnvelope {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
}

interface VirtualFile {
  content: string;
  mediaType: string;
  mtime: number;
}

interface DemoMedia {
  mediaType: string;
  name?: string;
  data: string;
  size: number;
}

interface QueuedPayload {
  queued: QueuedMessage;
  text: string;
  attachments?: Attachment[];
  replyTo?: ReplyTo;
  clientMsgId?: string;
}

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

function base64ToBytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function concatBase64(chunks: string[]): { data: string; size: number } {
  const parts = chunks.map(base64ToBytes);
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    merged.set(p, offset);
    offset += p.length;
  }
  return { data: bytesToBase64(merged), size: total };
}

const ASSISTANT_FOLDER = "/Users/demo/.paloally/home";
const SITE_FOLDER = "/Users/demo/code/site";
const NOTES_FOLDER = "/Users/demo/Documents/notes";
const BLOG_FOLDER = "/Users/demo/code/blog";
const PHOTOS_FOLDER = "/Users/demo/Pictures/整理";

const CLAUDE_MODES = ["default", "acceptEdits", "auto", "dontAsk"];

const CLAUDE_MODELS = [
  {
    id: "claude-opus-4-6",
    name: "Opus 4.6",
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  {
    id: "claude-sonnet-4-6",
    name: "Sonnet 4.6",
    efforts: ["low", "medium", "high"],
  },
  {
    id: "claude-haiku-4-5",
    name: "Haiku 4.5",
    efforts: ["low", "medium"],
  },
];

function basename(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

function nowMs(): number {
  return Date.now();
}

export class DemoHost {
  readonly transport: InMemoryTransport;
  readonly hostName = "我的 MacBook";
  speed: number;

  private seq = 0;
  private idCounter = 1;
  private messages: ChatMessage[] = [];
  private tasks: Task[] = [];
  private taskActivities = new Map<string, TaskActivity[]>();
  private approvals: Approval[] = [];
  private questions: Question[] = [];
  private pendingItems: PendingItem[] = [];
  private watches: Watch[] = [];
  private artifacts: Artifact[] = [];
  private artifactContents = new Map<string, { content: string; mediaType: string }>();
  private pals: Pal[] = [];
  private palLogs = new Map<string, ChatMessage[]>();
  private palTasks = new Map<string, { running: PalTask[]; past: PastPalTask[] }>();
  private workspaces: Workspace[] = [];
  private sessionOrder: string[] = [];
  private earlierItems: EarlierItem[] = [];
  private tabStates = new Map<string, TabsState>();
  private backlogs = new Map<string, Backlog>();
  private virtualFiles = new Map<string, Map<string, VirtualFile>>();
  private devices: PairedDevice[] = [];
  private usage: UsageStatus;
  private status: Status;
  private settings: Settings;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private media = new Map<string, DemoMedia>();
  private uploads = new Map<string, { name: string; mediaType: string; chunks: string[]; size: number }>();
  private suggestions: SuggestionItem[] = [];
  private commands: SlashCommand[] = [];
  private activeStreams = new Map<string, { cancel: () => void; stop: () => void }>();
  private queuedPayloads = new Map<string, QueuedPayload[]>();
  private assistantMemory = new Map<
    string,
    { scope: "core" | "auto"; content: string; updatedAt: number }
  >();
  private agentMemory = new Map<
    string,
    Map<string, { scope: "core" | "auto"; content: string; updatedAt: number }>
  >();
  private modelSetting: string | null = "claude-opus-4-6";
  private effortSetting: string | null = "high";
  private favoriteFolders: OwnerFolder[] = [];
  private browseDirs: string[] = [];
  private autoNamedPals = new Set<string>();
  private fileWatches = new Map<string, { scope: FileScope; path: string; root: string }>();
  private demoIdentity = newIdentity();
  private authLoginTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options?: { speed?: number; autoConnect?: boolean }) {
    this.speed = options?.speed ?? 1;
    this.transport = new InMemoryTransport(options?.autoConnect ?? true);

    const now = nowMs();
    const min = 60_000;
    const hour = 60 * min;
    const day = 24 * hour;

    this.settings = {
      timezone: "Asia/Shanghai",
      quietHours: { start: "23:00", end: "08:00" },
      probeIntervalMinutes: 10,
      approvalTimeoutMinutes: 30,
      wechatProactive: "hint",
      assistantName: "Palo",
      language: "zh",
      color: "magenta",
      foldDays: 3,
      maxAwake: 8,
      useCredit: false,
    };

    this.status = {
      online: true,
      busy: false,
      model: "claude-opus-4-6",
      effort: "high",
      sessionId: "demo-palo",
      wechat: "connected",
      version: "0.2.0-demo",
      metAt: now - 41 * day,
      contextTokens: 68_000,
      contextWindow: 200_000,
      contextPct: 34,
    };

    this.usage = {
      state: "limits",
      limits: [
        {
          kind: "session",
          group: "session",
          used: 42,
          resetsAt: now + 118 * min,
          windowMs: 5 * hour,
        },
        {
          kind: "weekly_all",
          group: "weekly",
          used: 57,
          resetsAt: now + 64 * hour,
          windowMs: 7 * day,
        },
        {
          kind: "weekly_scoped",
          group: "weekly",
          used: 44,
          resetsAt: now + 64 * hour,
          windowMs: 7 * day,
          scope: "Opus",
        },
      ],
      extraUsage: false,
      useCredit: false,
      account: {
        email: "lin@example.com",
        organization: "Lin Studio",
        plan: "max",
      },
      at: now - min,
    };

    this.seed(now);

    this.transport.onSend = async (raw) => {
      await this.handleRaw(raw);
    };
  }

  dispose(): void {
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  private nextId(prefix: string): string {
    return `${prefix}_${this.idCounter++}`;
  }

  private nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  private seed(now: number): void {
    const min = 60_000;
    const hour = 60 * min;
    const day = 24 * hour;

    this.watches = [
      {
        id: "w1",
        title: "晨报",
        kind: "schedule",
        instruction: "每天早上 8:30 汇总今天的日程、待办和需要决定的事。",
        at: ["08:30"],
        cron: "30 8 * * *",
        enabled: true,
        createdBy: "user",
        createdAt: now - 14 * day,
        lastTriggeredAt: now - 3 * hour,
        state: "tracking",
        progress: "今天晨报已发出，含 2 条机票价格提醒",
        progressAt: now - 3 * hour,
      },
      {
        id: "w2",
        title: "网站构建检查",
        kind: "check",
        instruction: "留意官网改版的构建与测试状态。",
        intervalMinutes: 15,
        enabled: true,
        createdBy: "agent",
        createdAt: now - 2 * day,
        state: "waiting",
        progress: "等待你确认运行测试命令",
        progressAt: now - 2 * min,
        ratio: 0.78,
      },
    ];

    this.assistantMemory.set("SOUL.md", {
      scope: "core",
      updatedAt: now - 5 * day,
      content: `# Palo 性格与沟通原则\n\n- 说话简洁直接，先给结论再补关键细节。\n- 需要主人拍板的事统一放进「等你」，不重复打扰。\n- 尽量用柔和、克制的表述，避免过度感叹号。\n`,
    });
    this.assistantMemory.set("USER.md", {
      scope: "core",
      updatedAt: now - 3 * day,
      content: `# 主人偏好\n\n- 时区：Asia/Shanghai（安静时段 23:00 – 08:00）。\n- 视觉审美：柔和极简、圆润连续、不要多余分隔线。\n- 周报结构：本周完成 / 下周计划 / 需要拍板。\n`,
    });
    this.assistantMemory.set("memory/site-progress.md", {
      scope: "auto",
      updatedAt: now - 40 * min,
      content: `# 官网改版跟进记录\n\n- 列表页排序已完成，等待主人放行构建与测试。\n- 博客评论区间距已放宽至 16px，等待确认文章目录默认展开状态。\n`,
    });

    this.agentMemory.set(
      "pal-site",
      new Map([
        [
          "CLAUDE.md",
          {
            scope: "core",
            updatedAt: now - 2 * day,
            content: `# 网站帮手约定\n\n- 所有间距使用 8 的倍数。\n- 修改逻辑后必须运行 \`pnpm typecheck\` 和相关单测。\n- 保持表格与列表简洁，不堆砌多余边框。\n`,
          },
        ],
        [
          "memory/sorting.md",
          {
            scope: "auto",
            updatedAt: now - 15 * min,
            content: `# 列表排序偏好\n\n默认按 \`updatedAt\` 倒序，并缓存用户上一次选择的排序方向。\n`,
          },
        ],
      ]),
    );
    this.agentMemory.set(
      "pal-blog",
      new Map([
        [
          "CLAUDE.md",
          {
            scope: "core",
            updatedAt: now - day,
            content: `# 博客改版约定\n\n- 正文宽度优先保证桌面端阅读舒适度。\n- 评论卡片之间保持 16px 呼吸间距。\n`,
          },
        ],
      ]),
    );
    this.agentMemory.set(
      "pal-notes",
      new Map([
        [
          "memory/taxonomy.md",
          {
            scope: "auto",
            updatedAt: now - 2 * hour,
            content: `# 笔记分类词表\n\n固定使用 8 个主分类，合并「读书 / 阅读」等同义标签。\n`,
          },
        ],
      ]),
    );

    this.tasks = [
      {
        id: "task_1",
        title: "整理官网改版验收清单",
        summary: "已收集 12 项页面指标与移动端字体检查，等待最终确认",
        status: "running",
        source: "report",
        createdAt: now - 25 * min,
        updatedAt: now - 4 * min,
        activityCount: 3,
        peer: "网站帮手",
      },
    ];

    this.taskActivities.set("task_1", [
      {
        ts: now - 22 * min,
        kind: "tool_use",
        tool: "Read",
        label: "读取文件",
        text: "src/pages/ListPage.tsx",
        status: "done",
      },
      {
        ts: now - 16 * min,
        kind: "tool_use",
        tool: "Edit",
        label: "修改文件",
        text: "src/hooks/useItems.ts（默认按 updatedAt 倒序）",
        status: "done",
        diff: `@@ -1,6 +1,8 @@\n export function useItems() {\n-  const sortBy = "asc";\n+  const sortBy = "desc" as const;\n+  // 按 updatedAt 默认倒序并缓存偏好\n   return {\n     items: [...items].sort((a, b) => b.updatedAt - a.updatedAt),\n     sortBy,\n   };\n }`,
      },
      {
        ts: now - 5 * min,
        kind: "tool_use",
        tool: "Bash",
        label: "运行检查",
        command: "pnpm typecheck && pnpm test -- --run",
        text: "类型检查通过，等待运行列表页回归用例。",
        status: "running",
      },
    ]);

    this.approvals = [
      {
        id: "pa1",
        tool: "Bash",
        title: "运行构建与列表页测试",
        detail: "npm run build && npm test -- tests/list-page.spec.ts",
        careful: false,
        suggestedScope: "npm run build && npm test",
        status: "pending",
        createdAt: now - 2 * min,
        reason: "改动了排序逻辑，需要验证测试和生产构建。",
        source: { kind: "pal", id: "pal-site", name: "网站帮手" },
      },
    ];

    this.questions = [
      {
        id: "q_layout",
        items: [
          {
            question: "官网文章页的目录默认收起还是展开？",
            header: "交互细节",
            options: [
              { label: "默认展开", description: "桌面宽屏下直接看到章节跳转" },
              { label: "默认收起", description: "正文更宽，点击右上角再展开" },
            ],
            multiSelect: false,
          },
          {
            question: "文章页需要附带哪些辅助能力？",
            header: "阅读辅助",
            options: [
              { label: "预计阅读时间", description: "标题下方显示大约阅读分钟数" },
              { label: "代码块一键复制", description: "悬停代码块右上角显示复制按钮" },
              { label: "标题锚点链接", description: "方便直接分享某个小节" },
            ],
            multiSelect: true,
          },
        ],
        status: "pending",
        createdAt: now - 9 * min,
        source: { kind: "pal", id: "pal-blog", name: "博客改版" },
      },
    ];

    this.commands = [
      { name: "compact", description: "压缩当前会话上下文，节省窗口空间" },
      { name: "review", description: "审查当前改动并给出风险与改进建议", argumentHint: "[路径或范围]" },
      { name: "test", description: "运行相关测试并汇报结果", argumentHint: "[测试文件]" },
      { name: "plan", description: "先制定实现计划，确认后再动手", argumentHint: "[需求描述]" },
      { name: "status", description: "汇总当前工作区和所有 agent 的最新状态" },
      { name: "clear", description: "清空草稿或开启新一轮任务" },
    ];

    this.suggestions = [
      { id: "sug_1", label: "汇报进展", text: "汇总今天所有 agent 的进度" },
      { id: "sug_2", label: "梳理待办", text: "帮我检查一下今天的待办优先级" },
    ];

    const addAssistantMsg = (partial: Omit<ChatMessage, "seq" | "id">): ChatMessage => {
      const seq = this.nextSeq();
      const msg: ChatMessage = { seq, id: `m${seq}`, ...partial };
      this.messages.push(msg);
      return msg;
    };

    // Earlier history (1-2 days ago) so chat.history pagination and chat.search/around work
    addAssistantMsg({
      role: "user",
      kind: "text",
      text: "帮我把官网改版的设计稿配色方案整理一版说明。",
      channel: "app",
      ts: now - 2 * day - 4 * hour,
      uuid: "u-early-1",
    });

    addAssistantMsg({
      role: "assistant",
      kind: "text",
      text: "整理好了，这版设计稿配色方案以柔和中性底色为主，强调色只用于主操作和未读提醒，避免大片高饱和色块干扰阅读。",
      channel: "app",
      ts: now - 2 * day - 3 * hour - 50 * min,
    });

    addAssistantMsg({
      role: "user",
      kind: "text",
      text: "另外下周开始用统一周报模板，记得列「本周完成 / 下周计划 / 需要拍板」。",
      channel: "app",
      ts: now - day - 6 * hour,
      uuid: "u-early-2",
    });

    addAssistantMsg({
      role: "assistant",
      kind: "text",
      text: "没问题，周报模板已按三段式记下来，后续每周五下午我会提前帮你整理草稿。",
      channel: "app",
      ts: now - day - 5 * hour - 52 * min,
    });

    const briefMsg = addAssistantMsg({
      role: "assistant",
      kind: "text",
      text: "早上好，今天的晨报整理好了。",
      card: { title: "晨报", goalId: "w1" },
      channel: "schedule",
      ts: now - 3 * hour,
      proactive: true,
    });

    addAssistantMsg({
      role: "user",
      kind: "text",
      text: "今天先帮我盯一下官网改版的进度，另外周四和王老师的会改到周五行不行？",
      channel: "app",
      ts: now - 2 * hour - 12 * min,
      uuid: "u-m2",
    });

    const m3 = addAssistantMsg({
      role: "assistant",
      kind: "text",
      text: "好的，我看了日历和两个 agent 的进展：\n\n- **网站帮手**：列表页已完成日期排序，刚提交了构建和测试命令等你放行。\n- **博客改版**：评论区样式已调宽，正在等你定文章页目录是否默认展开。\n- **周四会议**：王老师提议改到周五下午 3 点，你周五下午目前是空的，可以直接改过去。\n\n另外，单会话输入框遵循同心圆角公式：\n\n$$R_{\\text{outer}} = R_{\\text{inner}} + P = 15 + 5 = 20\\text{px}$$",
      channel: "app",
      ts: now - 2 * hour - 10 * min,
      forwardedTo: "网站帮手",
    });

    addAssistantMsg({
      role: "assistant",
      kind: "task",
      taskId: "task_1",
      text: "我已同步开启官网改版验收清单整理任务：",
      channel: "app",
      ts: now - 25 * min,
    });

    addAssistantMsg({
      role: "assistant",
      kind: "text",
      text: "另外我帮你看了下回国机票，目前最低 ¥4,860，比上周低了 6%，离出发还有 5 周。右侧「等你」里已经帮你列好了，什么时候定都可以。",
      channel: "app",
      ts: now - 45 * min,
    });

    const proposalMsg = addAssistantMsg({
      role: "assistant",
      kind: "helper",
      text: "报销单每周都要理一遍，要不要开一个 agent 专门管？",
      channel: "app",
      ts: now - 14 * min,
      proposal: {
        id: "hp1",
        name: "报销帮手",
        cwd: "/Users/demo/Documents/报销",
        duty: "每周把下载文件夹里的发票整理进报销表，缺的项直接告诉你。",
        status: "pending",
      } satisfies HelperProposal,
    });

    const adoptMsg = addAssistantMsg({
      role: "assistant",
      kind: "pal_adopt",
      text: "检测到终端里有一个刚结束的会话，要不要接过来继续聊？",
      channel: "app",
      ts: now - 10 * min,
      proposal: {
        id: "ad1",
        sessionId: "9f2e1c4a-5b3d-4a12-8e77-12345678abcd",
        cwd: SITE_FOLDER,
        title: "修复构建脚本",
        status: "pending",
      } satisfies PalAdoptProposal,
    });

    void adoptMsg;

    this.pendingItems = [
      {
        id: "p_pa1",
        source: { kind: "pal", id: "pal-site", name: "网站帮手" },
        title: "运行构建与列表页测试",
        context: "npm run build && npm test -- tests/list-page.spec.ts",
        options: ["允许", "拒绝"],
        createdAt: now - 2 * min,
        blocking: true,
        status: "open",
        pal: "pal-site",
        approvalId: "pa1",
      },
      {
        id: "p_q_layout",
        source: { kind: "pal", id: "pal-blog", name: "博客改版" },
        title: "官网文章页的目录默认收起还是展开？",
        context: "交互细节",
        options: ["默认展开", "默认收起"],
        createdAt: now - 9 * min,
        blocking: true,
        status: "open",
        pal: "pal-blog",
        questionId: "q_layout",
      },
      {
        id: "p_meeting",
        source: { kind: "palo", name: "Palo" },
        title: "周四和王老师的会改不改时间",
        context: "他提议改到周五下午 3 点，你那天下午是空的。",
        options: ["改到周五", "维持周四"],
        createdAt: now - 2 * hour,
        blocking: false,
        status: "open",
        messageId: m3.id,
      },
      {
        id: "p_hp1",
        source: { kind: "palo", name: "Palo" },
        title: proposalMsg.text,
        context: "每周把下载文件夹里的发票整理进报销表，缺的项直接告诉你。",
        options: ["开吧", "不用"],
        createdAt: now - 14 * min,
        blocking: false,
        status: "open",
        messageId: proposalMsg.id,
        link: { kind: "proposal", id: "hp1" },
      },
      {
        id: "p_flight",
        source: { kind: "brief", id: "w1", name: "晨报" },
        title: "回国机票：现在买还是再等等",
        context: "现在最低 ¥4,860，比上周低 6%；离出发还有 5 周。",
        createdAt: now - 3 * hour,
        blocking: false,
        status: "open",
        messageId: briefMsg.id,
      },
      {
        id: "p_hotel",
        source: { kind: "palo", name: "Palo" },
        title: "上海的酒店订全季还是亚朵",
        options: ["全季", "亚朵"],
        createdAt: now - 5 * hour,
        blocking: false,
        status: "done",
        conclusion: "订静安的全季",
        resolvedAt: now - 4 * hour,
      },
    ];

    this.pals = [
      {
        id: "pal-site",
        name: "网站帮手",
        cwd: SITE_FOLDER,
        sessionId: "5d821f3c-7a1e-4c55-9b0e-2f6d81a4c901",
        status: "waiting",
        lastLine: "列表页做完了，等你放行构建和测试。",
        pending: 1,
        model: "claude-opus-4-6",
        effort: "high",
        permissionMode: "auto",
        createdBy: "palo",
        updatedAt: now - 2 * min,
        attention: "waiting",
        workspaceId: "ws-site",
        contextPct: 62,
        tasksRunning: 2,
        folded: false,
      },
      {
        id: "pal-blog",
        name: "博客改版",
        cwd: BLOG_FOLDER,
        sessionId: "3e7b9d21-6c4a-4f8e-b2d0-8a1c5e9f7b34",
        status: "waiting",
        lastLine: "评论区间距改好了，想确认一下文章页目录。",
        pending: 1,
        model: "claude-sonnet-4-6",
        effort: "medium",
        permissionMode: "acceptEdits",
        createdBy: "owner",
        updatedAt: now - 9 * min,
        attention: "waiting",
        workspaceId: "ws-site",
        contextPct: 38,
        tasksRunning: 0,
        folded: false,
      },
      {
        id: "pal-notes",
        name: "笔记整理",
        cwd: NOTES_FOLDER,
        sessionId: "9a40c2e7-1b3d-4e8f-a6c5-77d0e3b2f418",
        status: "idle",
        lastLine: "这周的 12 篇笔记都归好类了，标签也补上了。",
        pending: 0,
        model: "claude-sonnet-4-6",
        effort: "medium",
        permissionMode: "auto",
        createdBy: "owner",
        updatedAt: now - 40 * min,
        finishedAt: now - 40 * min,
        attention: "done",
        contextPct: 23,
        tasksRunning: 0,
        folded: false,
      },
      {
        id: "pal-photos",
        name: "照片整理",
        cwd: PHOTOS_FOLDER,
        sessionId: "b5c1e8a4-2d7f-4a3b-9e60-4f2d8c1a7e95",
        status: "asleep",
        lastLine: "去年的照片按月份分好了，重复的挪进了「待删」。",
        pending: 0,
        model: "claude-haiku-4-5",
        effort: "low",
        permissionMode: "default",
        createdBy: "palo",
        updatedAt: now - 2 * day,
        lastWakeUsd: 0.04,
        attention: "idle",
        contextPct: 16,
        tasksRunning: 0,
        folded: false,
      },
    ];

    this.sessionOrder = ["pal-notes", "pal-photos"];

    const initialLayout: LayoutNode =
      LayoutTree.tiledPreset(["pal-site", "pal-blog"]) ?? LayoutTree.single("pal-site");

    this.workspaces = [
      {
        id: "ws-site",
        name: "官网改版",
        memberIds: ["pal-site", "pal-blog"],
        layout: initialLayout,
        createdAt: now - 3 * day,
        updatedAt: now - 9 * min,
      },
    ];

    const makePalLog = (
      palId: string,
      lines: Array<{
        role: "user" | "assistant" | "system";
        text: string;
        ago: number;
        from?: string;
        forwardedTo?: string;
        toolSteps?: TaskActivity[];
        channel?: ChatMessage["channel"];
      }>,
    ): ChatMessage[] =>
      lines.map((line, i) => ({
        seq: i + 1,
        id: `${palId}-${i + 1}`,
        role: line.role,
        kind: "text",
        text: line.text,
        channel: line.channel ?? "app",
        ts: now - line.ago,
        pal: palId,
        from: line.from,
        forwardedTo: line.forwardedTo,
        toolSteps: line.toolSteps,
      }));

    this.palLogs.set(
      "pal-site",
      makePalLog("pal-site", [
        {
          role: "user",
          from: "Palo",
          channel: "system",
          text: "你好，我是 Palo。主人的网站在 ~/code/site，先完成列表页日期排序，再跑构建验证。",
          ago: 3 * hour,
        },
        {
          role: "assistant",
          text: "收到，我先看了 `ListPage.tsx` 和 `useItems.ts`，默认排序已经改为按 `updatedAt` 倒序。",
          ago: 2 * hour + 40 * min,
        },
        {
          role: "user",
          text: "间距统一用 8 的倍数，表头保留简洁。",
          ago: 52 * min,
        },
        {
          role: "assistant",
          text: "已调整完成：\n\n| 文件 | 改动 | 状态 |\n| --- | --- | --- |\n| `src/pages/ListPage.tsx` | 表头加了日期排序切换按钮 | 已完成 |\n| `src/hooks/useItems.ts` | 默认倒序并缓存排序状态 | 已完成 |\n| `tests/list-page.spec.ts` | 补充 2 条回归用例 | 待运行 |\n\n```tsx\nexport function SortToggle({ order, onToggle }: Props) {\n  return (\n    <button type=\"button\" onClick={onToggle}>\n      按日期{order === \"desc\" ? \"倒序\" : \"正序\"}\n    </button>\n  );\n}\n```\n\n- [x] 默认按 `updatedAt` 倒序排列\n- [ ] 运行构建与回归测试确认无报错\n\n接下来需要运行构建和测试确认没有报错，已在「等你」里发起确认。",
          ago: 2 * min,
          toolSteps: [
            {
              ts: now - 14 * min,
              kind: "tool_use",
              tool: "Read",
              label: "读取文件",
              text: "src/pages/ListPage.tsx",
              status: "done",
            },
            {
              ts: now - 10 * min,
              kind: "tool_use",
              tool: "Edit",
              label: "修改文件",
              text: "src/hooks/useItems.ts（默认按 updatedAt 倒序）",
              status: "done",
              diff: `@@ -1,6 +1,8 @@\n export function useItems() {\n-  const sortBy = "asc";\n+  const sortBy = "desc" as const;\n+  // 按 updatedAt 默认倒序并缓存偏好\n   return {\n     items: [...items].sort((a, b) => b.updatedAt - a.updatedAt),\n     sortBy,\n   };\n }`,
            },
            {
              ts: now - 4 * min,
              kind: "tool_use",
              tool: "Bash",
              label: "运行检查",
              command: "pnpm typecheck",
              text: "TypeScript 类型检查通过（0 errors）。",
              status: "done",
            },
          ],
        },
      ]),
    );

    this.palLogs.set(
      "pal-blog",
      makePalLog("pal-blog", [
        {
          role: "user",
          text: "博客评论区有点挤，把卡片间距放宽一点。",
          ago: 65 * min,
        },
        {
          role: "assistant",
          text: "已经把评论条目间距从 8px 调到 16px，头像略微缩小，视觉松弛多了。文章页右侧的目录你希望默认展开还是收起？",
          ago: 9 * min,
        },
      ]),
    );

    this.palLogs.set(
      "pal-notes",
      makePalLog("pal-notes", [
        {
          role: "user",
          from: "Palo",
          channel: "system",
          text: "这周新记了 12 篇笔记，请按现有 8 个分类归档并补全标签。",
          ago: 2 * hour,
        },
        {
          role: "assistant",
          text: "全部整理好了：\n\n- 12 篇笔记已按主题归类\n- 合并了「读书 / 阅读」等 3 组同义标签\n- 会议记录里的 4 条待办已汇总到 `本周待办.md`",
          ago: 40 * min,
        },
      ]),
    );

    this.palLogs.set(
      "pal-photos",
      makePalLog("pal-photos", [
        {
          role: "assistant",
          text: "去年的 1,482 张照片已按月份分好，发现 63 组疑似重复照片，已经挪到「待删」文件夹等你决定。",
          ago: 2 * day,
        },
      ]),
    );

    this.palTasks.set("pal-site", {
      running: [
        {
          id: "t_sub1",
          title: "检查移动端导航对比度",
          kind: "subagent",
          startedAt: now - 6 * min,
          summary: "正在扫描 4 个深色主题色阶",
        },
        {
          id: "t_bg1",
          title: "监听类型检查",
          kind: "bg",
          startedAt: now - 11 * min,
          summary: "tsc --noEmit --watch",
        },
      ],
      past: [
        {
          id: "t_p1",
          title: "查列表页的调用方",
          kind: "subagent",
          startedAt: now - 50 * min,
          endedAt: now - 46 * min,
          status: "done",
          summary: "找到 3 处，都在 ListPage.tsx 里",
        },
        {
          id: "t_p2",
          title: "跑全量单元测试",
          kind: "bg",
          startedAt: now - 3 * hour,
          endedAt: now - 3 * hour + 4 * min,
          status: "failed",
          summary: "2 个失败：排序和分页边界",
        },
      ],
    });

    this.earlierItems = [
      {
        kind: "recent",
        key: "recent:7c1e9a52-3f0b-4d8e-9a61-0b5c2e7d4f10",
        sessionId: "7c1e9a52-3f0b-4d8e-9a61-0b5c2e7d4f10",
        name: "首页改成两栏布局",
        cwd: SITE_FOLDER,
        at: now - 20 * hour,
        harness: "claude-code",
      },
      {
        kind: "recent",
        key: "recent:5f2c8e1a-7d4b-4a9c-a3e6-1c8b0d5f7e24",
        sessionId: "5f2c8e1a-7d4b-4a9c-a3e6-1c8b0d5f7e24",
        name: "整理十一月东京行程",
        cwd: "/Users/demo/Documents/旅行",
        at: now - 5 * hour,
        harness: "claude-code",
      },
      {
        kind: "ended",
        key: "ended:e4a7c3d9-1b6f-4e2a-b8c5-9d0e7f3a2c61",
        sessionId: "e4a7c3d9-1b6f-4e2a-b8c5-9d0e7f3a2c61",
        name: "收藏页按标签筛选",
        cwd: "/Users/demo/code/recipes",
        at: now - 3 * day,
        harness: "claude-code",
      },
    ];

    this.favoriteFolders = [
      { id: "fld_site", path: SITE_FOLDER, name: "site", addedAt: now - 10 * day },
      { id: "fld_blog", path: BLOG_FOLDER, name: "blog", addedAt: now - 6 * day },
      { id: "fld_notes", path: NOTES_FOLDER, name: "notes", addedAt: now - 4 * day },
    ];

    this.browseDirs = [
      "/",
      "/Users",
      "/Users/demo",
      "/Users/demo/.config",
      "/Users/demo/.paloally",
      "/Users/demo/code",
      SITE_FOLDER,
      `${SITE_FOLDER}/src`,
      `${SITE_FOLDER}/docs`,
      `${SITE_FOLDER}/tests`,
      BLOG_FOLDER,
      `${BLOG_FOLDER}/posts`,
      "/Users/demo/code/recipes",
      "/Users/demo/code/design-system",
      "/Users/demo/Documents",
      NOTES_FOLDER,
      "/Users/demo/Documents/旅行",
      "/Users/demo/Documents/报销",
      "/Users/demo/Pictures",
      PHOTOS_FOLDER,
      "/Users/demo/Desktop",
      "/Users/demo/Downloads",
    ];

    this.artifacts = [
      {
        id: "art-design",
        title: "Soft Minimal 视觉规范",
        type: "markdown",
        mainFile: "soft-minimal.md",
        pinned: true,
        folder: "设计",
        source: "palo",
        updatedAt: now - 35 * min,
        files: [{ path: "soft-minimal.md", size: 2480 }],
        path: `${ASSISTANT_FOLDER}/artifacts/soft-minimal.md`,
        view: "file",
      },
      {
        id: "art-list",
        title: "列表页改版验收清单",
        type: "markdown",
        mainFile: "list-checklist.md",
        pinned: false,
        folder: "官网改版",
        source: "pal-site",
        updatedAt: now - 18 * min,
        files: [{ path: "list-checklist.md", size: 1520 }],
        path: `${ASSISTANT_FOLDER}/artifacts/list-checklist.md`,
        view: "file",
      },
      {
        id: "art-blog-toc",
        title: "博客文章页目录交互方案",
        type: "markdown",
        mainFile: "blog-toc.md",
        pinned: false,
        folder: "官网改版",
        source: "pal-blog",
        updatedAt: now - 26 * min,
        files: [{ path: "blog-toc.md", size: 1280 }],
        path: `${ASSISTANT_FOLDER}/artifacts/blog-toc.md`,
        view: "file",
      },
      {
        id: "art-weekly",
        title: "12 月第 4 周周报草稿",
        type: "markdown",
        mainFile: "weekly-w4.md",
        pinned: false,
        folder: "笔记",
        source: "pal-notes",
        updatedAt: now - 4 * hour,
        files: [{ path: "weekly-w4.md", size: 1940 }],
        path: `${ASSISTANT_FOLDER}/artifacts/weekly-w4.md`,
        view: "file",
      },
    ];

    this.artifactContents.set("art-design", {
      mediaType: "text/markdown",
      content: `# Soft Minimal 视觉规范

## 色彩层级
- 浅色外壳：\`#F2F3F6\`，主画布：\`#FFFFFF\`
- 深色外壳：\`#101014\`，主画布：\`#19191E\`
- 严格禁用 \`backdrop-filter: blur\`，使用 5 段实色到透明的边缘渐隐替代模糊。

## 同心圆角
- 主画布 / 分屏面板：\`24px\`
- 主输入框：\`23px\`（内按钮 \`17px\` + \`6px\` 内边距）
- 分屏小输入框：\`16px\`（内按钮 \`12px\` + \`4px\` 内边距）
- 右侧 Tab 轨道：\`13px\`（内标签 \`10px\` + \`3px\` 内边距）
- 弹层 / 对话框：\`26px\`
`,
    });

    this.artifactContents.set("art-list", {
      mediaType: "text/markdown",
      content: `# 列表页改版验收清单

- [x] 默认按 \`updatedAt\` 倒序排列
- [x] 表头日期点击可切换升序 / 降序
- [x] 空态文案清晰，无多余边框分割线
- [ ] 构建与 \`list-page.spec.ts\` 自动化回归通过
- [ ] 深色模式下检查辅助文字对比度
`,
    });

    this.artifactContents.set("art-blog-toc", {
      mediaType: "text/markdown",
      content: `# 博客文章页目录交互方案

- **宽屏模式**：右侧固定 200px 目录，滚动时高亮当前小节。
- **窄屏模式**：收纳为顶栏胶囊下拉按钮，不挤压正文行宽。
- **辅助功能**：支持阅读预计时长、代码块一键复制与标题锚点链接。
`,
    });

    this.artifactContents.set("art-weekly", {
      mediaType: "text/markdown",
      content: `# 12 月第 4 周周报草稿

## 本周完成
1. 官网改版：完成列表页排序逻辑与评论区间距调整。
2. 知识库：归档 12 篇新笔记，合并 3 组重复标签。
3. 桌面工作台：启动 Phase 1 Web 端重构（Soft Minimal）。

## 下周计划
- 推进博客文章页目录交互确认
- 跟进报销帮手 agent 创建
`,
    });

    this.backlogs.set(ASSISTANT_FOLDER, {
      folder: ASSISTANT_FOLDER,
      name: "home",
      assistant: true,
      editable: true,
      items: [
        {
          id: "b_receipts",
          text: "整理十月的报销单",
          note: "发票在邮箱里，打车凭证在下载目录",
          state: "queued",
          addedAt: now - 2 * day,
        },
        {
          id: "b_car",
          text: "车险月底到期，对比三家报价",
          state: "queued",
          addedAt: now - day,
        },
        {
          id: "b_train",
          text: "订下周去上海的高铁",
          state: "done",
          addedAt: now - 4 * day,
          doneAt: now - 5 * hour,
        },
      ],
    });

    this.backlogs.set(SITE_FOLDER, {
      folder: SITE_FOLDER,
      name: "site",
      editable: true,
      items: [
        {
          id: "b_sort",
          text: "列表页按日期排序",
          state: "doing",
          pal: "pal-site",
          palName: "网站帮手",
          addedAt: now - 2 * day,
        },
        {
          id: "b_lazy",
          text: "首页图片懒加载",
          note: "首屏 3.2 MB，主要来自未压缩大图",
          state: "queued",
          addedAt: now - 3 * day,
        },
        {
          id: "b_toc",
          text: "文章页加右侧目录",
          note: "等确认默认展开还是收起",
          state: "queued",
          pal: "pal-blog",
          palName: "博客改版",
          addedAt: now - day,
        },
        {
          id: "b_404",
          text: "404 页面重做",
          state: "queued",
          addedAt: now - day,
        },
        {
          id: "b_nav",
          text: "导航栏固定在顶部",
          state: "done",
          addedAt: now - 5 * day,
          doneAt: now - day,
        },
      ],
    });

    this.backlogs.set(NOTES_FOLDER, {
      folder: NOTES_FOLDER,
      name: "notes",
      editable: true,
      items: [
        {
          id: "b_tags",
          text: "把去年的读书笔记补上标签",
          state: "queued",
          addedAt: now - day,
        },
        {
          id: "b_index",
          text: "生成按主题整理的索引页",
          state: "queued",
          addedAt: now - 2 * day,
        },
      ],
    });

    this.backlogs.set(BLOG_FOLDER, {
      folder: BLOG_FOLDER,
      name: "blog",
      editable: true,
      items: [
        {
          id: "b_blog_toc",
          text: "确认文章页目录默认状态",
          state: "queued",
          addedAt: now - hour,
        },
      ],
    });

    const siteFiles = new Map<string, VirtualFile>([
      [
        "README.md",
        {
          mediaType: "text/markdown",
          mtime: now - 2 * hour,
          content: `# 官网项目\n\n个人官网前端工程，包含列表页与详情页。\n\n- 列表页：\`src/pages/ListPage.tsx\`\n- 排序 Hook：\`src/hooks/useItems.ts\`\n- 规范：\`docs/列表页规范.md\`\n`,
        },
      ],
      [
        "package.json",
        {
          mediaType: "application/json",
          mtime: now - day,
          content: `{\n  "name": "site",\n  "private": true,\n  "scripts": {\n    "dev": "vite",\n    "build": "vite build",\n    "test": "vitest run"\n  }\n}\n`,
        },
      ],
      [
        "src/pages/ListPage.tsx",
        {
          mediaType: "text/typescript",
          mtime: now - 15 * min,
          content: `import { useItems } from "../hooks/useItems";\n\nexport function ListPage() {\n  const { items, sortBy, toggleDateSort } = useItems();\n\n  return (\n    <section className="space-y-4">\n      <button onClick={toggleDateSort}>\n        日期（{sortBy === "desc" ? "最新" : "最早"}）\n      </button>\n      <ul>\n        {items.map((item) => (\n          <li key={item.id}>{item.title}</li>\n        ))}\n      </ul>\n    </section>\n  );\n}\n`,
        },
      ],
      [
        "src/hooks/useItems.ts",
        {
          mediaType: "text/typescript",
          mtime: now - 18 * min,
          content: `export function useItems() {\n  // 按 updatedAt 默认倒序\n  const items: Array<{ id: string; title: string; updatedAt: number }> = [];\n  return {\n    items: [...items].sort((a, b) => b.updatedAt - a.updatedAt),\n    sortBy: "desc" as const,\n    toggleDateSort: () => {},\n  };\n}\n`,
        },
      ],
      [
        "docs/列表页规范.md",
        {
          mediaType: "text/markdown",
          mtime: now - 3 * hour,
          content: `# 列表页规范\n\n1. 所有间距采用 8 的倍数。\n2. 表头默认隐藏多余边框，用背景明暗分层。\n3. 空列表显示简短引导语。\n`,
        },
      ],
      [
        "docs/preview.html",
        {
          mediaType: "text/html",
          mtime: now - 45 * min,
          content: `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f6f6f9; color: #1a1a22; padding: 20px; }
    .card { background: #fff; border-radius: 22px; padding: 20px; box-shadow: 0 8px 24px rgba(17,17,26,0.06); }
    .pill { display: inline-block; padding: 4px 12px; border-radius: 999px; background: #fce7f3; color: #be185d; font-size: 12px; font-weight: 600; }
    h2 { margin: 12px 0 8px; font-size: 18px; }
    p { margin: 0 0 14px; font-size: 13px; color: #5b5d6b; line-height: 1.6; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .stat { background: #f3f4f7; border-radius: 14px; padding: 10px 12px; }
    .stat strong { display: block; font-size: 16px; }
    .stat span { font-size: 11px; color: #7b7e8e; }
  </style>
</head>
<body>
  <div class="card">
    <span class="pill">HTML 富预览</span>
    <h2>官网列表页改版卡片</h2>
    <p>所有间距采用 8 的倍数，取消多余边线，用柔和明暗层级与胶囊标签突出重点。</p>
    <div class="grid">
      <div class="stat"><strong>12 ms</strong><span>排序耗时</span></div>
      <div class="stat"><strong>R22</strong><span>卡片圆角</span></div>
      <div class="stat"><strong>0 线</strong><span>冗余分割</span></div>
    </div>
  </div>
</body>
</html>`,
        },
      ],
      [
        "docs/architecture.svg",
        {
          mediaType: "image/svg+xml",
          mtime: now - 30 * min,
          content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 220" width="420" height="220">
  <rect width="420" height="220" rx="20" fill="#f6f7fb"/>
  <rect x="24" y="34" width="110" height="62" rx="16" fill="#ffffff" stroke="#e4e6ef"/>
  <text x="79" y="61" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="600" fill="#1b1d28">Palo Web</text>
  <text x="79" y="79" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#73768a">React 19 · Vite</text>
  <rect x="155" y="34" width="110" height="62" rx="16" fill="#fce7f3" stroke="#f9a8d4"/>
  <text x="210" y="61" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="600" fill="#9d174d">RPC + E2E</text>
  <text x="210" y="79" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#be185d">Noise / Noble</text>
  <rect x="286" y="34" width="110" height="62" rx="16" fill="#ffffff" stroke="#e4e6ef"/>
  <text x="341" y="61" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="600" fill="#1b1d28">Mac Host</text>
  <text x="341" y="79" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#73768a">Files · Pals</text>
  <path d="M134 65 L155 65 M265 65 L286 65" stroke="#c7cad8" stroke-width="2" stroke-linecap="round"/>
  <rect x="52" y="130" width="316" height="58" rx="16" fill="#ffffff" stroke="#e4e6ef"/>
  <text x="210" y="156" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="600" fill="#1b1d28">右侧检查器 · 多标签同步</text>
  <text x="210" y="174" text-anchor="middle" font-family="sans-serif" font-size="10" fill="#73768a">等你 · 成果 · 待办 · 文件 · CodeMirror · WebTab</text>
  <path d="M210 96 L210 130" stroke="#f472b6" stroke-width="2" stroke-dasharray="4 4"/>
</svg>`,
        },
      ],
      [
        "tests/list-page.spec.ts",
        {
          mediaType: "text/typescript",
          mtime: now - 10 * min,
          content: `import { describe, expect, it } from "vitest";\n\ndescribe("ListPage date sort", () => {\n  it("defaults to descending updatedAt", () => {\n    expect(["2026-12-30", "2026-12-28"][0]).toBe("2026-12-30");\n  });\n\n  it("toggles sort order when clicking header", () => {\n    const toggle = (v: "asc" | "desc") => (v === "desc" ? "asc" : "desc");\n    expect(toggle("desc")).toBe("asc");\n  });\n});\n`,
        },
      ],
    ]);

    const paloFiles = new Map<string, VirtualFile>([
      [
        "CLAUDE.md",
        {
          mediaType: "text/markdown",
          mtime: now - 6 * day,
          content: `# Palo 指令\n\n以简洁、可靠的中文协助主人管理日常事务与编程 agent。\n`,
        },
      ],
      [
        "soul.md",
        {
          mediaType: "text/markdown",
          mtime: now - 12 * day,
          content: `# Palo\n\n温和、克制、有条理的桌面个人助理。\n`,
        },
      ],
      [
        "user.md",
        {
          mediaType: "text/markdown",
          mtime: now - 8 * day,
          content: `# 偏好\n\n- 喜欢 Soft Minimal 界面\n- 时区：Asia/Shanghai\n`,
        },
      ],
      [
        "artifacts/soft-minimal.md",
        {
          mediaType: "text/markdown",
          mtime: now - 35 * min,
          content: this.artifactContents.get("art-design")?.content ?? "",
        },
      ],
      [
        "artifacts/list-checklist.md",
        {
          mediaType: "text/markdown",
          mtime: now - 18 * min,
          content: this.artifactContents.get("art-list")?.content ?? "",
        },
      ],
    ]);

    const notesFiles = new Map<string, VirtualFile>([
      [
        "本周待办.md",
        {
          mediaType: "text/markdown",
          mtime: now - 40 * min,
          content: `# 本周待办\n\n- 跟进周四会议改期\n- 复核 12 月第 4 周周报\n- 整理 10 月报销凭证\n`,
        },
      ],
      [
        "设计笔记/排版原则.md",
        {
          mediaType: "text/markdown",
          mtime: now - 5 * day,
          content: `# 排版原则\n\n圆角遵循同心公式：外圆角 = 内圆角 + 内边距。\n`,
        },
      ],
    ]);

    this.virtualFiles.set(SITE_FOLDER, siteFiles);
    this.virtualFiles.set(ASSISTANT_FOLDER, paloFiles);
    this.virtualFiles.set(NOTES_FOLDER, notesFiles);
    this.virtualFiles.set(BLOG_FOLDER, siteFiles);
    this.virtualFiles.set(PHOTOS_FOLDER, notesFiles);

    this.devices = [
      {
        deviceId: "dev-web-current",
        label: "当前浏览器 (Desktop Web)",
        platform: "web",
        pairedAt: now - 1 * day,
        lastSeen: now,
        online: true,
        current: true,
      },
      {
        deviceId: "dev-imac",
        label: "书房的 MacBook Pro",
        platform: "mac",
        pairedAt: now - 20 * day,
        lastSeen: now - 3 * min,
        online: true,
        current: false,
      },
      {
        deviceId: "dev-iphone",
        label: "iPhone 16 Pro",
        platform: "ios",
        pairedAt: now - 41 * day,
        lastSeen: now - 28 * min,
        online: false,
        current: false,
      },
      {
        deviceId: "dev-ipad",
        label: "iPad Air",
        platform: "ios",
        pairedAt: now - 36 * day,
        lastSeen: now - 2 * day,
        online: false,
        current: false,
      },
    ];
  }

  private emit(event: string, data: unknown): void {
    this.transport.deliverJson({ event, data });
  }

  private emitPals(): void {
    this.emit("pals.updated", {
      pals: this.pals,
      others: [],
      hooks: true,
      archived: this.earlierItems.length,
    });
  }

  private emitWorkspaces(): void {
    this.emit("workspaces.updated", {
      workspaces: this.workspaces,
      sessionOrder: this.sessionOrder,
    });
  }

  private emitPending(): void {
    this.emit("pending.updated", { items: this.pendingItems });
  }

  private emitBacklog(backlog: Backlog): void {
    this.emit("backlog.updated", { backlog });
  }

  private harnessInfo(): Record<string, HarnessInfo> {
    return {
      "claude-code": {
        id: "claude-code",
        name: "Claude Code",
        commandPrefix: "/",
        login: { kind: "oauth-code", account: "Claude", fromPhone: true },
        models: CLAUDE_MODELS.map((m) => ({
          value: m.id,
          displayName: m.name,
          description: "",
          efforts: m.efforts,
        })),
        efforts: ["low", "medium", "high", "xhigh", "max"],
        permissionModes: CLAUDE_MODES,
        labels: {},
        features: {
          rewind: true,
          restoreFiles: true,
          compact: true,
          autoCompact: true,
          takeOverTerminal: true,
          handBackToTerminal: true,
          rename: true,
          subagents: true,
          backgroundTasks: true,
          images: true,
          files: true,
          questions: { multiSelect: true, maxOptions: 4 },
          liveModelSwitch: true,
          liveModeSwitch: true,
          projectMemory: true,
          globalHooks: true,
        },
        terminal: {
          exitCommand: "/exit",
          resumeCommand: "claude --resume {sessionId}",
          newCommand: "claude",
        },
        memory: { projectFile: "CLAUDE.md" },
      },
    };
  }

  private scopeRoot(scope: FileScope | undefined): string {
    if (!scope || scope.kind === "palo" || scope.kind === "home") {
      return ASSISTANT_FOLDER;
    }
    if (scope.kind === "pal") {
      return this.pals.find((p) => p.id === scope.id)?.cwd ?? SITE_FOLDER;
    }
    if (scope.kind === "folder") {
      return this.favoriteFolders.find((f) => f.id === scope.id)?.path ?? SITE_FOLDER;
    }
    if (scope.kind === "artifact") {
      return ASSISTANT_FOLDER;
    }
    return SITE_FOLDER;
  }

  private watchKeyOf(root: string, relPath: string): string {
    return `${root}::${relPath}`;
  }

  simulateExternalFileChange(
    scope: FileScope,
    relPath: string,
    nextContent: string,
  ): void {
    const normalized = relPath.replace(/^\/+/, "");
    const root = this.scopeRoot(scope);
    const map = this.virtualFiles.get(root);
    if (!map) return;
    const existing = map.get(normalized);
    const mtime = Math.max(nowMs(), (existing?.mtime ?? 0) + 1);
    map.set(normalized, {
      content: nextContent,
      mediaType: existing?.mediaType ?? "text/plain",
      mtime,
    });
    const wKey = this.watchKeyOf(root, normalized);
    const w = this.fileWatches.get(wKey);
    if (w) {
      this.emit("files.changed", {
        scope: w.scope,
        path: w.path,
        size: nextContent.length,
        mtime,
      });
    }
  }

  private backlogFolderFromParams(params: Record<string, unknown>): string {
    if (typeof params.pal === "string" && params.pal) {
      return this.pals.find((p) => p.id === params.pal)?.cwd ?? ASSISTANT_FOLDER;
    }
    if (typeof params.folder === "string" && params.folder) {
      return params.folder;
    }
    return ASSISTANT_FOLDER;
  }

  private ensureBacklog(folder: string): Backlog {
    let b = this.backlogs.get(folder);
    if (!b) {
      b = {
        folder,
        name: basename(folder),
        assistant: folder === ASSISTANT_FOLDER ? true : undefined,
        editable: true,
        items: [],
      };
      this.backlogs.set(folder, b);
    }
    return b;
  }

  private sortBacklogItems(items: BacklogItem[]): BacklogItem[] {
    const doing = items.filter((i) => i.state === "doing");
    const queued = items.filter((i) => i.state === "queued");
    const done = items.filter((i) => i.state === "done");
    return [...doing, ...queued, ...done];
  }

  private schedule(ms: number, fn: () => void): () => void {
    if (this.speed <= 0 || ms <= 0) {
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) fn();
      });
      return () => {
        cancelled = true;
      };
    }
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      fn();
    }, ms * this.speed);
    this.timers.add(timer);
    return () => {
      clearTimeout(timer);
      this.timers.delete(timer);
    };
  }

  private syncQueuedState(palId?: string): void {
    const key = palId ?? "__assistant__";
    const list = (this.queuedPayloads.get(key) ?? []).map((item) => item.queued);
    if (palId) {
      const pal = this.pals.find((p) => p.id === palId);
      if (pal) {
        pal.queued = list.length > 0 ? list : undefined;
        this.emitPals();
      }
    } else {
      this.status = {
        ...this.status,
        queued: list.length > 0 ? list : undefined,
      };
      this.emit("status", this.status);
    }
  }

  private resolveAttachments(ids: unknown): Attachment[] | undefined {
    if (!Array.isArray(ids) || ids.length === 0) return undefined;
    const out: Attachment[] = [];
    for (const rawId of ids.slice(0, 10)) {
      const id = String(rawId);
      const m = this.media.get(id);
      if (!m) throw new Error("附件没传上来，请重试");
      out.push(
        m.name
          ? {
              id,
              kind: "file",
              mediaType: m.mediaType,
              name: m.name,
              size: m.size,
            }
          : {
              id,
              kind: "image",
              mediaType: m.mediaType,
              size: m.size,
            },
      );
    }
    return out.length > 0 ? out : undefined;
  }

  private emitUserMessage(target: {
    pal?: string;
    text: string;
    attachments?: Attachment[];
    replyTo?: ReplyTo;
    clientMsgId?: string;
  }): ChatMessage {
    if (target.pal) {
      const log = this.palLogs.get(target.pal) ?? [];
      const nextSeq = log.length > 0 ? Math.max(...log.map((m) => m.seq)) + 1 : 1;
      const msg: ChatMessage = {
        seq: nextSeq,
        id: `${target.pal}-${this.nextId("u")}`,
        role: "user",
        kind: "text",
        text: target.text,
        channel: "app",
        ts: nowMs(),
        pal: target.pal,
        attachments: target.attachments,
        replyTo: target.replyTo,
        clientMsgId: target.clientMsgId,
      };
      msg.uuid = `u-${msg.id}`;
      log.push(msg);
      this.palLogs.set(target.pal, log);
      const pal = this.pals.find((p) => p.id === target.pal);
      if (pal) {
        pal.lastLine = target.text || (target.attachments?.length ? "[附件]" : "");
        pal.updatedAt = nowMs();
        this.emitPals();
      }
      this.emit("chat.message", msg);
      return msg;
    }

    const seq = this.nextSeq();
    const id = `m${seq}`;
    const msg: ChatMessage = {
      seq,
      id,
      role: "user",
      kind: "text",
      text: target.text,
      channel: "app",
      ts: nowMs(),
      uuid: `u-${id}`,
      attachments: target.attachments,
      replyTo: target.replyTo,
      clientMsgId: target.clientMsgId,
    };
    this.messages.push(msg);
    this.emit("chat.message", msg);
    return msg;
  }

  private drainNextQueued(palId?: string): void {
    const key = palId ?? "__assistant__";
    const list = this.queuedPayloads.get(key);
    if (!list || list.length === 0) return;
    const next = list.shift()!;
    if (list.length === 0) this.queuedPayloads.delete(key);
    this.syncQueuedState(palId);
    this.emitUserMessage({
      pal: palId,
      text: next.text,
      attachments: next.attachments,
      replyTo: next.replyTo,
      clientMsgId: next.clientMsgId,
    });
    const pal = palId ? this.pals.find((p) => p.id === palId) : undefined;
    this.streamReply({
      pal: palId,
      replyText: pal
        ? this.buildPalReply(pal.name, next.text)
        : this.buildAssistantReply(next.text),
    });
  }

  private streamReply(target: { pal?: string; replyText: string }): void {
    const key = target.pal ?? "__assistant__";
    const prev = this.activeStreams.get(key);
    if (prev) prev.cancel();

    const msgId = target.pal ? `${target.pal}-${this.nextId("r")}` : `m${this.nextSeq()}`;
    const chunks = target.replyText.match(/.{1,10}/gs) ?? [target.replyText];
    let acc = "";
    let cancelTimer: () => void = () => {};
    let finished = false;

    const finalize = (text: string, stopped: boolean) => {
      if (finished) return;
      finished = true;
      cancelTimer();
      this.activeStreams.delete(key);

      let finalMsg: ChatMessage | null = null;
      if (!stopped || text.trim().length > 0) {
        finalMsg = {
          seq: target.pal
            ? (() => {
                const log = this.palLogs.get(target.pal) ?? [];
                return log.length > 0 ? Math.max(...log.map((m) => m.seq)) + 1 : 1;
              })()
            : this.seq,
          id: msgId,
          role: "assistant",
          kind: "text",
          text,
          channel: "app",
          ts: nowMs(),
          pal: target.pal,
        };
      }

      if (target.pal) {
        if (finalMsg) {
          const log = this.palLogs.get(target.pal) ?? [];
          log.push(finalMsg);
          this.palLogs.set(target.pal, log);
        }
        const pal = this.pals.find((p) => p.id === target.pal);
        if (pal) {
          pal.status = pal.pending > 0 ? "waiting" : "idle";
          pal.attention = pal.pending > 0 ? "waiting" : "done";
          if (finalMsg) {
            pal.lastLine = finalMsg.text.replace(/\n+/g, " ").slice(0, 60);
          }
          pal.finishedAt = nowMs();
          pal.updatedAt = nowMs();
          pal.activity = undefined;
          this.emitPals();
        }
      } else {
        if (finalMsg) {
          this.messages.push(finalMsg);
        }
        this.status = {
          ...this.status,
          busy: false,
          activity: undefined,
          contextPct: Math.min(92, (this.status.contextPct ?? 34) + 1),
        };
        this.emit("status", this.status);
      }

      this.emit("chat.delta", {
        id: msgId,
        pal: target.pal,
        delta: "",
        text,
        done: true,
      } satisfies ChatDeltaEvent);
      if (finalMsg) {
        this.emit("chat.message", finalMsg);
      }

      if (!stopped) {
        this.drainNextQueued(target.pal);
      }
    };

    this.activeStreams.set(key, {
      cancel: () => {
        finished = true;
        cancelTimer();
        this.activeStreams.delete(key);
      },
      stop: () => finalize(acc, true),
    });

    const step = (idx: number) => {
      if (finished) return;
      if (idx < chunks.length) {
        const delta = chunks[idx];
        acc += delta;
        const payload: ChatDeltaEvent = {
          id: msgId,
          pal: target.pal,
          delta,
          text: acc,
          done: false,
        };
        this.emit("chat.delta", payload);
        cancelTimer = this.schedule(idx === 0 ? 150 : 75, () => step(idx + 1));
        return;
      }
      finalize(target.replyText, false);
    };

    if (target.pal) {
      const pal = this.pals.find((p) => p.id === target.pal);
      if (pal) {
        pal.status = "busy";
        pal.attention = "working";
        pal.activity = "正在整理回复…";
        pal.updatedAt = nowMs();
        this.emitPals();
      }
    } else {
      this.status = { ...this.status, busy: true, activity: "正在思考…" };
      this.emit("status", this.status);
    }

    cancelTimer = this.schedule(80, () => step(0));
  }

  private buildAssistantReply(input: string): string {
    if (input.trim().startsWith("/compact")) {
      this.status = {
        ...this.status,
        contextPct: Math.max(10, Math.round((this.status.contextPct ?? 34) * 0.4)),
      };
      this.emit("status", this.status);
      return `已完成上下文压缩，当前窗口占用降至 ${this.status.contextPct}%。`;
    }
    if (input.trim().startsWith("/status") || input.includes("进度") || input.includes("汇报")) {
      return "当前进展很顺畅：\n\n- **网站帮手**：列表页排序已完成，等你在「等你」中放行构建命令。\n- **博客改版**：评论区样式已调宽，等待确认文章页目录默认状态。\n- **笔记整理**：本周 12 篇笔记已全部归档。";
    }
    if (input.includes("待办")) {
      return "好的，我帮你核对了待办清单。右侧「待办」里可以随时新增、拖拽顺序或一键派发给对应 agent。";
    }
    if (!input.trim()) {
      return "已收到你发来的附件，我看过之后会把关键结论整理给你。";
    }
    return `收到「${input.slice(0, 36)}」。我已经记下了你的要求，会同步跟进相关 agent 的进展；如有需要拍板的地方会放到右侧「等你」面板。`;
  }

  private buildPalReply(palName: string, input: string): string {
    if (input.trim().startsWith("/compact")) {
      return `已完成「${palName}」的上下文压缩，保留了关键决策与最近修改。`;
    }
    if (!input.trim()) {
      return `好的，我是${palName}。已收到你发来的附件，我先看一下内容。`;
    }
    return `好的，我是${palName}。已收到「${input.slice(0, 32)}」，我先核对相关文件，按最小改动完成修改后再跑一遍验证告诉你结果。`;
  }

  private async handleRaw(raw: string): Promise<void> {
    let req: RpcRequestEnvelope;
    try {
      req = JSON.parse(raw) as RpcRequestEnvelope;
    } catch {
      return;
    }
    if (typeof req.id !== "number" || typeof req.method !== "string") return;

    try {
      const result = await this.dispatch(req.method, req.params ?? {});
      this.transport.deliverJson({ id: req.id, result: result ?? null });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.transport.deliverJson({ id: req.id, error: { message } });
    }
  }

  private async dispatch(
    method: string,
    p: Record<string, unknown>,
  ): Promise<unknown> {
    switch (method) {
      case "hello": {
        const res: HelloResult = {
          hostName: this.hostName,
          version: this.status.version,
          status: this.status,
          language: "zh",
          machineId: "demo-macbook-web",
          harnesses: this.harnessInfo(),
          harness: "claude-code",
        };
        return res;
      }

      case "sync": {
        return {
          seq: this.seq,
          messages: this.messages.slice(-7),
          tasks: this.tasks,
          approvals: this.approvals,
          questions: this.questions,
          pending: this.pendingItems,
          watches: this.watches,
          artifacts: this.artifacts,
          settings: this.settings,
          status: this.status,
          workspaces: this.workspaces,
          sessionOrder: this.sessionOrder,
          workbenchTabs: Object.fromEntries(this.tabStates.entries()),
        };
      }

      case "media.upload": {
        const mediaType = String(p.mediaType ?? "");
        const data = String(p.data ?? "");
        if (!ALLOWED_IMAGE_TYPES.has(mediaType)) {
          throw new Error("只支持 JPEG、PNG、GIF、WebP 图片");
        }
        if (!data) throw new Error("图片是空的");
        const size = base64ToBytes(data).length;
        const id = this.nextId("img");
        this.media.set(id, { mediaType, data, size });
        return { id, kind: "image", mediaType, size } satisfies Attachment;
      }

      case "media.uploadChunk": {
        const name = String(p.name ?? "file");
        const chunkData = String(p.data ?? "");
        let uploadId = typeof p.uploadId === "string" ? p.uploadId : "";
        if (!uploadId) {
          uploadId = this.nextId("up");
          this.uploads.set(uploadId, {
            name,
            mediaType:
              typeof p.mediaType === "string" && p.mediaType
                ? p.mediaType
                : "application/octet-stream",
            chunks: [],
            size: 0,
          });
        }
        const up = this.uploads.get(uploadId);
        if (!up) throw new Error("上传已失效，请重新发送");
        if (chunkData) {
          up.chunks.push(chunkData);
        }
        if (!p.done) {
          return { uploadId };
        }
        this.uploads.delete(uploadId);
        const merged = concatBase64(up.chunks);
        const id = this.nextId("file");
        this.media.set(id, {
          mediaType: up.mediaType,
          name: up.name,
          data: merged.data,
          size: merged.size,
        });
        return {
          id,
          kind: "file",
          mediaType: up.mediaType,
          name: up.name,
          size: merged.size,
        } satisfies Attachment;
      }

      case "media.get": {
        const id = String(p.id ?? "");
        const m = this.media.get(id);
        if (!m) throw new Error("找不到这个附件");
        return { mediaType: m.mediaType, data: m.data };
      }

      case "media.read": {
        const id = String(p.id ?? "");
        const m = this.media.get(id);
        if (!m) throw new Error("找不到这个附件");
        const bytes = base64ToBytes(m.data);
        const offset = Math.max(0, Math.min(Number(p.offset ?? 0), bytes.length));
        const length = Math.max(1, Number(p.length ?? 256 * 1024));
        const end = Math.min(bytes.length, offset + length);
        return {
          data: bytesToBase64(bytes.subarray(offset, end)),
          size: bytes.length,
          mime: m.mediaType,
          eof: end >= bytes.length,
        };
      }

      case "commands.list":
        return { commands: this.commands };

      case "suggestions.list":
        return { suggestions: this.suggestions };

      case "suggestions.dismiss": {
        const id = String(p.id ?? "");
        this.suggestions = this.suggestions.filter((s) => s.id !== id);
        return { ok: true };
      }

      case "chat.send": {
        const text = String(p.text ?? "").trim();
        const attachments = this.resolveAttachments(p.attachments);
        if (!text && !attachments?.length) throw new Error("消息不能为空");
        const rawReply = p.replyTo as ReplyTo | undefined;
        const replyTo =
          rawReply && rawReply.messageId && rawReply.excerpt?.trim()
            ? {
                messageId: String(rawReply.messageId),
                excerpt: rawReply.excerpt.trim().slice(0, 300),
              }
            : undefined;
        const clientMsgId =
          typeof p.clientMsgId === "string" ? p.clientMsgId : undefined;
        const key = "__assistant__";
        if (this.activeStreams.has(key)) {
          const queued: QueuedMessage = {
            id: this.nextId("q"),
            text: text || (attachments?.length ? "[附件]" : ""),
            clientMsgId,
            at: nowMs(),
            attachments: attachments?.length,
          };
          const list = this.queuedPayloads.get(key) ?? [];
          list.push({ queued, text, attachments, replyTo, clientMsgId });
          this.queuedPayloads.set(key, list);
          this.syncQueuedState();
          return { id: queued.id, seq: 0, queued: true };
        }
        const msg = this.emitUserMessage({
          text,
          attachments,
          replyTo,
          clientMsgId,
        });
        this.streamReply({ replyText: this.buildAssistantReply(text) });
        return { id: msg.id, seq: msg.seq };
      }

      case "stop": {
        this.activeStreams.get("__assistant__")?.stop();
        return { ok: true };
      }

      case "chat.handleNow": {
        const key = "__assistant__";
        const list = this.queuedPayloads.get(key) ?? [];
        this.queuedPayloads.delete(key);
        this.activeStreams.get(key)?.stop();
        this.syncQueuedState();
        if (list.length > 0) {
          for (const item of list) {
            this.emitUserMessage({
              text: item.text,
              attachments: item.attachments,
              replyTo: item.replyTo,
              clientMsgId: item.clientMsgId,
            });
          }
          const combined = list.map((item) => item.text).filter(Boolean).join("\n");
          this.streamReply({ replyText: this.buildAssistantReply(combined) });
        }
        return { ok: true };
      }

      case "chat.unqueue": {
        const qid = String(p.id ?? "");
        const key = "__assistant__";
        const list = this.queuedPayloads.get(key) ?? [];
        const idx = list.findIndex((item) => item.queued.id === qid);
        if (idx < 0) return { text: "" };
        const [removed] = list.splice(idx, 1);
        if (list.length === 0) this.queuedPayloads.delete(key);
        this.syncQueuedState();
        return { text: removed.text };
      }

      case "chat.history": {
        const beforeSeq =
          typeof p.beforeSeq === "number" ? p.beforeSeq : Infinity;
        const limit = Math.min(Math.max(1, Number(p.limit ?? 50)), 200);
        const filtered = this.messages.filter((m) => m.seq < beforeSeq);
        return { messages: filtered.slice(-limit) };
      }

      case "chat.search": {
        const query = String(p.query ?? "").trim().toLowerCase();
        const limit = Math.max(1, Math.min(Number(p.limit ?? 50), 100));
        const beforeSeq =
          typeof p.beforeSeq === "number" ? p.beforeSeq : Infinity;
        const palId =
          typeof p.palId === "string" && p.palId ? p.palId : undefined;
        const source = palId ? this.palLogs.get(palId) ?? [] : this.messages;
        if (!query) return { messages: [] };
        const matches = source
          .filter(
            (m) =>
              m.seq < beforeSeq &&
              m.text.toLowerCase().includes(query),
          )
          .slice(-limit)
          .reverse();
        return { messages: matches };
      }

      case "chat.around": {
        const seq = Number(p.seq ?? 0);
        const before = Math.max(0, Math.min(Number(p.before ?? 25), 100));
        const after = Math.max(0, Math.min(Number(p.after ?? 25), 100));
        const palId =
          typeof p.palId === "string" && p.palId ? p.palId : undefined;
        const source = palId ? this.palLogs.get(palId) ?? [] : this.messages;
        const idx = source.findIndex((m) => m.seq >= seq);
        if (idx < 0) return { messages: source.slice(-before) };
        const start = Math.max(0, idx - before);
        const end = Math.min(source.length, idx + after + 1);
        return { messages: source.slice(start, end) };
      }

      case "chat.rewind": {
        const messageId = String(p.messageId ?? "");
        const idx = this.messages.findIndex(
          (m) => m.id === messageId && m.role === "user" && m.kind === "text",
        );
        if (idx < 0) throw new Error("没法回到这条消息之前");
        this.activeStreams.get("__assistant__")?.stop();
        const target = this.messages[idx];
        this.messages = this.messages.slice(0, idx);
        return { text: target.text };
      }

      case "pals.list":
        return {
          pals: this.pals,
          others: [],
          hooks: true,
          archived: this.earlierItems.length,
          terminal: true,
        };

      case "pals.history": {
        const id = String(p.id ?? "");
        const log = this.palLogs.get(id);
        if (!log) throw new Error("找不到这个 agent");
        const limit = typeof p.limit === "number" ? p.limit : 50;
        const beforeVal = p.before;
        const filtered =
          beforeVal != null && Number.isFinite(Number(beforeVal))
            ? log.filter((m) => m.seq < Number(beforeVal))
            : log;
        return { messages: filtered.slice(-limit) };
      }

      case "pals.send": {
        const id = String(p.id ?? "");
        const text = String(p.text ?? "").trim();
        const pal = this.pals.find((x) => x.id === id);
        if (!pal) throw new Error("找不到这个 agent");
        const attachments = this.resolveAttachments(p.attachments);
        if (!text && !attachments?.length) throw new Error("消息不能为空");
        const rawReply = p.replyTo as ReplyTo | undefined;
        const replyTo =
          rawReply && rawReply.messageId && rawReply.excerpt?.trim()
            ? {
                messageId: String(rawReply.messageId),
                excerpt: rawReply.excerpt.trim().slice(0, 300),
              }
            : undefined;
        const clientMsgId =
          typeof p.clientMsgId === "string" ? p.clientMsgId : undefined;
        if (this.activeStreams.has(id)) {
          const queued: QueuedMessage = {
            id: this.nextId("q"),
            text: text || (attachments?.length ? "[附件]" : ""),
            clientMsgId,
            at: nowMs(),
            attachments: attachments?.length,
          };
          const list = this.queuedPayloads.get(id) ?? [];
          list.push({ queued, text, attachments, replyTo, clientMsgId });
          this.queuedPayloads.set(id, list);
          this.syncQueuedState(id);
          return { id: queued.id, seq: 0, queued: true };
        }
        const msg = this.emitUserMessage({
          pal: id,
          text,
          attachments,
          replyTo,
          clientMsgId,
        });
        if (this.autoNamedPals.has(id) && text) {
          const firstSentence = text.split(/[。！？!?\n]+/)[0]?.trim().slice(0, 24);
          if (firstSentence) {
            pal.name = firstSentence;
            this.autoNamedPals.delete(id);
            this.emitPals();
          }
        }
        this.streamReply({ pal: id, replyText: this.buildPalReply(pal.name, text) });
        return { id: msg.id, seq: msg.seq };
      }

      case "pals.stop": {
        const id = String(p.id ?? "");
        this.activeStreams.get(id)?.stop();
        return { ok: true };
      }

      case "pals.handleNow": {
        const id = String(p.id ?? "");
        const pal = this.pals.find((x) => x.id === id);
        if (!pal) throw new Error("找不到这个 agent");
        const list = this.queuedPayloads.get(id) ?? [];
        this.queuedPayloads.delete(id);
        this.activeStreams.get(id)?.stop();
        this.syncQueuedState(id);
        if (list.length > 0) {
          for (const item of list) {
            this.emitUserMessage({
              pal: id,
              text: item.text,
              attachments: item.attachments,
              replyTo: item.replyTo,
              clientMsgId: item.clientMsgId,
            });
          }
          const combined = list.map((item) => item.text).filter(Boolean).join("\n");
          this.streamReply({
            pal: id,
            replyText: this.buildPalReply(pal.name, combined),
          });
        }
        return { ok: true };
      }

      case "pals.unqueue": {
        const id = String(p.id ?? "");
        const qid = String(p.queuedId ?? "");
        const list = this.queuedPayloads.get(id) ?? [];
        const idx = list.findIndex((item) => item.queued.id === qid);
        if (idx < 0) return { text: "" };
        const [removed] = list.splice(idx, 1);
        if (list.length === 0) this.queuedPayloads.delete(id);
        this.syncQueuedState(id);
        return { text: removed.text };
      }

      case "pals.rewind": {
        const id = String(p.id ?? "");
        const messageId = String(p.messageId ?? "");
        if (p.check === true) {
          return { canRestoreFiles: true };
        }
        const log = this.palLogs.get(id);
        const pal = this.pals.find((x) => x.id === id);
        if (!log || !pal) throw new Error("找不到这个 agent");
        const idx = log.findIndex(
          (m) => m.id === messageId && m.role === "user" && m.kind === "text" && !m.from,
        );
        if (idx < 0) throw new Error("没法回到这条消息之前");
        this.activeStreams.get(id)?.stop();
        const target = log[idx];
        const nextLog = log.slice(0, idx);
        this.palLogs.set(id, nextLog);
        pal.lastLine = nextLog[nextLog.length - 1]?.text.slice(0, 60) ?? "";
        pal.updatedAt = nowMs();
        this.emitPals();
        return { text: target.text, filesRestored: p.restoreFiles === true };
      }

      case "pals.detail": {
        const id = String(p.id ?? "");
        const pal = this.pals.find((x) => x.id === id);
        if (!pal) throw new Error("找不到这个 agent");
        const tasks = this.palTasks.get(id) ?? { running: [], past: [] };
        const model = pal.model ?? "claude-opus-4-6";
        const modelObj =
          CLAUDE_MODELS.find((m) => m.id === model) ?? CLAUDE_MODELS[0];
        const detail: PalDetail = {
          pal,
          contextTokens: (pal.contextPct ?? 30) * 2000,
          contextWindow: 200_000,
          costTotalUsd: 2.48,
          spentToday: 0.94,
          model,
          effort: pal.effort ?? "high",
          models: CLAUDE_MODELS,
          modelOption: modelObj.id,
          efforts: modelObj.efforts,
          permissionMode: pal.permissionMode ?? "auto",
          permissionModes: CLAUDE_MODES,
          tasks: tasks.running,
          pastTasks: tasks.past,
        };
        return detail;
      }

      case "pals.create": {
        const cwd = String(p.cwd ?? SITE_FOLDER).trim() || SITE_FOLDER;
        const rawName = String(p.name ?? "").trim();
        const text = String(p.text ?? "").trim();
        const workspaceId =
          typeof p.workspaceId === "string" && p.workspaceId
            ? p.workspaceId
            : undefined;
        const harness =
          typeof p.harness === "string" && p.harness ? p.harness : undefined;
        const firstSentence = text
          .split(/[。！？!?\n]+/)[0]
          ?.trim()
          .slice(0, 24);
        const isAutoNamed = !rawName && !firstSentence;
        const derivedName = rawName || firstSentence || "新 agent";
        const id = this.nextId("pal");
        const pal: Pal = {
          id,
          name: derivedName,
          cwd,
          sessionId: `sess-${id}`,
          status: "idle",
          lastLine: text || "准备好了，随时可以开始。",
          pending: 0,
          model: typeof p.model === "string" ? p.model : "claude-sonnet-4-6",
          effort: "medium",
          permissionMode: "auto",
          createdBy: "owner",
          updatedAt: nowMs(),
          attention: "idle",
          workspaceId,
          contextPct: 6,
          tasksRunning: 0,
          folded: false,
          ...(harness ? { harness } : {}),
        };
        if (isAutoNamed) {
          this.autoNamedPals.add(id);
        }
        this.pals.unshift(pal);
        this.palLogs.set(id, []);
        this.palTasks.set(id, { running: [], past: [] });
        if (workspaceId) {
          const ws = this.workspaces.find((w) => w.id === workspaceId);
          if (ws) {
            ws.memberIds.push(id);
            ws.layout = ws.layout
              ? LayoutTree.insert(id, ws.layout)
              : LayoutTree.single(id);
            ws.updatedAt = nowMs();
            this.emitWorkspaces();
          }
        } else {
          this.sessionOrder.unshift(id);
          this.emitWorkspaces();
        }
        this.emitPals();
        if (text) {
          await this.dispatch("pals.send", { id, text });
        }
        return { pal };
      }

      case "pals.folders": {
        const limit = Math.max(1, Math.min(Math.floor(Number(p.limit)) || 20, 50));
        const best = new Map<string, number>();
        const note = (path: string, at: number) => {
          if (!path || path.startsWith(ASSISTANT_FOLDER)) return;
          if (at > (best.get(path) ?? -1)) best.set(path, at);
        };
        for (const pal of this.pals) note(pal.cwd, pal.updatedAt);
        for (const item of this.earlierItems) note(item.cwd, item.at);
        const folders: RecentFolder[] = [...best.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, limit)
          .map(([path, lastUsedAt]) => ({
            path,
            name: basename(path) || path,
            lastUsedAt,
          }));
        return { folders };
      }

      case "pals.setModel": {
        const id = String(p.id ?? "");
        const pal = this.pals.find((x) => x.id === id);
        if (!pal) throw new Error("找不到这个 agent");
        if (typeof p.model === "string") pal.model = p.model;
        if (typeof p.effort === "string") pal.effort = p.effort;
        pal.updatedAt = nowMs();
        this.emitPals();
        return { pal };
      }

      case "pals.setMode": {
        const id = String(p.id ?? "");
        const pal = this.pals.find((x) => x.id === id);
        if (!pal) throw new Error("找不到这个 agent");
        if (typeof p.mode === "string") pal.permissionMode = p.mode;
        pal.updatedAt = nowMs();
        this.emitPals();
        return { pal };
      }

      case "pals.compact": {
        const id = String(p.id ?? "");
        const pal = this.pals.find((x) => x.id === id);
        if (!pal) throw new Error("找不到这个 agent");
        pal.contextPct = Math.max(8, Math.round((pal.contextPct ?? 40) * 0.35));
        pal.updatedAt = nowMs();
        this.emitPals();
        return { ok: true, contextPct: pal.contextPct };
      }

      case "pals.stopTask": {
        const id = String(p.id ?? "");
        const taskId = String(p.taskId ?? "");
        const bucket = this.palTasks.get(id);
        const pal = this.pals.find((x) => x.id === id);
        if (!pal || !bucket) throw new Error("找不到这个任务");
        const idx = bucket.running.findIndex((t) => t.id === taskId);
        if (idx < 0) return { ok: false };
        const [removed] = bucket.running.splice(idx, 1);
        bucket.past.unshift({
          ...removed,
          endedAt: nowMs(),
          status: "stopped",
        });
        pal.tasksRunning = bucket.running.length;
        this.emitPals();
        return { ok: true };
      }

      case "pals.rename": {
        const id = String(p.id ?? "");
        const name = String(p.name ?? "").trim();
        const pal = this.pals.find((x) => x.id === id);
        if (!pal) throw new Error("找不到这个 agent");
        if (!name) throw new Error("名称不能为空");
        pal.name = name;
        this.autoNamedPals.delete(id);
        pal.updatedAt = nowMs();
        this.emitPals();
        return { pal };
      }

      case "pals.terminalCommand": {
        const id = String(p.id ?? "");
        const pal = this.pals.find((x) => x.id === id);
        if (!pal) throw new Error("找不到这个 agent");
        return { command: `cd ${pal.cwd} && claude --resume ${pal.sessionId}` };
      }

      case "pals.openTerminal": {
        const id = String(p.id ?? "");
        const pal = this.pals.find((x) => x.id === id);
        if (!pal) throw new Error("找不到这个 agent");
        pal.openInTerminal = true;
        pal.updatedAt = nowMs();
        this.emitPals();
        return {
          ok: true,
          command: `cd ${pal.cwd} && claude --resume ${pal.sessionId}`,
        };
      }

      case "pals.reveal": {
        const id = String(p.id ?? "");
        const pal = this.pals.find((x) => x.id === id);
        if (!pal) throw new Error("找不到这个 agent");
        return { ok: true, path: pal.cwd, kind: String(p.kind ?? "finder") };
      }

      case "model.get": {
        const models = CLAUDE_MODELS.map((m) => ({
          value: m.id,
          displayName: m.name,
          description:
            m.id === "claude-opus-4-6"
              ? "适合复杂推理与架构规划"
              : m.id === "claude-sonnet-4-6"
                ? "均衡速度与质量"
                : "轻快响应",
          efforts: m.efforts,
        }));
        const info: ModelInfo = {
          model: this.status.model,
          setting: this.modelSetting,
          effort: this.effortSetting ?? this.status.effort ?? null,
          models,
        };
        return info;
      }

      case "model.set": {
        if ("model" in p) {
          this.modelSetting = p.model == null ? null : String(p.model);
          if (this.modelSetting) {
            this.status.model = this.modelSetting;
          }
        }
        if ("effort" in p) {
          this.effortSetting = p.effort == null ? null : String(p.effort);
          this.status.effort = this.effortSetting ?? undefined;
        }
        this.emit("status", this.status);
        return { status: this.status };
      }

      case "watch.add": {
        const title = String(p.title ?? "").trim();
        if (!title) throw new Error("请输入巡检标题");
        const kind = p.kind === "check" ? "check" : "schedule";
        const watch: Watch = {
          id: this.nextId("w"),
          title,
          kind,
          instruction: String(p.instruction ?? "").trim() || title,
          cron: typeof p.cron === "string" && p.cron.trim() ? p.cron.trim() : undefined,
          at: Array.isArray(p.at) ? p.at.map(String) : undefined,
          intervalMinutes:
            typeof p.intervalMinutes === "number" ? p.intervalMinutes : undefined,
          enabled: true,
          createdBy: "user",
          createdAt: nowMs(),
          state: "tracking",
          progress: "已启用，等待下次执行",
          progressAt: nowMs(),
        };
        this.watches.unshift(watch);
        this.emit("watch.updated", { watch });
        return { watch };
      }

      case "watch.update": {
        const id = String(p.id ?? "");
        const watch = this.watches.find((w) => w.id === id);
        if (!watch) throw new Error("找不到这条巡检");
        const patch =
          p.patch && typeof p.patch === "object"
            ? (p.patch as Partial<Watch>)
            : {};
        Object.assign(watch, patch);
        this.emit("watch.updated", { watch });
        return { watch };
      }

      case "watch.remove": {
        const id = String(p.id ?? "");
        const idx = this.watches.findIndex((w) => w.id === id);
        if (idx < 0) return { ok: false };
        this.watches.splice(idx, 1);
        this.emit("watch.updated", { removed: id });
        return { ok: true };
      }

      case "memory.list": {
        const agent =
          typeof p.agent === "string" && p.agent ? p.agent : undefined;
        if (agent && !this.pals.some((x) => x.id === agent)) {
          throw new Error("找不到这个 agent");
        }
        const map = agent
          ? this.agentMemory.get(agent) ?? new Map()
          : this.assistantMemory;
        const files: MemoryFile[] = Array.from(map.entries())
          .map(([path, entry]) => ({
            path,
            scope: entry.scope,
            size: new TextEncoder().encode(entry.content).length,
            updatedAt: entry.updatedAt,
          }))
          .sort((a, b) => {
            const sa = a.scope === "core" ? 0 : 1;
            const sb = b.scope === "core" ? 0 : 1;
            if (sa !== sb) return sa - sb;
            return a.path.localeCompare(b.path);
          });
        if (agent && !map.has("CLAUDE.md")) {
          files.unshift({
            path: "CLAUDE.md",
            scope: "core",
            size: 0,
            updatedAt: 0,
            missing: true,
          });
        }
        const coreSize = files
          .filter((f) => f.scope === "core")
          .reduce((sum, f) => sum + f.size, 0);
        return { files, coreSize };
      }

      case "memory.read": {
        const path = String(p.path ?? "");
        const agent =
          typeof p.agent === "string" && p.agent ? p.agent : undefined;
        if (agent) {
          if (!this.pals.some((x) => x.id === agent)) {
            throw new Error("找不到这个 agent");
          }
          const entry = this.agentMemory.get(agent)?.get(path);
          if (entry) return { content: entry.content, updatedAt: entry.updatedAt };
          if (path === "CLAUDE.md") return { content: "", updatedAt: 0 };
          throw new Error("没有这个记忆文件");
        }
        const entry = this.assistantMemory.get(path);
        if (!entry) throw new Error("没有这个记忆文件");
        return { content: entry.content, updatedAt: entry.updatedAt };
      }

      case "memory.write": {
        const path = String(p.path ?? "");
        const content = String(p.content ?? "");
        const agent =
          typeof p.agent === "string" && p.agent ? p.agent : undefined;
        const baseUpdatedAt =
          typeof p.baseUpdatedAt === "number" ? p.baseUpdatedAt : undefined;
        if (agent && !this.pals.some((x) => x.id === agent)) {
          throw new Error("找不到这个 agent");
        }
        const targetMap = agent
          ? (() => {
              let m = this.agentMemory.get(agent);
              if (!m) {
                m = new Map();
                this.agentMemory.set(agent, m);
              }
              return m;
            })()
          : this.assistantMemory;
        const current = targetMap.get(path);
        if (
          baseUpdatedAt !== undefined &&
          current &&
          current.updatedAt > baseUpdatedAt
        ) {
          throw new Error(
            agent
              ? "这个文件刚被修改过，请重新加载再保存"
              : "这个文件刚被助理改过，请重新加载再保存",
          );
        }
        const scope: "core" | "auto" =
          current?.scope ?? (path.startsWith("memory/") ? "auto" : "core");
        const updatedAt = Math.max(nowMs(), (current?.updatedAt ?? 0) + 1);
        targetMap.set(path, { scope, content, updatedAt });
        return { ok: true, updatedAt };
      }

      case "pals.seen": {
        const id = String(p.id ?? "");
        const pal = this.pals.find((x) => x.id === id);
        if (!pal) throw new Error("找不到这个 agent");
        pal.seenAt = Math.max(nowMs(), pal.finishedAt ?? 0);
        if (pal.attention === "done") pal.attention = "idle";
        this.emitPals();
        return { pal };
      }

      case "pals.end": {
        const id = String(p.id ?? "");
        const idx = this.pals.findIndex((x) => x.id === id);
        if (idx < 0) throw new Error("找不到这个 agent");
        const [pal] = this.pals.splice(idx, 1);
        const item: EarlierItem = {
          kind: "ended",
          key: `ended:${pal.sessionId}`,
          sessionId: pal.sessionId,
          name: pal.name,
          cwd: pal.cwd,
          at: nowMs(),
          workspaceId: pal.workspaceId,
        };
        this.earlierItems.unshift(item);
        this.sessionOrder = this.sessionOrder.filter((sid) => sid !== id);
        if (pal.workspaceId) {
          const ws = this.workspaces.find((w) => w.id === pal.workspaceId);
          if (ws) {
            ws.memberIds = ws.memberIds.filter((mid) => mid !== id);
            ws.layout = ws.layout ? LayoutTree.remove(id, ws.layout) : null;
            ws.updatedAt = nowMs();
          }
        }
        this.emitWorkspaces();
        this.emitPals();
        return { earlier: item };
      }

      case "pals.earlier": {
        const query = String(p.query ?? "").trim().toLowerCase();
        const items = query
          ? this.earlierItems.filter(
              (item) =>
                item.name.toLowerCase().includes(query) ||
                item.cwd.toLowerCase().includes(query),
            )
          : [...this.earlierItems];
        return { items };
      }

      case "pals.resume": {
        const key = String(p.key ?? "");
        const idx = this.earlierItems.findIndex(
          (e) => e.key === key || e.sessionId === p.sessionId,
        );
        if (idx < 0) throw new Error("这一项已经不在了");
        const [item] = this.earlierItems.splice(idx, 1);
        const id = this.nextId("pal");
        const pal: Pal = {
          id,
          name: item.name,
          cwd: item.cwd,
          sessionId: item.sessionId,
          status: "idle",
          lastLine: "已从归档中恢复。",
          pending: 0,
          model: "claude-sonnet-4-6",
          effort: "medium",
          permissionMode: "auto",
          createdBy: "owner",
          updatedAt: nowMs(),
          attention: "idle",
          contextPct: 18,
          tasksRunning: 0,
          folded: false,
        };
        this.pals.unshift(pal);
        this.palLogs.set(id, [
          {
            seq: 1,
            id: `${id}-1`,
            role: "system",
            kind: "notice",
            text: `已恢复「${item.name}」。`,
            channel: "system",
            ts: nowMs(),
            pal: id,
          },
        ]);
        this.palTasks.set(id, { running: [], past: [] });
        this.sessionOrder.unshift(id);
        this.emitWorkspaces();
        this.emitPals();
        return { pal };
      }

      case "workspaces.list":
        return { workspaces: this.workspaces, sessionOrder: this.sessionOrder };

      case "workspaces.create": {
        const name = String(p.name ?? "").trim();
        const memberIds = Array.isArray(p.memberIds)
          ? p.memberIds.map(String)
          : [];
        const ws: Workspace = {
          id: this.nextId("ws"),
          name,
          memberIds,
          layout:
            memberIds.length > 0 ? LayoutTree.tiledPreset(memberIds) : null,
          createdAt: nowMs(),
          updatedAt: nowMs(),
        };
        this.workspaces.push(ws);
        for (const mid of memberIds) {
          const pal = this.pals.find((x) => x.id === mid);
          if (pal) pal.workspaceId = ws.id;
        }
        this.sessionOrder = this.sessionOrder.filter(
          (id) => !memberIds.includes(id),
        );
        this.emitWorkspaces();
        this.emitPals();
        return { workspace: ws };
      }

      case "workspaces.update": {
        const id = String(p.id ?? "");
        const ws = this.workspaces.find((w) => w.id === id);
        if (!ws) throw new Error("找不到这个工作区");
        if (typeof p.name === "string") ws.name = p.name.trim();
        if (Array.isArray(p.memberIds)) {
          ws.memberIds = p.memberIds.map(String);
        }
        if ("layout" in p) {
          ws.layout = (p.layout as LayoutNode | null) ?? null;
        }
        ws.updatedAt = nowMs();
        this.emitWorkspaces();
        return { workspace: ws };
      }

      case "workspaces.move": {
        const palId = String(p.palId ?? p.sessionId ?? "");
        const targetWs =
          typeof p.workspaceId === "string" && p.workspaceId
            ? p.workspaceId
            : undefined;
        const pal = this.pals.find((x) => x.id === palId);
        if (!pal) throw new Error("找不到这个 agent");
        if (pal.workspaceId) {
          const prev = this.workspaces.find((w) => w.id === pal.workspaceId);
          if (prev) {
            prev.memberIds = prev.memberIds.filter((m) => m !== palId);
            prev.layout = prev.layout ? LayoutTree.remove(palId, prev.layout) : null;
            prev.updatedAt = nowMs();
          }
        }
        pal.workspaceId = targetWs;
        if (targetWs) {
          const next = this.workspaces.find((w) => w.id === targetWs);
          if (next && !next.memberIds.includes(palId)) {
            next.memberIds.push(palId);
            next.layout = next.layout
              ? LayoutTree.insert(palId, next.layout)
              : LayoutTree.single(palId);
            next.updatedAt = nowMs();
          }
          this.sessionOrder = this.sessionOrder.filter((id) => id !== palId);
        } else if (!this.sessionOrder.includes(palId)) {
          this.sessionOrder.unshift(palId);
        }
        this.emitWorkspaces();
        this.emitPals();
        return { workspaces: this.workspaces, sessionOrder: this.sessionOrder };
      }

      case "workspaces.delete": {
        const id = String(p.id ?? "");
        const idx = this.workspaces.findIndex((w) => w.id === id);
        if (idx < 0) throw new Error("找不到这个工作区");
        const [ws] = this.workspaces.splice(idx, 1);
        for (const mid of ws.memberIds) {
          const pal = this.pals.find((x) => x.id === mid);
          if (pal && pal.workspaceId === id) {
            pal.workspaceId = undefined;
            if (!this.sessionOrder.includes(mid)) {
              this.sessionOrder.push(mid);
            }
          }
        }
        this.emitWorkspaces();
        this.emitPals();
        return { ok: true };
      }

      case "workbench.order.set": {
        const kind = p.kind;
        if ((kind !== "sessions" && kind !== "workspaces") || !Array.isArray(p.ids)) {
          throw new Error("排序参数不正确");
        }
        const ids = p.ids.map(String);
        if (kind === "sessions") {
          const known = new Set(this.sessionOrder);
          const next = ids.filter((id) => known.has(id));
          for (const id of this.sessionOrder) {
            if (!next.includes(id)) next.push(id);
          }
          this.sessionOrder = next;
        } else {
          const rank = new Map(ids.map((id, i) => [id, i]));
          this.workspaces = [...this.workspaces].sort(
            (a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999),
          );
        }
        this.emitWorkspaces();
        return {
          sessionOrder: this.sessionOrder,
          workspaceOrder: this.workspaces.map((w) => w.id),
        };
      }

      case "workbench.tabs.get": {
        if (typeof p.key === "string" && p.key) {
          const key = p.key;
          const state =
            this.tabStates.get(key) ?? {
              tabs: [
                { kind: "pending" },
                { kind: "library" },
                { kind: "backlog" },
                { kind: "files" },
              ],
              active: 0,
              open: true,
              updatedAt: nowMs(),
            };
          return { ...state, states: { [key]: state } };
        }
        return { states: Object.fromEntries(this.tabStates.entries()) };
      }

      case "workbench.tabs.set": {
        const key = String(p.key ?? "palo");
        const state: TabsState = {
          tabs: Array.isArray(p.tabs) ? (p.tabs as PaneTab[]) : [],
          active: typeof p.active === "number" ? p.active : 0,
          open: p.open !== false,
          updatedAt: Math.max(nowMs(), (this.tabStates.get(key)?.updatedAt ?? 0) + 1),
        };
        this.tabStates.set(key, state);
        this.emit("workbench.updated", { key, state });
        return { ...state, state };
      }

      case "pending.list":
        return { items: this.pendingItems };

      case "pending.answer": {
        const id = String(p.id ?? "");
        const answer = String(p.answer ?? "").trim();
        const item = this.pendingItems.find((i) => i.id === id);
        if (!item) throw new Error("找不到这一项");
        if (item.approvalId) {
          const allow = answer === "允许" || answer === "allow";
          await this.dispatch("approval.answer", { id: item.approvalId, allow });
        } else if (item.questionId) {
          const q = this.questions.find((x) => x.id === item.questionId);
          const qText = q?.items[0]?.question ?? "";
          await this.dispatch("question.answer", {
            id: item.questionId,
            answers: { [qText]: answer },
          });
        } else if (item.link?.kind === "proposal") {
          const action =
            answer === "开吧" || answer === "create" ? "create" : "discard";
          await this.dispatch("helper.decide", {
            proposalId: item.link.id,
            action,
          });
        } else {
          item.status = "done";
          item.conclusion = answer || "已处理";
          item.resolvedAt = nowMs();
          this.emitPending();
        }
        return { item };
      }

      case "task.get": {
        const id = String(p.id ?? "");
        const task = this.tasks.find((t) => t.id === id);
        if (!task) throw new Error("找不到这个任务");
        return { task, activity: this.taskActivities.get(id) ?? [] };
      }

      case "task.stop": {
        const id = String(p.id ?? "");
        const task = this.tasks.find((t) => t.id === id);
        if (!task) throw new Error("找不到这个任务");
        task.status = "stopped";
        task.updatedAt = nowMs();
        this.emit("task.updated", task);
        return { ok: true };
      }

      case "pending.update": {
        const id = String(p.id ?? "");
        const action = String(p.action ?? "");
        const item = this.pendingItems.find((i) => i.id === id);
        if (!item) throw new Error("找不到这一项");
        if (action === "ignore") {
          item.status = "ignored";
          item.resolvedAt = nowMs();
        } else if (action === "snooze") {
          item.status = "snoozed";
          item.resolvedAt = nowMs();
        } else if (action === "later") {
          const targetPalId = item.pal ?? item.source.id;
          const pal = targetPalId
            ? this.pals.find((x) => x.id === targetPalId)
            : undefined;
          const folder = pal?.cwd ?? ASSISTANT_FOLDER;
          await this.dispatch("backlog.add", {
            folder,
            text: item.title,
            note: item.context,
          });
          item.status = "done";
          item.conclusion = "已转入待办";
          item.resolvedAt = nowMs();
        } else if (action === "reopen") {
          item.status = "open";
          item.resolvedAt = undefined;
          item.conclusion = undefined;
        }
        this.emitPending();
        return { item };
      }

      case "approval.answer": {
        const id = String(p.id ?? "");
        const allow = Boolean(p.allow);
        const remember = Boolean(p.remember);
        const note =
          typeof p.note === "string" && p.note.trim() ? p.note.trim() : undefined;
        const approval = this.approvals.find((a) => a.id === id);
        if (!approval) throw new Error("找不到这个授权请求");
        approval.status = allow ? "allowed" : "denied";
        approval.remembered = allow ? remember : false;
        if (note) approval.note = note;
        approval.decidedAt = nowMs();
        approval.decidedBy = "app";
        this.emit("approval.updated", approval);
        const pendingItem = this.pendingItems.find((i) => i.approvalId === id);
        if (pendingItem) {
          pendingItem.status = "done";
          const base = allow
            ? remember
              ? "已允许（同类放行）"
              : "已允许"
            : "已拒绝";
          pendingItem.conclusion = note ? `${base}：${note}` : base;
          pendingItem.resolvedAt = nowMs();
          this.emitPending();
        }
        if (approval.source?.kind === "pal") {
          const pal = this.pals.find((x) => x.id === approval.source?.id);
          if (pal) {
            pal.pending = Math.max(0, pal.pending - 1);
            pal.status = "idle";
            pal.attention = "done";
            pal.lastLine = allow
              ? "命令已允许执行，构建与测试全部通过。"
              : "已按你的决定跳过这次命令。";
            pal.updatedAt = nowMs();
            this.emitPals();
            this.streamReply({
              pal: pal.id,
              replyText: allow
                ? "已运行构建和 `tests/list-page.spec.ts`，全部通过，没有报错。"
                : note
                  ? `好的，暂不执行这条命令（附言：${note}）。`
                  : "好的，先不执行这条命令，等你告诉我下一步。",
            });
          }
        }
        return { status: approval.status };
      }

      case "question.answer": {
        const id = String(p.id ?? "");
        const rawAnswers =
          p.answers && typeof p.answers === "object"
            ? (p.answers as Record<string, unknown>)
            : {};
        const answers = Object.fromEntries(
          Object.entries(rawAnswers).map(([k, v]) => [k, String(v ?? "")]),
        );
        const skipped = Array.isArray(p.skipped)
          ? p.skipped.map(String).filter(Boolean)
          : undefined;
        const q = this.questions.find((x) => x.id === id);
        if (!q) throw new Error("找不到这个问题");
        q.status = "answered";
        q.answers = answers;
        q.skipped = skipped && skipped.length > 0 ? skipped : undefined;
        q.answeredAt = nowMs();
        q.answeredBy = "app";
        this.emit("question.updated", q);
        const nonEmpty = Object.values(answers).filter((v) => v.trim().length > 0);
        const summary = nonEmpty.length > 0 ? nonEmpty.join("；") : "已跳过";
        const pendingItem = this.pendingItems.find((i) => i.questionId === id);
        if (pendingItem) {
          pendingItem.status = "done";
          pendingItem.conclusion = summary;
          pendingItem.resolvedAt = nowMs();
          this.emitPending();
        }
        if (q.source?.kind === "pal") {
          const pal = this.pals.find((x) => x.id === q.source?.id);
          if (pal) {
            pal.pending = Math.max(0, pal.pending - 1);
            pal.status = "idle";
            pal.attention = "done";
            pal.updatedAt = nowMs();
            this.emitPals();
            this.streamReply({
              pal: pal.id,
              replyText:
                nonEmpty.length > 0
                  ? `收到，按「${summary}」来配置文章页。`
                  : "好的，这几个问题先跳过，我按默认方案继续。",
            });
          }
        }
        return { question: q };
      }

      case "helper.decide": {
        const proposalId = String(p.proposalId ?? "");
        const action = String(p.action ?? "");
        const msg = this.messages.find((m) => m.proposal?.id === proposalId);
        if (!msg || !msg.proposal) throw new Error("找不到这个提议");
        const isAdopt = msg.kind === "pal_adopt";
        if (isAdopt) {
          const prop = msg.proposal as PalAdoptProposal;
          if (action === "adopt" || action === "create") {
            prop.status = "adopted";
            const created = (await this.dispatch("pals.create", {
              name: prop.title,
              cwd: prop.cwd,
            })) as { pal: Pal };
            prop.palId = created.pal.id;
          } else {
            prop.status = "discarded";
          }
          this.emit("chat.message", msg);
          const pendingItem = this.pendingItems.find(
            (i) => i.link?.kind === "proposal" && i.link.id === proposalId,
          );
          if (pendingItem) {
            pendingItem.status = "done";
            pendingItem.conclusion =
              action === "adopt" || action === "create" ? "已接手" : "没接";
            pendingItem.resolvedAt = nowMs();
            this.emitPending();
          }
          return { proposal: prop };
        }
        const prop = msg.proposal as HelperProposal;
        if (action === "create") {
          prop.status = "created";
          const created = (await this.dispatch("pals.create", {
            name: prop.name,
            cwd: prop.cwd,
          })) as { pal: Pal };
          prop.palId = created.pal.id;
        } else {
          prop.status = "discarded";
        }
        this.emit("chat.message", msg);
        const pendingItem = this.pendingItems.find(
          (i) => i.link?.kind === "proposal" && i.link.id === proposalId,
        );
        if (pendingItem) {
          pendingItem.status = "done";
          pendingItem.conclusion = action === "create" ? "已创建" : "不用了";
          pendingItem.resolvedAt = nowMs();
          this.emitPending();
        }
        return { proposal: prop };
      }

      case "backlog.list": {
        const folder = this.backlogFolderFromParams(p);
        return { backlog: this.ensureBacklog(folder) };
      }

      case "backlog.add": {
        const folder = this.backlogFolderFromParams(p);
        const text = String(p.text ?? "").trim();
        if (!text) throw new Error("待办内容不能为空");
        const b = this.ensureBacklog(folder);
        const item: BacklogItem = {
          id: this.nextId("b"),
          text,
          note: typeof p.note === "string" && p.note.trim() ? p.note.trim() : undefined,
          state: "queued",
          addedAt: nowMs(),
        };
        if (p.top === true) {
          const doing = b.items.filter((i) => i.state === "doing");
          const rest = b.items.filter((i) => i.state !== "doing");
          b.items = [...doing, item, ...rest];
        } else {
          b.items = this.sortBacklogItems([...b.items, item]);
        }
        this.emitBacklog(b);
        return { item, backlog: b };
      }

      case "backlog.move": {
        const folder = this.backlogFolderFromParams(p);
        const id = String(p.id ?? "");
        const to = Number(p.to ?? 0);
        const b = this.ensureBacklog(folder);
        const targetIdx = b.items.findIndex((i) => i.id === id);
        if (targetIdx >= 0) {
          const [item] = b.items.splice(targetIdx, 1);
          if (item.state !== "queued") {
            if (item.state === "doing") {
              delete item.pal;
              delete item.palName;
            }
            item.state = "queued";
            delete item.doneAt;
          }
          const doing = b.items.filter((i) => i.state === "doing");
          const queued = b.items.filter((i) => i.state === "queued");
          const done = b.items.filter((i) => i.state === "done");
          const at = Math.max(
            0,
            Math.min(Number.isFinite(to) ? Math.floor(to) : queued.length, queued.length),
          );
          queued.splice(at, 0, item);
          b.items = [...doing, ...queued, ...done];
          this.emitBacklog(b);
        }
        return { backlog: b };
      }

      case "backlog.start": {
        const folder = this.backlogFolderFromParams(p);
        const id = String(p.id ?? "");
        const b = this.ensureBacklog(folder);
        const item = b.items.find((i) => i.id === id);
        if (!item) throw new Error("找不到这条待办");
        item.state = "doing";
        const agentId = typeof p.agent === "string" ? p.agent : undefined;
        const pal = agentId
          ? this.pals.find((x) => x.id === agentId)
          : this.pals.find((x) => x.cwd === folder);
        if (pal) {
          item.pal = pal.id;
          item.palName = pal.name;
        }
        b.items = this.sortBacklogItems(b.items);
        this.emitBacklog(b);
        return { backlog: b };
      }

      case "backlog.done": {
        const folder = this.backlogFolderFromParams(p);
        const id = String(p.id ?? "");
        const markDone = p.done !== false;
        const b = this.ensureBacklog(folder);
        const targetIdx = b.items.findIndex((i) => i.id === id);
        if (targetIdx < 0) throw new Error("找不到这条待办");
        const [item] = b.items.splice(targetIdx, 1);
        const doing = b.items.filter((i) => i.state === "doing");
        const queued = b.items.filter((i) => i.state === "queued");
        const done = b.items.filter((i) => i.state === "done");
        if (markDone) {
          item.state = "done";
          item.doneAt = nowMs();
          done.push(item);
        } else {
          item.state = "queued";
          delete item.doneAt;
          delete item.pal;
          delete item.palName;
          queued.unshift(item);
        }
        b.items = [...doing, ...queued, ...done];
        this.emitBacklog(b);
        return { backlog: b };
      }

      case "backlog.remove": {
        const folder = this.backlogFolderFromParams(p);
        const id = String(p.id ?? "");
        const b = this.ensureBacklog(folder);
        b.items = b.items.filter((i) => i.id !== id);
        this.emitBacklog(b);
        return { backlog: b };
      }

      case "backlog.update": {
        const folder = this.backlogFolderFromParams(p);
        const id = String(p.id ?? "");
        const b = this.ensureBacklog(folder);
        const item = b.items.find((i) => i.id === id);
        if (!item) throw new Error("找不到这条待办");
        if (typeof p.text === "string") {
          const text = p.text.trim();
          if (!text) throw new Error("待办内容不能为空");
          item.text = text;
        }
        if (typeof p.note === "string") {
          const note = p.note.trim();
          if (note) item.note = note;
          else delete item.note;
        }
        this.emitBacklog(b);
        return { item: { ...item }, backlog: b };
      }

      case "backlog.assign": {
        const folder = this.backlogFolderFromParams(p);
        const id = String(p.id ?? "");
        const agent = typeof p.agent === "string" && p.agent ? p.agent : null;
        const b = this.ensureBacklog(folder);
        const item = b.items.find((i) => i.id === id);
        if (!item) throw new Error("找不到这条待办");
        if (agent) {
          const pal = this.pals.find((x) => x.id === agent);
          item.pal = agent;
          if (pal) item.palName = pal.name;
          else delete item.palName;
        } else {
          delete item.pal;
          delete item.palName;
        }
        this.emitBacklog(b);
        return { backlog: b };
      }

      case "backlog.restore": {
        const folder = this.backlogFolderFromParams(p);
        const raw = p.item as BacklogItem | undefined;
        const to = Number(p.to ?? 0);
        if (!raw || !raw.id || !raw.text) throw new Error("无法恢复这条待办");
        const b = this.ensureBacklog(folder);
        if (b.items.some((i) => i.id === raw.id)) return { backlog: b };
        const stateItems = b.items.filter((i) => i.state === raw.state);
        const clamped = Math.max(0, Math.min(Number.isFinite(to) ? Math.floor(to) : stateItems.length, stateItems.length));
        const anchor = stateItems[clamped];
        if (anchor) {
          const idx = b.items.indexOf(anchor);
          b.items.splice(idx, 0, { ...raw });
        } else {
          b.items.push({ ...raw });
        }
        b.items = this.sortBacklogItems(b.items);
        this.emitBacklog(b);
        return { backlog: b };
      }

      case "artifact.list":
        return { artifacts: this.artifacts };

      case "artifact.read": {
        const id = String(p.id ?? "");
        const art = this.artifacts.find((a) => a.id === id);
        const entry = this.artifactContents.get(id);
        if (!art || !entry) throw new Error("找不到这个成果");
        return {
          content: entry.content,
          mediaType: entry.mediaType,
          size: entry.content.length,
          offset: 0,
          eof: true,
          path: art.mainFile,
        };
      }

      case "artifact.pin": {
        const id = String(p.id ?? "");
        const art = this.artifacts.find((a) => a.id === id);
        if (!art) throw new Error("找不到这个成果");
        art.pinned = Boolean(p.pinned);
        this.emit("artifact.updated", art);
        return { artifact: art };
      }

      case "artifact.keep": {
        const fullPath = String(p.path ?? "").trim();
        if (!fullPath.startsWith("/")) throw new Error("文件路径无效");
        let foundFile: VirtualFile | undefined;
        let relName = basename(fullPath);
        for (const [root, map] of this.virtualFiles.entries()) {
          if (fullPath.startsWith(`${root}/`)) {
            const rel = fullPath.slice(root.length + 1);
            const f = map.get(rel);
            if (f) {
              foundFile = f;
              relName = basename(rel);
              break;
            }
          }
        }
        if (!foundFile) throw new Error("找不到要留存的文件");
        const existing = this.artifacts.find((a) => a.path === fullPath);
        const title =
          (typeof p.title === "string" && p.title.trim()) ||
          existing?.title ||
          relName;
        const source =
          (typeof p.source === "string" && p.source.trim()) ||
          existing?.source ||
          "palo";
        const ext = relName.split(".").pop()?.toLowerCase() ?? "";
        const type =
          ext === "md" || ext === "markdown"
            ? "markdown"
            : ext === "html" || ext === "htm"
              ? "page"
              : ext === "svg"
                ? "image"
                : "file";
        if (existing) {
          existing.title = title;
          existing.source = source;
          existing.updatedAt = nowMs();
          this.artifactContents.set(existing.id, {
            content: foundFile.content,
            mediaType: foundFile.mediaType,
          });
          this.emit("artifact.updated", existing);
          return { artifact: existing };
        }
        const id = this.nextId("art");
        const folder = source === "palo" ? "设计" : this.pals.find((x) => x.id === source)?.name ?? "留存";
        const artifact: Artifact = {
          id,
          title,
          type,
          mainFile: relName,
          pinned: false,
          folder,
          source,
          updatedAt: nowMs(),
          files: [{ path: relName, size: foundFile.content.length }],
          path: fullPath,
          view: type === "page" ? "page" : "file",
        };
        this.artifacts.unshift(artifact);
        this.artifactContents.set(id, {
          content: foundFile.content,
          mediaType: foundFile.mediaType,
        });
        this.emit("artifact.updated", artifact);
        return { artifact };
      }

      case "artifact.remove": {
        const id = String(p.id ?? "");
        const prevLen = this.artifacts.length;
        this.artifacts = this.artifacts.filter((a) => a.id !== id);
        if (this.artifacts.length === prevLen) throw new Error("找不到这个成果");
        this.artifactContents.delete(id);
        this.emit("artifact.removed", { id });
        return { ok: true };
      }

      case "files.list": {
        const root = this.scopeRoot(p.scope as FileScope | undefined);
        const relDir = String(p.path ?? "").replace(/^\/+|\/+$/g, "");
        const map = this.virtualFiles.get(root) ?? new Map<string, VirtualFile>();
        const prefix = relDir ? `${relDir}/` : "";
        const entriesMap = new Map<string, FileEntry>();

        for (const [filePath, meta] of map.entries()) {
          if (prefix && !filePath.startsWith(prefix)) continue;
          const rest = prefix ? filePath.slice(prefix.length) : filePath;
          const slashIdx = rest.indexOf("/");
          if (slashIdx >= 0) {
            const dirName = rest.slice(0, slashIdx);
            if (!entriesMap.has(dirName)) {
              entriesMap.set(dirName, {
                name: dirName,
                kind: "dir",
                size: 0,
                mtime: meta.mtime,
              });
            }
          } else {
            entriesMap.set(rest, {
              name: rest,
              kind: "file",
              size: meta.content.length,
              mtime: meta.mtime,
            });
          }
        }

        const entries = Array.from(entriesMap.values()).sort((a, b) => {
          if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
          return a.name.localeCompare(b.name, "zh-CN");
        });
        return { root, path: relDir, entries };
      }

      case "files.read": {
        const root = this.scopeRoot(p.scope as FileScope | undefined);
        const relPath = String(p.path ?? "").replace(/^\/+/, "");
        const map = this.virtualFiles.get(root) ?? new Map<string, VirtualFile>();
        const file = map.get(relPath);
        if (!file) throw new Error(`找不到文件：${relPath}`);
        return {
          path: relPath,
          content: file.content,
          size: file.content.length,
          mediaType: file.mediaType,
          version: String(file.mtime),
          truncated: false,
          binary: false,
        };
      }

      case "files.write": {
        const scope = p.scope as FileScope | undefined;
        const root = this.scopeRoot(scope);
        const relPath = String(p.path ?? "").replace(/^\/+/, "");
        const content = String(p.content ?? "");
        const baseVersion = typeof p.baseVersion === "string" ? p.baseVersion : "";
        const map = this.virtualFiles.get(root) ?? new Map<string, VirtualFile>();
        const file = map.get(relPath);
        if (!file) throw new Error(`找不到文件：${relPath}`);
        if (baseVersion && String(file.mtime) !== baseVersion) {
          throw new Error("文件已被外部修改，请重新加载再保存");
        }
        const mtime = Math.max(nowMs(), file.mtime + 1);
        file.content = content;
        file.mtime = mtime;
        map.set(relPath, file);
        this.virtualFiles.set(root, map);
        const wKey = this.watchKeyOf(root, relPath);
        const w = this.fileWatches.get(wKey);
        if (w) {
          this.emit("files.changed", {
            scope: w.scope,
            path: w.path,
            size: content.length,
            mtime,
          });
        }
        return {
          version: String(mtime),
          size: content.length,
          mtime,
        };
      }

      case "files.watch": {
        const scope = (p.scope as FileScope | undefined) ?? { kind: "palo" };
        const root = this.scopeRoot(scope);
        const relPath = String(p.path ?? "").replace(/^\/+/, "");
        const map = this.virtualFiles.get(root) ?? new Map<string, VirtualFile>();
        const file = map.get(relPath);
        if (!file) throw new Error(`找不到文件：${relPath}`);
        this.fileWatches.set(this.watchKeyOf(root, relPath), {
          scope,
          path: relPath,
          root,
        });
        return {
          size: file.content.length,
          mtime: file.mtime,
          lease: 60_000,
        };
      }

      case "files.unwatch": {
        const scope = p.scope as FileScope | undefined;
        const root = this.scopeRoot(scope);
        const relPath = String(p.path ?? "").replace(/^\/+/, "");
        this.fileWatches.delete(this.watchKeyOf(root, relPath));
        return { ok: true };
      }

      case "files.search": {
        const root = this.scopeRoot(p.scope as FileScope | undefined);
        const query = String(p.query ?? "").trim().toLowerCase();
        const limit = typeof p.limit === "number" ? p.limit : 50;
        const map = this.virtualFiles.get(root) ?? new Map<string, VirtualFile>();
        const hits: FileSearchHit[] = [];
        for (const [filePath, meta] of map.entries()) {
          if (
            !query ||
            filePath.toLowerCase().includes(query) ||
            meta.content.toLowerCase().includes(query)
          ) {
            hits.push({
              path: filePath,
              name: basename(filePath),
              kind: "file",
              size: meta.content.length,
              mtime: meta.mtime,
            });
          }
          if (hits.length >= limit) break;
        }
        return { root, query, hits };
      }

      case "files.folders.list":
        return { folders: this.favoriteFolders };

      case "files.folders.browse": {
        const home = "/Users/demo";
        const rawPath =
          typeof p.path === "string" && p.path.trim() ? p.path.trim() : home;
        const normalized = rawPath.replace(/\/+$/, "") || "/";
        const showHidden = p.showHidden === true;
        if (!this.browseDirs.includes(normalized)) {
          throw new Error("找不到这个目录");
        }
        const prefix = `${normalized}/`;
        const childNames = new Set<string>();
        for (const dir of this.browseDirs) {
          if (!dir.startsWith(prefix)) continue;
          const rest = dir.slice(prefix.length);
          const seg = rest.split("/")[0];
          if (!seg) continue;
          if (!showHidden && seg.startsWith(".")) continue;
          childNames.add(seg);
        }
        const entries: FileEntry[] = [...childNames]
          .sort((a, b) => a.localeCompare(b, "zh-CN"))
          .map((name) => ({
            name,
            kind: "dir" as const,
            size: 0,
            mtime: nowMs() - 60_000,
          }));
        const parentIdx = normalized.lastIndexOf("/");
        const parent =
          normalized === "/"
            ? null
            : parentIdx > 0
              ? normalized.slice(0, parentIdx)
              : "/";
        const result: FolderBrowseResult = {
          path: normalized,
          parent,
          entries,
          truncated: false,
        };
        return result;
      }

      case "files.folders.add": {
        const rawPath = String(p.path ?? "").trim().replace(/\/+$/, "");
        if (!rawPath || !this.browseDirs.includes(rawPath)) {
          throw new Error("找不到这个目录");
        }
        const existing = this.favoriteFolders.find((f) => f.path === rawPath);
        if (existing) return { folder: existing };
        if (rawPath === "/" || rawPath === "/Users/demo" || rawPath.startsWith(ASSISTANT_FOLDER)) {
          throw new Error("这个目录不能添加为常用目录");
        }
        const folder: OwnerFolder = {
          id: this.nextId("fld"),
          path: rawPath,
          name: basename(rawPath) || rawPath,
          addedAt: nowMs(),
        };
        this.favoriteFolders = [...this.favoriteFolders, folder];
        return { folder };
      }

      case "files.folders.remove": {
        const id = String(p.id ?? "");
        this.favoriteFolders = this.favoriteFolders.filter((f) => f.id !== id);
        return { ok: true };
      }

      case "presence":
        return { ok: true };

      case "usage.get":
        return { usage: this.usage };

      case "device.list":
        return { devices: this.devices };

      case "device.remove": {
        const deviceId = String(p.deviceId ?? "");
        const target = this.devices.find((d) => d.deviceId === deviceId);
        if (!target) throw new Error("找不到这台设备");
        if (target.current) throw new Error("不能移除当前设备，请使用解除配对");
        this.devices = this.devices.filter((d) => d.deviceId !== deviceId);
        return { ok: true };
      }

      case "device.unpair":
        return { ok: true };

      case "pair.invite": {
        const code = String(Math.floor(100000 + Math.random() * 900000));
        const link = buildPairingLink(
          "https://relay.bentoai.dev",
          "pa-demo-macbook",
          code,
          this.demoIdentity.pub,
        );
        return { link, expiresAt: nowMs() + 5 * 60_000 };
      }

      case "auth.login.start": {
        if (this.authLoginTimer) clearTimeout(this.authLoginTimer);
        const startedAt = nowMs();
        const prevAuth = this.status.auth;
        this.status = {
          ...this.status,
          auth: {
            state: prevAuth?.state ?? "ok",
            ...(prevAuth?.since ? { since: prevAuth.since } : {}),
            ...(prevAuth?.signedOut ? { signedOut: prevAuth.signedOut } : {}),
            ...(prevAuth?.stopped ? { stopped: prevAuth.stopped } : {}),
            login: { state: "starting", startedAt },
          },
        };
        this.emit("status", this.status);
        this.authLoginTimer = setTimeout(() => {
          this.authLoginTimer = null;
          if (!this.status.auth?.login) return;
          this.status = {
            ...this.status,
            auth: {
              ...this.status.auth,
              login: {
                state: "waiting",
                startedAt,
                url: "https://claude.ai/oauth/authorize?demo=paloally",
              },
            },
          };
          this.emit("status", this.status);
        }, Math.round(280 / Math.max(this.speed, 0.1)));
        return { auth: this.status.auth };
      }

      case "auth.login.code": {
        const code = String(p.code ?? "").trim();
        if (!code) throw new Error("请先粘贴授权码");
        if (this.authLoginTimer) clearTimeout(this.authLoginTimer);
        const startedAt = this.status.auth?.login?.startedAt ?? nowMs();
        this.status = {
          ...this.status,
          auth: {
            ...(this.status.auth ?? { state: "ok" }),
            login: {
              state: "checking",
              startedAt,
              url: this.status.auth?.login?.url,
            },
          },
        };
        this.emit("status", this.status);
        this.authLoginTimer = setTimeout(() => {
          this.authLoginTimer = null;
          if (code.toLowerCase() === "invalid") {
            this.status = {
              ...this.status,
              auth: {
                ...(this.status.auth ?? { state: "expired" }),
                login: {
                  state: "invalid",
                  startedAt,
                  url: this.status.auth?.login?.url,
                },
              },
            };
            this.emit("status", this.status);
            return;
          }
          const next = { ...this.status };
          delete next.auth;
          this.status = next;
          this.emit("status", this.status);
          this.usage = {
            ...this.usage,
            state: "limits",
            at: nowMs(),
            stale: false,
            account: this.usage.account ?? { email: "demo@paloally.dev", plan: "max" },
          };
          this.emit("usage.updated", this.usage);
        }, Math.round(450 / Math.max(this.speed, 0.1)));
        return { auth: this.status.auth };
      }

      case "auth.login.cancel": {
        if (this.authLoginTimer) {
          clearTimeout(this.authLoginTimer);
          this.authLoginTimer = null;
        }
        if (this.status.auth) {
          if (this.status.auth.state === "ok") {
            const next = { ...this.status };
            delete next.auth;
            this.status = next;
          } else {
            const nextAuth = { ...this.status.auth };
            delete nextAuth.login;
            this.status = { ...this.status, auth: nextAuth };
          }
          this.emit("status", this.status);
        }
        return { auth: this.status.auth ?? null };
      }

      case "auth.logout": {
        if (this.authLoginTimer) {
          clearTimeout(this.authLoginTimer);
          this.authLoginTimer = null;
        }
        this.status = {
          ...this.status,
          auth: {
            state: "expired",
            signedOut: true,
            since: nowMs(),
            stopped: {
              assistant: true,
              agents: this.pals.slice(0, 2).map((pal) => ({ id: pal.id, name: pal.name })),
              schedules: this.watches.length,
            },
          },
        };
        this.emit("status", this.status);
        return { auth: this.status.auth };
      }

      case "host.update":
        return {
          status: "latest",
          current: this.status.version || "0.1.8",
          latest: this.status.version || "0.1.8",
          detail: "已经是最新版（演示主机）",
        };

      case "settings.update": {
        const patch =
          p.patch && typeof p.patch === "object"
            ? (p.patch as Partial<Settings>)
            : {};
        this.settings = { ...this.settings, ...patch };
        this.emit("settings.updated", this.settings);
        if (typeof patch.useCredit === "boolean") {
          this.usage = { ...this.usage, useCredit: patch.useCredit };
          this.emit("usage.updated", this.usage);
        }
        return { settings: this.settings };
      }

      default:
        throw new Error(`unknown method: ${method}`);
    }
  }
}
