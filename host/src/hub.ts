import { Allies, type AlliesDeps } from "./allies.ts";
import { PlanUsage } from "./planUsage.ts";
import { LimitWatch, type LimitDeps } from "./limitWatch.ts";
import { CreditGuard } from "./creditGuard.ts";
import { AuthWatch, type AuthDeps, type Missed } from "./auth.ts";
import { ApprovalManager } from "./approvals.ts";
import { ArtifactLibrary } from "./artifacts.ts";
import { Audit } from "./audit.ts";
import { Bus } from "./bus.ts";
import type { ClientConn, WechatChannel, WechatReplyTarget } from "./channels/types.ts";
import { ChatLog } from "./chat.ts";
import { type Config, type Paths, type Settings, VERSION, patchConfig, validateSettings } from "./config.ts";
import { Conversation } from "./conversation.ts";
import { activityThinking, approvalAnswerReply, limitName, questionLineHelp, statusReply, stopReply } from "./copy.ts";
import type { HarnessDriver, HarnessEvent, LoginAccount, ModelOption, SlashCommandInfo, ToolHandlers, HarnessCapabilities } from "./harness/types.ts";
import { HarnessInfo } from "./harnessInfo.ts";
import { MemoryView } from "./memory.ts";
import { checkModelChoice } from "./modelChoice.ts";
import { ProbeScheduler, type ProbeTrigger } from "./probe.ts";
import { QuestionManager, parseItems, parseTextAnswer, questionText } from "./questions.ts";
import { PendingStore, pendingLines } from "./pending.ts";
import { PendingLinks, linkAction } from "./pendingLinks.ts";
import { BacklogStore, backlogFolder } from "./backlog.ts";
import { Proactive } from "./proactive.ts";
import { Router, type Pusher } from "./router.ts";
import { RuntimeState } from "./runtime.ts";
import { localizeDefaultHome, setSoulName } from "./home.ts";
import { isLang, parseLocale, setLang, t, tIn, systemLanguage, type Lang } from "./i18n/index.ts";
import { makeShellTools, restText } from "./shellTools.ts";
import { TaskTracker } from "./tasks.ts";
import type { Attachment, AuthStatus, CardSource, Channel, ChatMessage, PairedDevice, PendingItem, PendingLink, PendingSource, Status, Task, UsageStatus, Watch, ReplyTo } from "./types.ts";
import { MediaStore } from "./media.ts";
import { briefTitle, ensureMorningBrief, isBriefTitle } from "./brief.ts";
import { HandoffTracker } from "./handoffs.ts";
import { claudeConfigDir } from "./harness/claude/paths.ts";
import { readRegistry } from "./harness/claude/registry.ts";
import { StallWatch, type StallWatchDeps, WATCHDOG_DEFAULTS, apiSockets, diagnoseInto } from "./stallWatch.ts";
import { PowerWatcher, type PowerReading, readPower } from "./power.ts";
import { Updater, type UpdaterDeps } from "./update.ts";
import { type Usage, UsageLedger } from "./usage.ts";
import { randomUUID } from "node:crypto";
import { ClaudeHarness } from "./harness/claude/index.ts";
import type { OwnHarness } from "./harness/own/base.ts";
import type { WentBack } from "./agent/session.ts";
import type { ForkSession } from "./harness/claude/rewind.ts";
import { appendJsonl, readJson, writeJson } from "./util.ts";
import { WatchStore } from "./watches.ts";
import { Sessions, type SessionsDeps } from "./sessions.ts";
import { PALO_NAME, Pals, type PalsDeps } from "./pals.ts";
import { Workbench } from "./workbench.ts";
import { FileBrowser } from "./files.ts";
import { FileWatches } from "./fileWatch.ts";
import { Presence } from "./presence.ts";


/** How often items past their time are put away (等你的事). */
const PENDING_SWEEP_MS = 5 * 60_000;
/** The assistant is told again what it still has on the owner's list, unchanged, after this long. */
const PENDING_NOTE_MS = 3600_000;
/** At most this many of them, the newest. */
const PENDING_NOTE_MAX = 12;
/** How long a pairing link from pair_link / pair.invite works (the relay's longest window). */
export const PAIR_INVITE_TTL_SEC = 300;

export interface HubDeps {
  paths: Paths;
  config: Config;
  driver: HarnessDriver;
  /** The other harnesses an agent may run on (Antigravity, DeepSeek Harness); none in tests unless given. */
  otherHarnesses?: OwnHarness[];
  pushers?: Pusher[];
  wechat?: WechatChannel | null;
  now?: () => number;
  log?: (s: string) => void;
  claudeDir?: string; // Claude Code's config dir (session registry, transcripts); tests point it elsewhere
  readPower?: () => PowerReading | null; // tests feed readings; default reads the OS
  updater?: Partial<UpdaterDeps>; // tests point the updater at a temp checkout
  allies?: Partial<AlliesDeps>; // tests connect hosts in memory and move the clock
  sessions?: Partial<SessionsDeps>; // tests fake the claude CLI, the clock and whether the owner is away
  pals?: Partial<PalsDeps>; // tests fake how Pals start, the registry and the timing
  stallWatch?: Partial<StallWatchDeps>; // tests drive the watchdog's clock and checks
  forkSession?: ForkSession; // tests copy sessions in their own Claude Code folder
  auth?: Partial<AuthDeps>; // tests fake the login process and Claude Code's answers
  limits?: Partial<LimitDeps>; // tests move the clock and the few seconds between those going on
}

// Hub assembles the assistant: the main conversation with the harness, the
// task projection, approval relay, probe, artifacts, memory, and the client
// channels. The work itself lives in the modules it wires together.
export class Hub {
  readonly bus = new Bus();
  readonly paths: Paths;
  config: Config;
  readonly audit: Audit;
  readonly chat: ChatLog;
  readonly tasks: TaskTracker;
  readonly approvals: ApprovalManager;
  readonly questions: QuestionManager;
  /** 等你的事: what the owner must decide (pending.ts). */
  readonly pending: PendingStore;
  private pendingTimer: ReturnType<typeof setInterval> | null = null;
  private pendingNoted = { ids: "", at: 0 };
  /** 待办: what the owner wants done later, one list per folder (backlog.ts). */
  readonly backlog: BacklogStore;
  readonly watches: WatchStore;
  readonly artifacts: ArtifactLibrary;
  readonly media: MediaStore;
  readonly memory: MemoryView;
  readonly router: Router;
  readonly probe: ProbeScheduler;
  readonly conversation: Conversation;
  readonly handoffs: HandoffTracker;
  readonly power: PowerWatcher;
  readonly updater: Updater;
  readonly allies: Allies;
  readonly sessions: Sessions;
  readonly pals: Pals;
  /** Workspaces and the right pane's tabs (docs/workbench-rpc.md §3). */
  readonly workbench: Workbench;
  /** Files on the computer, read-only (docs/files-prd.md). */
  readonly files: FileBrowser;
  /** Previews following their file on disk (`files.watch`). */
  readonly fileWatches: FileWatches;
  readonly stallWatch: StallWatch;
  /** Claude Code's login: noticed when it runs out, signed in again from the phone (auth.ts). */
  readonly auth: AuthWatch;
  /** How much of the plan of this computer's login is used. */
  readonly planUsage: PlanUsage;
  /** What a used-up limit stopped, to go on when it resets. */
  readonly limits: LimitWatch;
  readonly creditGuard: CreditGuard;
  private readonly info: HarnessInfo;
  private readonly proactive: Proactive;
  private readonly ledger: UsageLedger;
  private readonly runtime: RuntimeState;
  private readonly wechat: WechatChannel | null;
  private readonly log: (s: string) => void;
  private readonly claudeDir: string;
  /** The harness the assistant and every agent run on (Claude Code). */
  readonly harness: ClaudeHarness;
  /** The other harnesses agents may run on, by id (shown only where installed). */
  readonly others: Map<string, OwnHarness>;
  private readonly forkSession: ForkSession;
  private clients = new Map<string, { conn: ClientConn; off: () => void }>();
  /** Which connections' apps are in front right now: no pushes while one is (presence.ts). */
  private readonly presence: Presence;
  // questions sent to WeChat as text: the owner's next WeChat message answers them
  private wechatQuestions = new Set<string>();
  // set by the daemon: drops a paired device (its relay pairing)
  onUnpairDevice?: (deviceId: string) => void;
  /** The owner's paired devices, as the relay keeps them (set by the daemon when the relay is on). */
  devices?: {
    list: () => { deviceId: string; label: string; pairedAt: number; lastSeen?: number }[];
    remove: (deviceId: string) => boolean;
  };
  // set by the daemon: opens the relay's pairing window for one more of the
  // owner's devices (what `paloally pair` opens) and gives back its link
  openPairing?: (ttlSec: number) => Promise<{ code: string; ttl: number; link: string }>;
  /** Where the app may reach this computer without the relay (localTunnel.ts); set by the daemon. */
  directEndpoints?: () => { port: number; addrs: string[] } | null;

  constructor(deps: HubDeps) {
    this.paths = deps.paths;
    this.config = deps.config;
    this.wechat = deps.wechat ?? null;
    this.log = deps.log ?? ((s) => console.log(`[hub] ${s}`));
    setLang(this.language());
    this.runtime = new RuntimeState(this.paths.runtime);
    this.ledger = new UsageLedger(this.paths.usage, () => this.config.settings.timezone);

    this.audit = new Audit(this.paths.audit);
    this.files = new FileBrowser({ paths: this.paths, audit: this.audit, palCwd: (id) => this.pals?.list().find((p) => p.id === id)?.cwd, artifactFolder: (id) => this.artifacts?.folderOf(id) });
    this.fileWatches = new FileWatches({ files: this.files, bus: this.bus });
    this.chat = new ChatLog(this.paths.chat, this.bus);
    this.tasks = new TaskTracker(this.paths.tasks, this.paths.taskActivity, this.bus, (t, k) => this.proactive.onTaskTransition(t, k));
    this.watches = new WatchStore(this.paths.watches, this.bus);
    this.artifacts = new ArtifactLibrary(this.paths.artifacts, this.bus, `${this.paths.state}/artifacts.json`);
    this.media = new MediaStore(this.paths.media);
    const claudeDir = deps.sessions?.claudeDir ?? deps.claudeDir ?? claudeConfigDir();
    // The harness (Claude Code): its processes, its transcripts, its sessions and settings.
    this.harness = new ClaudeHarness({
      driver: deps.driver,
      configDir: claudeDir,
      forkSession: deps.forkSession ?? deps.pals?.forkSession,
      readMessages: deps.pals?.readMessages,
      recentSource: deps.pals?.recentSource,
      renameSession: deps.pals?.renameSession,
      registry: deps.pals?.registry,
    });
    this.others = new Map((deps.otherHarnesses ?? []).map((h) => [h.id, h]));
    this.memory = new MemoryView(this.paths.home, this.harness.memory.autoMemoryDir(this.paths.home));
    this.router = new Router(
      () => this.config.settings,
      deps.pushers ?? [],
      this.wechat,
      this.audit,
      deps.now,
      () => this.chat.lastUserActivity(),
    );
    this.router.onRunaway = (reason) => this.proactive?.onRunaway(reason);
    this.presence = new Presence(deps.now);
    this.router.ownerPresent = () => this.presence.present();
    let expiredNotice: ChatMessage | null = null;
    this.auth = new AuthWatch({
      path: `${this.paths.state}/auth.json`,
      scriptDir: this.paths.state,
      // Said once in the chat; pushed (and to WeChat) unless quiet hours hold it, then again after.
      notify: async () => {
        expiredNotice ??= this.chat.add({ role: "assistant", kind: "notice", text: t("auth.expired"), channel: "system", proactive: true });
        // Pushed even while the owner is in an app: nothing works until they sign in again.
        const r = await this.router.proactive(expiredNotice, { title: t("auth.expiredTitle"), whilePresent: true });
        return !r.suppressed;
      },
      recovered: (missed, how, since, signedOut) => {
        expiredNotice = null;
        void this.resumeAfterLogin(missed, how, since, signedOut).catch((e) => this.log(`resume after login failed: ${e}`));
      },
      changed: () => this.emitStatus(),
      audit: (type, data) => this.audit.log(type, data),
      log: (s) => this.log(s),
      stamp: () => this.harness.auth.stamp(),
      loggedIn: () => this.harness.auth.loggedIn(),
      // (A key or another provider set for the harness: Claude Code's own status can't tell.)
      noLogin: () => {
        const env = { ...process.env, ...(this.config.env ?? {}) };
        const keyed = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX"].some((k) => env[k]);
        return keyed ? Promise.resolve(false) : (this.harness.auth.noLogin?.() ?? Promise.resolve(false));
      },
      account: () => this.harness.auth.account(),
      logout: () => this.harness.auth.logout(),
      knownAccount: () => this.planUsage.status.account,
      signedIn: (o) => this.signedIn(o),
      spawnLogin: () => this.harness.auth.spawnLogin(this.paths.state),
      ...deps.auth,
    });
    this.planUsage = new PlanUsage({
      path: `${this.paths.state}/plan-usage.json`,
      ask: () => {
        // (no login: a process would say it has no plan; one from before a sign-in: the account it was)
        const proc = this.auth.expired || this.conversation.outdated ? null : this.conversation.process;
        return proc ? (proc.planReport?.() ?? Promise.resolve({ plan: "unsupported", limits: [] })) : undefined;
      },
      working: () => this.conversation.busy || !this.pals.quiet(),
      close: () => this.creditGuard.close,
      changed: () => {
        this.creditGuard.check();
        this.emitUsage();
      },
      log: (s) => this.log(s),
    });
    this.limits = new LimitWatch({
      path: `${this.paths.state}/limit.json`,
      ...(deps.now ? { now: deps.now } : {}),
      still: async (l) => (l.guard ? this.creditGuard.still(l) : this.planUsage.still(l)),
      blocked: () => this.auth.expired,
      canGoOn: (id) => this.pals.canGoOn(id),
      waiting: (id) => this.pals.get(id)?.status() === "waiting",
      resume: (m, since, guard) => this.resumeMissed(m, guard ? "credit" : "limit", since),
      changed: () => this.emitUsage(),
      audit: (type, data) => this.audit.log(type, data),
      log: (s) => this.log(s),
      ...deps.limits,
    });
    this.creditGuard = new CreditGuard({
      allowed: () => this.config.settings.useCredit,
      usage: () => this.planUsage.status,
      agents: () => (this.pals?.atWork() ?? []).map((p) => ({ id: p.id, name: p.rec.name, since: p.workingSince, owner: p.ownerTurn })),
      tell: (id, text) => this.pals.tell(id, text),
      hold: (a, l) => void this.limits.hit({ kind: "pal", ...a }, l, true),
      released: () => {
        this.limits.recheck(true);
        this.conversation.release();
      },
      windDown: (l) => t("credit.windDown", { name: limitName(l), used: l.used }),
      changed: () => this.emitUsage(),
      log: (s) => this.log(s),
    });
    this.pending = new PendingStore(this.paths.pending, this.bus, this.audit, () => this.config.settings.assistantName || PALO_NAME);
    this.backlog = new BacklogStore({
      dir: this.paths.backlog,
      bus: this.bus,
      audit: this.audit,
      assistantFolder: () => this.paths.home,
      palName: (id) => this.pals?.list().find((p) => p.id === id)?.name,
      now: deps.now,
    });
    this.approvals = new ApprovalManager(this.paths.approvals, this.bus, this.audit, {
      taskForToolUse: (id) => (id ? this.tasks.taskIdForToolUse(id) : undefined),
      onCreated: (a) => this.proactive.onApprovalCreated(a),
      timeoutMinutes: () => this.config.settings.approvalTimeoutMinutes,
    });
    this.questions = new QuestionManager(this.paths.questions, this.bus, this.audit, {
      taskForToolUse: (id) => (id ? this.tasks.taskIdForToolUse(id) : undefined),
      onCreated: (q) => {
        // Asked during a WeChat turn: the owner gets it there as numbered options.
        const target = this.conversation.wechatTarget();
        if (target && this.wechat) {
          this.wechatQuestions.add(q.id);
          void this.wechat.reply(target, questionText(q)).catch((e) => this.log(`wechat question failed: ${e}`));
        }
        this.proactive.onQuestionCreated(q, { sentToWechat: !!(target && this.wechat) });
      },
      timeoutMinutes: () => this.config.settings.approvalTimeoutMinutes,
      // Answered after its asker stopped waiting: told in words.
      lateAnswer: (q, text) => {
        if (q.source?.kind === "pal") void this.pals.tell(q.source.id, text).catch((e) => this.log(`late answer to ${q.source?.name}: ${e}`));
        else if (!q.source) this.conversation.enqueue({ text, origin: "system", proactive: true });
      },
    });
    this.info = new HarnessInfo(
      this.paths.state,
      this.bus,
      () => void this.conversation.ensureSession(),
      () => {}, // the process stays up once started (conversation.ts)
    );
    this.claudeDir = claudeDir;
    this.forkSession = this.harness.forkSession;
    this.conversation = new Conversation({
      paths: this.paths,
      config: () => this.config,
      driver: deps.driver,
      harness: this.harness,
      runtime: this.runtime,
      chat: this.chat,
      tasks: this.tasks,
      approvals: this.approvals,
      questions: this.questions,
      router: this.router,
      wechat: this.wechat,
      audit: this.audit,
      usage: this.ledger,
      tools: () => this.toolHandlers(),
      mcpServers: () => this.extraMcpServers(),
      onEvent: (e) => this.onHarnessEvent(e),
      onCommands: (c) => this.info.saveCommands(c),
      onModels: (m) => {
        const before = JSON.stringify(this.info.models());
        this.info.saveModels(m);
        this.planUsage.processUp();
        // The app's descriptor follows (old apps ignore the event).
        if (JSON.stringify(m) !== before) this.bus.emit("harness.updated", { id: this.harness.id, capabilities: this.harness.capabilities(m) });
      },
      onTerminalCommands: (n) => this.info.setTerminalCommands(n),
      statusChanged: () => this.emitStatus(),
      // Pals reach the assistant (and it them) by this name with SendMessage.
      peerName: () => PALO_NAME,
      pid: () => {
        const sid = this.runtime.data.sessionId;
        if (!sid) return undefined;
        try {
          return readRegistry(`${claudeDir}/sessions`).find((e) => e.sessionId === sid)?.pid;
        } catch {
          return undefined;
        }
      },
      handoffsInFlight: () => this.handoffs.inFlight(),
      onGoalResult: (id, text) => {
        const w = this.watches.get(id);
        // The assistant may have set a better line itself during this run.
        if (!w || (w.progressAt && Date.now() - w.progressAt < 10 * 60_000)) return;
        this.watches.progress(id, text);
      },
      metric: (m) => this.metric(m),
      onAuth: (failed) => (failed ? this.auth.failed({ kind: "palo", ...failed }) : this.auth.worked()),
      limits: {
        heard: () => this.planUsage.heard(),
        failed: (f, l) => {
          this.planUsage.usedUp(l);
          return this.limits.hit({ kind: "palo", ...f }, l);
        },
        settled: () => this.limits.settled("palo"),
      },
      deferQuestion: (input) => this.deferQuestion(input),
      log: this.log,
    });
    this.handoffs = new HandoffTracker({
      path: this.paths.handoffs,
      tasks: this.tasks,
      bus: this.bus,
      agent: (key) => this.pals.get(key)?.toWire(),
      waitsFor: (pal) => {
        const mine = (x: { source?: CardSource }) => x.source?.kind === "pal" && x.source.id === pal;
        return this.questions.listPending().find(mine)?.items[0]?.question ?? this.approvals.listPending().find(mine)?.title;
      },
      notify: (taskId, title, body) => {
        const msg = this.chat.add({ role: "assistant", kind: "task", text: body, channel: "system", taskId, proactive: true });
        void this.router.proactive(msg, { title });
      },
      // (What it says about an agent's palo_send is a turn of the host's: channel "system".)
      assistantSpokeAt: () => {
        for (const m of this.chat.recent(50).reverse()) {
          if (m.role === "assistant" && m.kind === "text" && !m.pal) return m.ts;
        }
        return 0;
      },
      audit: this.audit,
    });
    this.power = new PowerWatcher({
      path: this.paths.power,
      read: deps.readPower ?? readPower,
      enabled: () => this.config.power.alerts,
      alert: (text, urgent) => {
        const msg = this.chat.add({ role: "assistant", kind: "text", text, channel: "system", proactive: true });
        void this.router.proactive(msg, { urgent });
      },
      note: (text) => this.chat.add({ role: "system", kind: "notice", text, channel: "system" }),
      audit: (type, data) => this.audit.log(type, data),
      log: (s) => this.log(s),
    });
    // Following official releases: switch at a clean break, never mid-work.
    this.updater = new Updater({
      statePath: this.paths.update,
      stagingRoot: this.paths.updateStaging,
      config: () => this.config.update,
      cleanBreak: () => this.conversation.cleanBreak(),
      quiet: () => this.quietForRestart(),
      audit: (type, data) => this.audit.log(type, data),
      exit: () => setTimeout(() => process.exit(0), 300),
      log: (s) => this.log(s),
      ...deps.updater,
    });
    this.proactive = new Proactive({
      chat: this.chat,
      router: this.router,
      audit: this.audit,
      runtime: this.runtime,
      settings: () => this.config.settings,
      enqueue: (t) => this.conversation.enqueue(t),
      hasQueued: (p) => this.conversation.hasQueued(p),
      metric: (m) => this.metric(m),
      // A brief mentions, once, what has waited on the owner for days.
      scheduleExtra: (w) => {
        if (!isBriefTitle(w.title) && !/晚报|brief/i.test(w.title)) return "";
        const stale = this.pending.takeStale();
        return stale.length ? t("pending.brief.stale", { lines: pendingLines(stale) }) : "";
      },
    });
    this.probe = new ProbeScheduler({
      driver: deps.driver,
      watches: this.watches,
      timezone: () => this.config.settings.timezone,
      probeModel: () => this.config.probeModel,
      cwd: () => this.paths.home,
      mcpServers: () => this.extraMcpServers(),
      inheritConnectors: () => this.config.probeInheritConnectors,
      env: () => this.config.env,
      lastUserActivity: () => this.chat.lastUserActivity(),
      budgetLeftUsd: () => this.config.budget.probeDailyUsd - this.ledger.today().probeUsd,
      spend: (usd) => this.ledger.add("probeUsd", usd),
      onSchedule: (w) => this.onSchedule(w),
      onTriggers: (t) => this.onProbeTriggers(t),
      log: (s) => this.log(`probe: ${s}`),
      audit: (type, data) => this.audit.log(type, data),
      budgetUsd: () => this.config.budget.probeDailyUsd,
      held: () => this.auth.expired || this.limits.everything || this.creditGuard.active,
      onAuth: (ok) => (ok ? this.auth.worked() : this.auth.failed({ kind: "probe" })),
      onPaused: (reason, due) =>
        this.chat.add({
          role: "system",
          kind: "notice",
          text: t("hub.probePaused", { reason, titles: due.map((w) => t("ally.msg.quote", { text: w.title })).join(t("turn.listSep")) }),
          channel: "system",
        }),
    });
    // Other people's assistants: messages in both directions, every outgoing
    // word a draft the owner sends. Our relay is handed over by RelayChannel.
    this.allies = new Allies({
      paths: this.paths,
      bus: this.bus,
      chat: this.chat,
      router: this.router,
      audit: this.audit,
      settings: () => this.config.settings,
      hostName: () => this.config.hostName,
      enqueue: (t) => this.conversation.enqueue(t),
      findQueued: (p) => this.conversation.findQueued(p),
      turnAlly: () => this.conversation.allyTurnAlly(),
      log: (s) => this.log(`allies: ${s}`),
      ...deps.allies,
    });
    // The computer's own Claude Code sessions the host doesn't run: listed,
    // and their prompts on the phone while the owner is away.
    this.sessions = new Sessions({
      paths: this.paths,
      claudeDir: deps.claudeDir ?? claudeConfigDir(),
      bus: this.bus,
      approvals: this.approvals,
      questions: this.questions,
      router: this.router,
      audit: this.audit,
      settings: () => this.config.settings,
      mainSessionId: () => this.runtime.data.sessionId,
      isPal: (sessionId) => this.pals?.isPal(sessionId) ?? false,
      adopting: (sessionId) => this.pals?.adopting(sessionId) ?? false,
      queued: (sessionId) => this.pals?.queuedFor(sessionId),
      log: this.log,
      ...deps.sessions,
    });
    // Pals: Claude Code sessions the host runs itself (docs/pals-prd.md).
    this.pals = new Pals({
      paths: this.paths,
      harness: this.harness,
      otherHarness: (id) => {
        const h = this.others.get(id);
        return h?.available() ? h : undefined;
      },
      otherHarnesses: () => [...this.others.values()].filter((h) => h.available()),
      claudeDir: deps.sessions?.claudeDir ?? deps.claudeDir ?? claudeConfigDir(),
      bus: this.bus,
      chat: this.chat,
      approvals: this.approvals,
      questions: this.questions,
      router: this.router,
      audit: this.audit,
      driver: deps.driver,
      sessions: this.sessions,
      cli: this.sessions.cli,
      settings: () => this.config.settings,
      helperApp: () => this.config.pals?.helperApp,
      launchMode: () => this.config.pals?.launch ?? "auto",
      media: this.media,
      artifacts: this.artifacts,
      pending: this.pending,
      backlog: this.backlog,
      models: () => this.info.loadModels(1500),
      // A Pal's palo_send joins the assistant's inbound queue (a turn of its own, behind a running one), as an Ally's message does.
      toAssistant: (from, wrapped) => this.conversation.enqueue({ text: wrapped, origin: "system", proactive: true, pal: true, label: from }),
      // Work handed to an agent, and what it says back, as they go through the host.
      onSent: (pal, text) => this.handoffs.sent(pal, text),
      onReply: (pal, text) => this.handoffs.replied(pal, text),
      onAuth: (pal, ok) => (ok ? this.auth.worked() : this.auth.failed({ kind: "pal", ...pal })),
      limits: {
        heard: () => this.planUsage.heard(),
        failed: (pal, l) => {
          this.planUsage.usedUp(l);
          return this.limits.hit({ kind: "pal", ...pal }, l);
        },
        settled: (pal) => this.limits.settled({ pal }),
        owner: (pal) => this.limits.forget(pal),
        spoke: (pal) => this.limits.spoke(pal),
      },
      workspaceExists: (id) => this.workbench?.exists(id) ?? false,
      shownIds: () => this.workbench?.shownIds() ?? new Set<string>(),
      workspaceJoin: (workspaceId, palId) => this.workbench?.join(workspaceId, palId),
      palGone: (palId) => {
        this.workbench?.gone(palId);
        this.pending.palGone(palId);
      },
      palAdded: (palId) => this.workbench?.added(palId),
      log: this.log,
      ...deps.pals,
    });
    this.workbench = new Workbench({
      paths: this.paths,
      bus: this.bus,
      resolvePal: (id) => this.pals.get(id)?.id,
      palList: () => this.pals.list(),
      setPalWorkspace: (palId, workspaceId) => this.pals.setWorkspace(palId, workspaceId),
      palsChanged: () => this.pals.emitNow(),
      log: this.log,
    });
    // The stall watchdog: the assistant's own process and every Pal's.
    this.stallWatch = new StallWatch({
      targets: () => [this.conversation.stallTarget(), ...this.pals.stallTargets()],
      config: () => ({ ...WATCHDOG_DEFAULTS, ...this.config.watchdog }),
      notify: (text) => {
        const msg = this.chat.add({ role: "assistant", kind: "notice", text, channel: "system", proactive: true });
        void this.router.proactive(msg, { title: t("stall.title") }).catch(() => {});
      },
      audit: (type, data) => this.audit.log(type, data),
      sockets: apiSockets,
      diagnose: (pid, name) => diagnoseInto(`${this.paths.logs}/stalls`, pid, name),
      log: (s) => this.log(s),
      ...deps.stallWatch,
    });
    // The last process' questions and prompts are closed: so are their items.
    this.pending.reconcile((i) => (i.questionId ? this.questions.get(i.questionId)?.status === "pending" : this.approvals.get(i.approvalId ?? "")?.status === "pending"));
    this.pending.reconcilePals((id) => this.pals.list().some((p) => p.id === id));
    // The other cards waiting on the owner are items too (pendingLinks.ts):
    // one for each waiting now, the ones settled meanwhile closed.
    new PendingLinks({
      bus: this.bus,
      chat: this.chat,
      pending: this.pending,
      paloName: () => this.config.settings.assistantName || PALO_NAME,
      allyName: (id) => this.allies.nameOf(id),
      openDrafts: () => this.allies.openDrafts(),
      tasks: () => this.tasks.list(),
      palId: (key) => this.pals.get(key)?.id,
    }).reconcile();
  }

  // ---------------- lifecycle ----------------

  start(opts: { probe?: boolean; watchArtifacts?: boolean } = {}): void {
    // The default 晨报 goal, once per install (deleting it keeps it gone).
    if (ensureMorningBrief(this.watches, this.runtime)) this.log("added the default 晨报 goal");
    const orphaned = this.tasks.orphanRunning();
    this.proactive.recoverAfterRestart(orphaned); // before the offline notice, which isn't an answer
    this.proactive.detectOffline();
    this.proactive.startHeartbeat();
    if (opts.probe !== false) {
      this.probe.start();
      setTimeout(() => void this.probe.tick(), 5_000);
    }
    if (opts.watchArtifacts !== false) {
      // 待办 edited by hand (or by an agent's own file tools): the apps follow.
      this.backlog.watch();
    }
    this.allies.start();
    this.auth.start();
    this.planUsage.start();
    this.limits.start();
    this.creditGuard.start();
    this.pending.sweep();
    this.pendingTimer ??= setInterval(() => this.pending.sweep(), PENDING_SWEEP_MS);
    (this.pendingTimer as any).unref?.();
    if (opts.probe !== false) {
      // Work handed to agents: the host follows it itself.
      this.handoffs.start();
      // The host laptop on battery: a heads-up before it dies and takes the assistant offline.
      this.power.start();
      // New official release: staged in the background, switched to at a clean break.
      this.updater.start();
      this.sessions.start();
      // Every Pal comes back: they stay up so SendMessage always reaches them.
      this.pals.start();
      // A session stuck mid-work is restarted and resumed, the owner told.
      this.stallWatch.start();
      // The owner's earlier messages, matched in the transcript, so they can be gone back to.
      const t = setTimeout(() => {
        const n = this.backfillOwnerUuids();
        if (n) this.log(`matched ${n} earlier owner message(s) in the transcript`);
      }, 3_000);
      (t as any).unref?.();
    }
    this.emitStatus();
  }

  stop(): void {
    this.proactive.stopHeartbeat();
    this.probe.stop();
    this.handoffs.stop();
    this.power.stop();
    this.updater.stop();
    this.allies.stop();
    this.sessions.stop();
    this.pals.stop();
    this.stallWatch.stop();
    this.auth.stop();
    this.planUsage.stop();
    this.limits.stop();
    this.creditGuard.stop();
    if (this.pendingTimer) clearInterval(this.pendingTimer);
    this.pendingTimer = null;
    this.conversation.stopIdleCompact();
    this.backlog.close();
    this.fileWatches.stop();
    this.conversation.close();
    for (const c of this.clients.values()) c.off();
  }

  status(): Status {
    const busy = this.conversation.busy;
    const auth = this.auth.status();
    const model = this.conversation.model || this.config.model || "";
    const tokens = this.conversation.contextTokens;
    const window = this.harness.settings.contextWindow(model, tokens, this.runtime.data.contextWindow);
    return {
      online: true,
      busy,
      activity: busy ? this.conversation.activity || activityThinking() : undefined,
      ...(busy && this.conversation.waiting() ? { waiting: this.conversation.waiting() } : {}),
      model,
      effort: this.config.effort,
      sessionId: this.runtime.data.sessionId,
      wechat: this.wechat?.status() ?? "off",
      version: VERSION,
      metAt: this.chat.startedAt,
      ...(auth ? { auth } : {}),
      ...(tokens > 0 ? { contextTokens: tokens, contextWindow: window, contextPct: Math.min(100, Math.round((tokens / window) * 100)) } : {}),
    };
  }

  /** usage.get: the plan's numbers, and what a used-up limit stopped. */
  usageStatus(refresh = false): UsageStatus {
    return this.withStops(this.planUsage.get(refresh));
  }

  private withStops(u: UsageStatus): UsageStatus {
    const stopped = this.limits.status();
    const guard = this.creditGuard.status();
    return { ...u, useCredit: this.config.settings.useCredit, ...(stopped ? { stopped } : {}), ...(guard ? { guard } : {}) };
  }

  private emitUsage(): void {
    this.bus.emit("usage.updated", { usage: this.withStops(this.planUsage.status) });
  }

  // Resolves when nothing is in flight (tests, CLI one-shots).
  idle(): Promise<void> {
    return this.conversation.idle();
  }

  // ---------------- owner input ----------------

  // A message from the owner on any channel.
  userMessage(
    text: string,
    channel: Channel,
    wechat?: WechatReplyTarget,
    clientMsgId?: string,
    attachments: Attachment[] = [],
    replyTo?: ReplyTo,
    // An answer from the pending list: the item, and words for the assistant only.
    extra: { note?: string; pendingId?: string } = {},
  ): ChatMessage | null {
    const t = text.trim();
    if (!t && !attachments.length) return null;
    const cmd = attachments.length ? null : this.tryCommand(t, channel);
    const answered = cmd === null && channel === "wechat" && !attachments.length ? this.answerOnWechat(t) : null;
    // What goes to the harness has the uuid it's kept under there, so the
    // owner can go back to it later (not a slash command: docs/rewind-prd.md §3).
    const uuid = cmd === null && answered === null && !t.startsWith("/") ? randomUUID() : undefined;
    const msg = this.chat.add({
      role: "user",
      kind: "text",
      text: t,
      channel,
      ...(clientMsgId ? { clientMsgId } : {}),
      ...(attachments.length ? { attachments } : {}),
      ...(replyTo ? { replyTo } : {}),
      ...(uuid ? { uuid } : {}),
      ...(extra.pendingId ? { pendingId: extra.pendingId } : {}),
    });
    // The owner is here: an Ally's message shown before now has been seen.
    if (channel === "app" || channel === "cli") this.allies.ownerActive();
    if (answered === "") return msg; // it answered an open question; the harness carries on
    if (answered !== null || cmd !== null) {
      const reply = (answered ?? cmd)!;
      this.chat.add({ role: "system", kind: "notice", text: reply, channel: "system" });
      if (channel === "wechat" && wechat && this.wechat) void this.wechat.reply(wechat, reply).catch(() => {});
      return msg;
    }
    this.limits.ownerSpoke();
    const images = attachments.flatMap((a) => {
      const m = a.kind === "image" ? this.media.read(a.id) : null;
      return m ? [{ mediaType: m.mediaType, data: m.data }] : [];
    });
    const note = extra.note ?? (msg.text.startsWith("/") ? "" : this.pendingOpenNote());
    this.conversation.sendOwner(this.ownerBody(msg) + (note ? `\n\n${note}` : ""), channel, wechat, images, uuid);
    return msg;
  }

  // The words an owner message goes to the harness as.
  private ownerBody(m: Pick<ChatMessage, "text" | "channel" | "attachments" | "replyTo">): string {
    const t = m.text;
    // Slash commands must reach the harness verbatim, so they get no prefix.
    const prefix = m.channel === "wechat" && !t.startsWith("/") ? "[来自微信] " : "";
    // Files go in as paths the assistant can open, the way WeChat files do.
    const files = (m.attachments ?? []).flatMap((a) => {
      const path = a.kind === "file" ? this.media.filePath(a.id) : null;
      return path ? [`[文件] ${path}`] : [];
    });
    // A quoted part of an earlier message goes first, as a quote block, so the
    // assistant knows what 「这个」 refers to.
    const quote = m.replyTo && !t.startsWith("/") ? m.replyTo.excerpt.split("\n").map((l) => `> ${l}`).join("\n") + "\n\n" : "";
    return [prefix + quote + t, ...files].filter((x) => x.trim()).join("\n");
  }

  // ---------------- 回到这里重来 (docs/rewind-prd.md) ----------------

  /**
   * chat.rewind: the conversation goes back to just before one of the
   * owner's messages. Its process ends; the next one is a new session forked
   * from the entry before that message (the old transcript keeps it all).
   * That message and everything after it leave the conversation (kept in the
   * log, marked rewound); its words come back for the composer. Refused while
   * a turn is on. What was done meanwhile stays done.
   */
  async rewindChat(messageId: string, by: string): Promise<{ text: string }> {
    const msg = this.chat.get(String(messageId ?? ""));
    if (!msg || msg.pal || msg.role !== "user" || msg.kind !== "text") throw new Error(t("hub.err.rewindNo"));
    if (msg.rewound) throw new Error(t("hub.err.rewound"));
    const used = new Set(this.chat.recent(2000).flatMap((m) => (m.uuid && m.id !== msg.id ? [m.uuid] : [])));
    const done = ({ point, from, to, copied }: WentBack) => {
      this.limits.forget(null);
      const ids = this.chat.rewind(msg.seq);
      if (copied) {
        // The copy's entries have new uuids, which the log keeps for the messages it kept.
        const moved = this.harness.rewind.renamed({ sessionId: to, cwd: this.paths.home });
        this.chat.setUuids(new Map(this.chat.recent(5000).flatMap((m) => (m.uuid && moved.has(m.uuid) ? [[m.id, moved.get(m.uuid)!] as [string, string]] : []))));
      }
      this.bus.emit("chat.rewound", { id: msg.id, ids });
      this.audit.log("chat.rewind", { messageId: msg.id, seq: msg.seq, uuid: point.uuid, from, to, at: point.at, dropped: ids.length, ...(copied ? { copied: true } : {}), by });
      this.log(`went back to before message ${msg.id} (${ids.length} message(s) out; session ${from} ${copied ? "copied" : "forked"} as ${to})`);
    };
    // By its uuid; failing that (kept before it had one), by its words and time.
    await this.conversation.goBack({ ...(msg.uuid ? { uuid: msg.uuid } : {}), words: this.ownerBody(msg), ts: msg.ts, used }, { done });
    return { text: msg.text };
  }

  /**
   * The owner's messages from before they carried a uuid, matched by their
   * words and time in the current session's transcript (the newest 300), so
   * they can be gone back to too. Returns how many it matched.
   */
  backfillOwnerUuids(): number {
    const ref = this.conversation.ref;
    if (!ref || this.conversation.pendingRewind()) return 0;
    const rw = this.harness.rewind;
    const owner = rw.ownerChain(ref);
    if (!owner.entries.length) return 0;
    const recent = this.chat.recent(5000);
    const used = new Set(recent.flatMap((m) => (m.uuid ? [m.uuid] : [])));
    const first = owner.startedAt ?? 0;
    const todo = recent
      .filter((m) => m.role === "user" && m.kind === "text" && !m.pal && !m.uuid && !m.text.startsWith("/") && m.ts >= first - 60_000 && ["app", "cli", "wechat"].includes(m.channel))
      .reverse()
      .slice(0, 300);
    let n = 0;
    for (const m of todo) {
      const e = rw.find(owner, { words: this.ownerBody(m), ts: m.ts, used });
      if (!e) continue;
      used.add(e.uuid);
      this.chat.update(m.id, { uuid: e.uuid });
      n++;
    }
    return n;
  }

  // A question sent to WeChat is answered by the owner's next WeChat message:
  // "" when it answered, a help line when it couldn't be matched, null when
  // no question is waiting there.
  private answerOnWechat(t: string): string | null {
    if (t.startsWith("/")) return null;
    const q = this.questions.listPending().find((x) => this.wechatQuestions.has(x.id));
    if (!q) return null;
    const answers = parseTextAnswer(q, t);
    if (!answers) return questionLineHelp();
    this.wechatQuestions.delete(q.id);
    this.questions.answer(q.id, answers, "wechat");
    return "";
  }

  // The few things the shell answers itself (everything else goes to the harness).
  private tryCommand(t: string, channel: Channel): string | null {
    if (/^\/(stop|停)$/i.test(t)) {
      this.stopAll(channel);
      return stopReply();
    }
    if (/^\/status$/i.test(t)) {
      return statusReply(this.conversation.busy, this.tasks.running().length, this.approvals.listPending().length);
    }
    // Answering an approval in text needs its 4-character code ("同意 3f2a" or "approve 3f2a"), so
    // an ordinary "ok"/"yes" in conversation can never approve anything.
    const m = /^(同意|批准|允许|拒绝|不同意|approve|allow|deny|reject)\s*([0-9a-f]{4})$/i.exec(t);
    if (m) {
      const target = this.approvals.listPending().find((a) => a.id.endsWith(m[2]!.toLowerCase()));
      if (target) {
        const allow = /^(同意|批准|允许|approve|allow)$/i.test(m[1]!);
        this.approvals.answer(target.id, allow, channel);
        return approvalAnswerReply(allow);
      }
    }
    return null;
  }

  // Exposed so it can be traced/wrapped; the conversation routes every harness event here.
  onHarnessEvent(e: HarnessEvent): void {
    this.conversation.onHarnessEvent(e);
  }

  onIdle(): void {
    this.conversation.onIdle();
  }

  /** Starts the assistant's process without a turn, so other sessions can find it by name from the start. */
  warmUp(): void {
    if (this.runtime.data.sessionId) this.conversation.ensureSession();
  }

  stopAll(by: string): void {
    this.limits.forget(null);
    this.conversation.stopAll(by);
  }

  async stopTask(id: string): Promise<Task | undefined> {
    const t = this.tasks.get(id);
    if (!t) return undefined;
    await this.conversation.stopTask(t);
    this.audit.log("task.stop", { id });
    return this.tasks.markStopped(t.id);
  }

  /** Nothing in flight at all: safe to restart the process. */
  quietForRestart(): boolean {
    return this.conversation.quiet && !this.tasks.live().length && !this.conversation.waitingOnOwner() && this.pals.quiet();
  }

  // restartWhenIdle exits once nothing is in flight; the service manager
  // (launchd / systemd) starts a fresh process. Never cuts work off.
  async restartWhenIdle(maxWaitMs = 30 * 60_000, exit: () => void = () => process.exit(0)): Promise<"restarting" | "timeout"> {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      if (this.quietForRestart()) {
        this.audit.log("restart", {});
        setTimeout(exit, 200);
        return "restarting";
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    return "timeout";
  }

  // ---------------- what the harness offers ----------------

  toolHandlers(): ToolHandlers {
    return makeShellTools({ tasks: this.tasks, handoffs: this.handoffs, watches: this.watches, artifacts: this.artifacts, chat: this.chat, router: this.router, audit: this.audit, wechat: this.wechat, media: this.media, allies: this.allies, pals: this.pals,
      ownerChannel: () => this.conversation.ownerChannel(), cwd: this.paths.home, timezone: () => this.config.settings.timezone,
      pairInvite: () => this.pairInvite("assistant"), pending: this.pending, pendingOrigin: () => this.pendingOrigin(), backlog: this.backlog });
  }

  // ---------------- 待办 (backlog.ts) ----------------

  /** Whose list an RPC means: an agent's (its folder), a folder's, or the assistant's own. */
  backlogFolder(p: { pal?: unknown; folder?: unknown }): string {
    if (typeof p.pal === "string" && p.pal) {
      const pal = this.pals.list().find((x) => x.id === p.pal);
      if (!pal) throw new Error(t("backlog.err.pal"));
      return backlogFolder(pal.cwd);
    }
    if (typeof p.folder === "string" && p.folder.trim()) return backlogFolder(p.folder);
    return backlogFolder(this.paths.home);
  }

  /**
   * 以后再说 on an item of 等你的事: it goes on the 待办 of the folder it came
   * from (an agent's; the assistant's for the rest) and leaves the list,
   * decided as moved there. A question or prompt a session is stopped on
   * can't wait: it's answered now.
   */
  laterPending(id: string, by: string): PendingItem {
    const item = this.pending.get(id);
    if (!item) throw new Error(t("pending.err.none"));
    if (item.blocking && item.status === "open") throw new Error(t("backlog.err.blocking"));
    const palId = item.pal ?? (item.source.kind === "pal" ? item.source.id : undefined);
    const pal = palId ? this.pals.list().find((p) => p.id === palId) : undefined;
    const folder = backlogFolder(pal?.cwd ?? this.paths.home);
    this.backlog.add(folder, { text: item.title, note: item.context }, by);
    return this.pending.resolve(id, t("backlog.later"), by);
  }

  /** The owner quoting an item of a 待办 (`backlog:<id>`): the assistant is told which, to mark it done. */
  backlogQuoteNote(replyTo: ReplyTo): { note?: string } {
    const id = replyTo.messageId.slice(8);
    const item = this.backlog.get(this.backlogFolder({}), id);
    return item ? { note: t("backlog.quote.note", { id, text: item.text }) } : {};
  }

  // ---------------- 等你的事 (pending.ts) ----------------

  /** Who an item the assistant adds now comes from: a brief's run (its goal), or the assistant itself. */
  private pendingOrigin(): { source: PendingSource; watchId?: string } {
    const w = this.conversation.currentWatch();
    if (w) return { source: { kind: "brief", id: w.id, name: w.label || briefTitle() }, watchId: w.id };
    return { source: { kind: "palo", name: this.config.settings.assistantName || PALO_NAME } };
  }

  /**
   * The assistant's own AskUserQuestion: each question becomes an item on
   * the owner's list and the tool is answered at once, so the main
   * conversation never stops on it; the owner's answer comes back as a
   * message. null: malformed (it's asked as before and refused there).
   */
  private deferQuestion(input: Record<string, unknown>): string | null {
    const items = parseItems(input);
    if (!items.length) return null;
    const origin = this.pendingOrigin();
    const ids = items.map(
      (q) =>
        this.pending.add({
          ...origin,
          title: q.question,
          ...(q.options.some((o) => o.description) ? { context: q.options.map((o) => (o.description ? `${o.label}: ${o.description}` : o.label)).join(t("turn.listSep")) } : {}),
          options: q.options.map((o) => o.label),
          question: q.question,
          ...(!origin.watchId ? { messageId: this.lastAssistantMessageId() } : {}),
        }).id,
    );
    this.audit.log("question.deferred", { ids, count: items.length });
    return t("pending.ask.deferred", { ids: ids.join(", ") });
  }

  private lastAssistantMessageId(): string | undefined {
    for (const m of this.chat.recent(20).reverse()) if (m.role === "assistant" && !m.pal) return m.id;
    return undefined;
  }

  /**
   * The owner answers an item (an option, or their own words). A blocking
   * question or permission prompt is answered as such; a Pal's own item
   * goes to that Pal in words; anything else (the assistant's, a brief's)
   * reaches the assistant as the owner's message, the item marked decided.
   */
  async answerPending(id: string, answer: string, channel: Channel, device?: string): Promise<PendingItem> {
    const item = this.pending.get(id);
    if (!item) throw new Error(t("pending.err.none"));
    const a = String(answer ?? "").trim().slice(0, 1000);
    if (!a) throw new Error(t("pending.err.empty"));
    if (item.status !== "open") return item;
    if (item.link) return this.answerLinked(item, item.link, a, channel);
    if (item.questionId) {
      const q = this.questions.get(item.questionId);
      const first = q?.items[0];
      if (!q || !first) throw new Error(t("pending.err.gone"));
      this.questions.answer(q.id, { [first.question]: a }, channel, device);
      if (q.source?.kind === "pal") this.pals.cardAnswered(q.source.id);
      return this.pending.get(id)!;
    }
    if (item.approvalId) {
      const allow = a === t("pending.allow") || a === tIn("zh", "pending.allow") || a === tIn("en", "pending.allow");
      const ap = this.approvals.answer(item.approvalId, allow, channel, false, device);
      if (ap?.source?.kind === "pal") this.pals.cardAnswered(ap.source.id);
      return this.pending.get(id)!;
    }
    this.pending.resolve(id, a, channel);
    if (item.source.kind === "pal" && item.source.id) {
      await this.pals.send(item.source.id, t("pending.answer.pal", { title: item.title, answer: a }));
      return this.pending.get(id)!;
    }
    const asked = this.pending.questionOf(id);
    const note = [asked ? t("pending.answer.question", { q: asked }) : "", t("pending.answer.note", { id, title: item.title, rest: restText(this.pending) })].filter(Boolean).join("\n");
    // The card it was surfaced on (or where it came from) is what the answer quotes.
    const card = this.chat.recent(200).reverse().find((m) => m.kind === "pending" && m.pendingId === id);
    const replyTo = { messageId: card?.id ?? item.messageId ?? "", excerpt: item.title };
    this.userMessage(a, channel, undefined, undefined, [], replyTo.messageId ? replyTo : undefined, { note, pendingId: id });
    return this.pending.get(id)!;
  }

  // A card's item: an option does what the card's button does (its item
  // closes as the card settles); the owner's own words go to the assistant,
  // the card still waiting.
  private async answerLinked(item: PendingItem, link: PendingLink, a: string, channel: Channel): Promise<PendingItem> {
    const action = linkAction(link, a);
    if (action && link.kind === "proposal") await this.pals.decide(link.id, action, channel);
    else if (action && link.kind === "allyDraft") this.allies.decide(link.id, action === "send" ? "send" : "discard");
    else {
      const note = t("pending.answer.link", { id: item.id, title: item.title });
      const card = this.chat.recent(200).reverse().find((m) => m.kind === "pending" && m.pendingId === item.id);
      const at = card?.id ?? item.messageId;
      const replyTo = at ? { messageId: at, excerpt: item.title } : undefined;
      this.userMessage(a, channel, undefined, undefined, [], replyTo, { note, pendingId: item.id });
    }
    return this.pending.get(item.id)!;
  }

  /**
   * 聊这件: the item's card at the bottom of the assistant's conversation,
   * and a turn (not shown) asking the assistant to add its view and wait for
   * the owner's answer there.
   */
  /**
   * 聊这件 quotes an item into the composer (its quote's message id is
   * `pending:<id>`): the owner's words then come with the item, so the
   * assistant knows which one and can close it.
   */
  pendingQuoteNote(replyTo?: ReplyTo): { note?: string } {
    if (replyTo?.messageId.startsWith("backlog:")) return this.backlogQuoteNote(replyTo);
    const id = replyTo?.messageId.startsWith("pending:") ? replyTo.messageId.slice(8) : "";
    const item = id ? this.pending.get(id) : undefined;
    if (!item || item.status !== "open") return {};
    const none = t("pending.surface.none");
    return { note: t("pending.talk.note", { id, title: item.title, context: item.context ?? none, options: item.options?.join(" / ") ?? none }) };
  }

  /**
   * With the owner's words, for the assistant only: what it put on their
   * list itself that's still open. What's settled in conversation leaves the
   * list only if the assistant closes it, and it forgets. Said when the list
   * has changed since it last was, or after an hour; not with every message.
   */
  private pendingOpenNote(): string {
    const open = this.pending.open().filter((i) => !i.blocking && !i.link && i.source.kind !== "pal" && i.source.kind !== "session");
    if (!open.length) return "";
    const ids = open.map((i) => i.id).join(" ");
    if (ids === this.pendingNoted.ids && Date.now() - this.pendingNoted.at < PENDING_NOTE_MS) return "";
    this.pendingNoted = { ids, at: Date.now() };
    return t("pending.open.note", { lines: pendingLines(open.slice(-PENDING_NOTE_MAX)) });
  }

  surfacePending(id: string, channel: Channel): ChatMessage {
    const item = this.pending.get(id);
    if (!item) throw new Error(t("pending.err.none"));
    if (item.status !== "open") this.pending.update(id, "reopen", channel);
    const card = this.chat.add({ role: "assistant", kind: "pending", text: item.title, channel: "system", pendingId: id });
    const none = t("pending.surface.none");
    const turn = t("pending.surface.turn", {
      id,
      source: item.source.name,
      title: item.title,
      context: item.context ?? none,
      options: item.options?.join(" / ") ?? none,
    });
    this.audit.log("pending.surfaced", { id, by: channel });
    this.conversation.sendOwner(turn, channel === "cli" ? "cli" : "app");
    return card;
  }

  /**
   * A link that pairs one more of the owner's devices with this computer:
   * the relay's pairing window, as `paloally pair` opens it, for 5 minutes
   * and one device. Clicked on that device, the app opens and pairs.
   */
  async pairInvite(by: string): Promise<{ link: string; expiresAt: number }> {
    if (!this.openPairing) throw new Error(t("hub.err.noRemote"));
    const r = await this.openPairing(PAIR_INVITE_TTL_SEC);
    this.audit.log("pair.invite", { by, ttl: r.ttl });
    return { link: r.link, expiresAt: Date.now() + r.ttl * 1000 };
  }

  extraMcpServers(): Record<string, unknown> {
    const servers: Record<string, unknown> = { ...this.config.extraMcpServers };
    if (this.config.browser.enabled && this.config.browser.mode === "dedicated") {
      const cmd = this.config.browser.command ?? ["npx", "-y", "@playwright/mcp@latest", "--browser", "chrome", "--user-data-dir", this.paths.browserProfile];
      servers.browser = { type: "stdio", command: cmd[0], args: cmd.slice(1) };
    }
    return servers;
  }

  commandList(): SlashCommandInfo[] {
    return this.info.commandList();
  }

  loadCommands(timeoutMs?: number): Promise<SlashCommandInfo[]> {
    return this.info.loadCommands(timeoutMs);
  }

  /** What each harness can do, by id (hello's `harnesses`). */
  harnesses(): Record<string, HarnessCapabilities> {
    const out: Record<string, HarnessCapabilities> = { [this.harness.id]: this.harness.capabilities(this.info.models()) };
    for (const h of this.others.values()) if (h.available()) out[h.id] = h.capabilities();
    return out;
  }

  async modelInfo(timeoutMs?: number): Promise<{ model: string; setting: string | null; effort: string | null; models: ModelOption[] }> {
    const models = await this.info.loadModels(timeoutMs);
    return { model: this.status().model, setting: this.config.model ?? null, effort: this.config.effort ?? null, models };
  }

  // setModel persists the choice and applies it to the running conversation.
  // `null` goes back to the default.
  async setModel(patch: { model?: string | null; effort?: string | null }): Promise<Status> {
    // The same check as an agent's (pals.setModel): the depth must be one its model takes.
    checkModelChoice(this.info.models(), patch, this.config.model);
    await this.conversation.setModel(patch);
    this.audit.log("model.set", { model: this.config.model ?? "default", effort: this.config.effort ?? "default" });
    return this.status();
  }

  // ---------------- settings & usage ----------------

  updateSettings(patch: Partial<Settings>): Settings {
    const was = this.config.settings;
    const next = validateSettings(was, patch as Record<string, unknown>);
    const probeChanged = next.probeIntervalMinutes !== this.config.settings.probeIntervalMinutes;
    if (next.assistantName && next.assistantName !== this.config.settings.assistantName) setSoulName(this.paths, next.assistantName, next.language || this.language());
    const languageChanged = next.language !== this.config.settings.language;
    this.config.settings = next;
    patchConfig(this.paths, (c) => (c.settings = next));
    if (languageChanged) {
      this.applyLanguage();
      // The running conversation was told its language when it started:
      // told again now, unseen (a housekeeping turn shows and pushes nothing).
      if (next.language) {
        this.conversation.enqueue({ text: t("conv.languageSet", { lang: next.language === "zh" ? "中文 (Chinese)" : "English" }), origin: "system", proactive: true, maintenance: true, label: "language" });
      }
    }
    if (probeChanged) this.probe.start();
    if (next.useCredit !== was.useCredit) {
      this.creditGuard.check();
      this.emitUsage();
    }
    this.bus.emit("settings.updated", next);
    return next;
  }

  // ---------------- the owner's language (docs/design.md, i18n) ----------------

  /** The language the assistant speaks: the setting, else the computer's preferred one. */
  language(): Lang {
    const l = this.config.settings.language;
    return isLang(l) ? l : systemLanguage();
  }

  /** Make the running host speak `language()`; core files still as scaffolded follow it. */
  applyLanguage(): void {
    const lang = this.language();
    setLang(lang);
    localizeDefaultHome(this.paths, lang);
  }

  /**
   * An owner device reported its preferred language (hello's `locale`). While
   * the setting is unset, the first one decides: zh* is zh, anything else en.
   */
  noteLocale(locale: unknown): void {
    if (this.config.settings.language) return;
    const lang = parseLocale(locale);
    if (lang) this.updateSettings({ language: lang });
  }

  usage(): Usage {
    return this.ledger.today();
  }

  // ---------------- the owner's devices (docs/devices-prd.md) ----------------

  /** What a device's app said in hello: its platform; and when it was last here. */
  noteDevice(deviceId: string, client: unknown): void {
    const meta = readJson<Record<string, { platform?: string; lastSeen?: number }>>(this.paths.deviceMeta, {});
    const was = meta[deviceId] ?? {};
    const platform = client === "ios" || client === "mac" ? client : was.platform;
    meta[deviceId] = { ...(platform ? { platform } : {}), lastSeen: Date.now() };
    writeJson(this.paths.deviceMeta, meta);
  }

  /** device.list: the devices paired with this computer, the asking one marked. */
  listDevices(current?: string): PairedDevice[] {
    const meta = readJson<Record<string, { platform?: string; lastSeen?: number }>>(this.paths.deviceMeta, {});
    // Connected right now: relay clients are app_<stream>_<device id>.
    const online = new Set([...this.clients.keys()].flatMap((id) => (id.startsWith("app_") ? [id.split("_").slice(2).join("_")] : [])));
    return (this.devices?.list() ?? [])
      .map((d): PairedDevice => {
        const m = meta[d.deviceId] ?? {};
        const seen = Math.max(d.lastSeen ?? 0, m.lastSeen ?? 0);
        return {
          deviceId: d.deviceId,
          label: d.label,
          ...(m.platform === "ios" || m.platform === "mac" ? { platform: m.platform as "ios" | "mac" } : {}),
          pairedAt: d.pairedAt,
          ...(seen ? { lastSeen: seen } : {}),
          online: online.has(d.deviceId),
          current: d.deviceId === current,
        };
      })
      .sort((a, b) => Number(b.current) - Number(a.current) || (b.lastSeen ?? 0) - (a.lastSeen ?? 0));
  }

  /**
   * device.remove: another of the owner's devices stops being paired (its
   * connection closes, the relay forgets it). Never the asking device: that
   * one leaves with device.unpair.
   */
  removeDevice(deviceId: string, by: { deviceId?: string; channel: string }): void {
    if (!this.devices) throw new Error(t("hub.err.noRemote2"));
    if (deviceId && deviceId === by.deviceId) throw new Error(t("hub.err.thisDevice"));
    const d = this.devices.list().find((x) => x.deviceId === deviceId);
    if (!d) throw new Error(t("hub.err.noDevice"));
    this.devices.remove(deviceId);
    const meta = readJson<Record<string, unknown>>(this.paths.deviceMeta, {});
    if (deviceId in meta) {
      delete meta[deviceId];
      writeJson(this.paths.deviceMeta, meta);
    }
    this.audit.log("device.removed", { deviceId, label: d.label, by: by.deviceId ?? by.channel });
  }

  // ---------------- clients ----------------

  attach(conn: ClientConn): void {
    const off = this.bus.on((event, data) => conn.send({ event, data }));
    this.clients.set(conn.id, { conn, off });
    this.audit.log("client.attach", { id: conn.id, kind: conn.kind });
  }

  detach(id: string): void {
    const c = this.clients.get(id);
    if (!c) return;
    c.off();
    this.clients.delete(id);
    this.presence.drop(id);
  }

  /** `presence`: this connection's app came to the front (or said so again), or left it. */
  notePresence(clientId: string, active: boolean): void {
    // Only an open connection counts (one closing drops what it said).
    if (active && !this.clients.has(clientId)) return;
    if (this.presence.note(clientId, active)) this.audit.log("presence", { client: clientId, active });
  }

  clientCount(): number {
    return this.clients.size;
  }

  // ---------------- internals ----------------

  /**
   * A sign-in went through (from the app). Still valid until then, or another
   * account's now: every process starts afresh, at the end of the turn it's
   * in; what a used-up limit stopped is looked at again. (One that had run
   * out, same account: what failed for it goes on, resumeAfterLogin.)
   */
  private signedIn(o: { account: LoginAccount | null; changed: boolean; expired: boolean }): void {
    this.planUsage.signedIn(o.account, o.changed);
    if (!o.expired || o.changed) {
      const told = this.auth.status()?.stopped?.agents.map((a) => a.id) ?? [];
      this.conversation.reopen();
      this.pals.reopen(told);
    }
    this.limits.recheck();
  }

  /**
   * auth.logout: the assistant and the agents at work (not those waiting on
   * the owner) are stopped, and remembered; Claude Code is signed out on this computer (its terminal
   * sessions too). All goes on once someone signs in again. When it can't be
   * signed out, what was stopped goes on at once.
   */
  async logout(by: string): Promise<AuthStatus | undefined> {
    if (this.auth.expired) return this.auth.status();
    this.audit.log("auth.logout", { by });
    // One the owner is being asked something by is left with its card: answered, its turn fails for want of a login and goes on later.
    const asking = this.conversation.waitingOnOwner();
    const { texts, watches } = asking ? { texts: [], watches: [] } : this.conversation.atWork();
    const busy = this.pals.atWork();
    const missed: Missed = { palo: texts.map((text) => ({ text: text.slice(0, 300), at: Date.now() })), pals: Object.fromEntries(busy.map((p) => [p.id, p.rec.name])), schedules: [...new Set(watches)] };
    const since = Date.now();
    if (!asking) this.conversation.stopAll("logout");
    await Promise.all(busy.map((p) => p.interrupt("logout")));
    if (!(await this.auth.signOut())) {
      this.audit.log("auth.logout.failed", {});
      void this.resumeMissed(missed, "logout", since).catch((e) => this.log(`resume after a failed logout: ${e}`));
      throw new Error(t("auth.logoutFailed"));
    }
    // Nothing goes on with a login kept in a process' memory.
    await this.auth.didSignOut(missed);
    this.conversation.restartIdle();
    await this.pals.restartIdle(this.pals.list().map((p) => p.id));
    return this.auth.status();
  }

  private onSchedule(w: Watch): void {
    // No login: it would fail. Held, and run once the login is back.
    if (this.auth.expired) return this.auth.hold(w.id);
    this.proactive.onSchedule(w);
  }

  /**
   * Claude Code's login is back: idle processes start afresh (so they sign
   * in again), held schedules and checks run, Pals whose turn failed are
   * told to go on, and the assistant gets what it didn't finish, telling the
   * owner what came back. With nothing of its own to finish, a note says it.
   */
  private async resumeAfterLogin(m: Missed, how: string, since: number, signedOut = false): Promise<void> {
    this.conversation.restartIdle();
    await this.pals.restartIdle(Object.keys(m.pals));
    await this.resumeMissed(m, signedOut ? "logout" : "auth", since, how);
  }

  /** What failed for want of a login, or on a used-up limit, goes on: the agents are told to, the schedules run, the assistant gets what it didn't finish. */
  private async resumeMissed(m: Missed, why: "auth" | "limit" | "credit" | "logout", since: number, how = "reset"): Promise<void> {
    const mins = Math.max(1, Math.round((Date.now() - since) / 60_000));
    const palIds = Object.keys(m.pals);
    const told: string[] = [];
    for (const id of palIds) {
      if (!this.pals.get(id)) continue;
      await this.pals.toolSend({ name: id, text: t(`${why}.palResume`) });
      told.push(m.pals[id]!);
    }
    const rerun: string[] = [];
    for (const id of m.schedules) {
      const w = this.watches.get(id);
      if (!w?.enabled) continue;
      this.proactive.onSchedule(w);
      rerun.push(w.title);
    }
    void this.probe.tick();
    const quote = (xs: string[]) => xs.map((x) => t("ally.msg.quote", { text: x })).join(t("turn.listSep"));
    const done = [rerun.length ? t("auth.rerun", { list: quote(rerun) }) : "", told.length ? t("auth.palsTold", { list: quote(told) }) : ""].filter(Boolean).join(" ");
    this.log(`after ${why === "limit" || why === "credit" ? "a limit" : "login"} (${how}, ${mins} min): ${m.palo.length} turn(s) to finish, ${rerun.length} schedule(s), ${told.length} Pal(s)`);
    if (m.palo.length) {
      const list = m.palo.map((x) => `- ${x.text.replace(/\s+/g, " ").slice(0, 200)}`).join("\n");
      // pal: work already asked for, so the proactive budget doesn't drop it.
      this.conversation.enqueue({ text: t(`${why}.resumeTurn`, { mins, list, done: done ? t("auth.hostDid", { done }) : "" }), origin: "system", proactive: true, pal: true, label: t(`${why}.resumeLabel`) });
    } else if (why !== "limit" && why !== "credit") this.chat.add({ role: "system", kind: "notice", text: t("auth.back", { mins, done }), channel: "system" });
  }

  private onProbeTriggers(t: ProbeTrigger[]): void {
    this.proactive.onProbeTriggers(t);
  }

  /**
   * memory.list / read / write: the assistant's memory, or with `agent` (a
   * Pal's id) that agent's: its folder's CLAUDE.md and Claude Code's project
   * memory for the folder. Old apps send no `agent` and get the assistant's.
   */
  memoryOf(agent: unknown): MemoryView {
    if (typeof agent !== "string" || !agent) return this.memory;
    const pal = this.pals.get(agent);
    if (!pal) throw new Error(t("pals.noPal"));
    return MemoryView.forAgent(pal.rec.cwd, this.harness.memory);
  }

  private emitStatus(): void {
    this.bus.emit("status", this.status());
  }

  private metric(m: Record<string, unknown>): void {
    appendJsonl(this.paths.metrics, { ts: Date.now(), ...m });
  }
}
