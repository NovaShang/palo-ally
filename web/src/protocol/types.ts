// Wire-compatible TypeScript models matching host/src/types.ts, host/src/config.ts,
// host/src/harness/types.ts, host/src/files.ts, and host/src/pals.ts.
// Allies / 好友 types and RPCs are intentionally omitted in the desktop Web client.

export type Channel = "app" | "cli" | "wechat" | "probe" | "schedule" | "system";

export interface ReplyTo {
  messageId: string;
  excerpt: string;
}

export interface MessageCard {
  title: string;
  goalId?: string;
}

export interface Attachment {
  id: string;
  kind: "image" | "file" | "artifact";
  mediaType: string;
  name?: string;
  size?: number;
  display?: "render" | "attach";
  path?: string;
}

export type HelperProposalStatus = "pending" | "created" | "discarded" | "expired";

export interface HelperProposal {
  id: string;
  name: string;
  cwd: string;
  duty: string;
  harness?: string;
  status: HelperProposalStatus;
  sessionId?: string;
  palId?: string;
  note?: string;
}

export type PalAdoptStatus = "pending" | "adopted" | "discarded" | "failed" | "expired";

export interface PalAdoptProposal {
  id: string;
  sessionId: string;
  cwd: string;
  title: string;
  status: PalAdoptStatus;
  palId?: string;
  note?: string;
}

export type ChatMessageKind =
  | "text"
  | "task"
  | "approval"
  | "question"
  | "notice"
  | "clipboard"
  | "helper"
  | "pal_adopt"
  | "pending";

export interface ChatMessage {
  seq: number;
  id: string;
  role: "user" | "assistant" | "system";
  kind: ChatMessageKind;
  text: string;
  channel: Channel;
  ts: number;
  proactive?: boolean;
  taskId?: string;
  approvalId?: string;
  questionId?: string;
  pendingId?: string;
  clientMsgId?: string;
  attachments?: Attachment[];
  label?: string;
  replyTo?: ReplyTo;
  card?: MessageCard;
  proposal?: HelperProposal | PalAdoptProposal;
  pal?: string;
  from?: string;
  uuid?: string;
  rewound?: boolean;
  rewoundSeq?: number;
  updatedSeq?: number;
  toolSteps?: TaskActivity[];
  forwardedTo?: string;
}

export type TaskStatus = "running" | "done" | "failed" | "needs_input" | "stopped";

export interface Task {
  id: string;
  title: string;
  summary: string;
  status: TaskStatus;
  source: "auto" | "report";
  createdAt: number;
  updatedAt: number;
  activityCount: number;
  toolUseId?: string;
  sdkTaskId?: string;
  peer?: string;
}

export interface TaskActivity {
  ts: number;
  kind: "tool_use" | "tool_result" | "text";
  tool?: string;
  label?: string;
  text: string;
  command?: string;
  diff?: string;
  status?: "running" | "done" | "error";
}

export type ApprovalStatus = "pending" | "allowed" | "denied" | "expired";

export interface CardSource {
  kind: "session" | "pal";
  id: string;
  name: string;
}

export interface Approval {
  id: string;
  tool: string;
  title: string;
  detail: string;
  taskId?: string;
  careful: boolean;
  status: ApprovalStatus;
  createdAt: number;
  decidedAt?: number;
  decidedBy?: string;
  suggestedScope?: string;
  remembered?: boolean;
  reason?: string;
  source?: CardSource;
  note?: string;
}

export interface QuestionOption {
  label: string;
  description?: string;
}

export interface QuestionItem {
  question: string;
  header?: string;
  options: QuestionOption[];
  multiSelect: boolean;
}

export type QuestionStatus = "pending" | "answered" | "expired";

export interface Question {
  id: string;
  items: QuestionItem[];
  taskId?: string;
  status: QuestionStatus;
  createdAt: number;
  answers?: Record<string, string>;
  skipped?: string[];
  answeredAt?: number;
  answeredBy?: string;
  source?: CardSource;
  note?: string;
}

export interface PendingSource {
  kind: "palo" | "pal" | "session" | "brief";
  id?: string;
  name: string;
}

export type PendingStatus = "open" | "done" | "ignored" | "snoozed";

export interface PendingLink {
  kind: "proposal" | "task";
  id: string;
}

export interface PendingItem {
  id: string;
  source: PendingSource;
  title: string;
  context?: string;
  options?: string[];
  createdAt: number;
  blocking: boolean;
  status: PendingStatus;
  conclusion?: string;
  resolvedAt?: number;
  messageId?: string;
  pal?: string;
  questionId?: string;
  approvalId?: string;
  remindedAt?: number;
  link?: PendingLink;
}

export type GoalState = "tracking" | "waiting" | "done" | "paused";

export interface GoalProgress {
  at: number;
  text: string;
}

export interface Watch {
  id: string;
  title: string;
  kind: "check" | "schedule";
  instruction: string;
  intervalMinutes?: number;
  at?: string[];
  dayOfMonth?: number;
  cron?: string;
  enabled: boolean;
  createdBy: "agent" | "user";
  createdAt?: number;
  lastCheckedAt?: number;
  lastTriggeredAt?: number;
  skipIfActiveMinutes?: number;
  cursor?: string;
  recentKeys?: string[];
  firedSlots?: string[];
  lastResult?: { at: number; ok: boolean; reason?: string };
  state?: GoalState;
  progress?: string;
  progressAt?: number;
  ratio?: number;
  outcome?: string;
  history?: GoalProgress[];
}

export interface ArtifactFile {
  path: string;
  size: number;
}

export interface Artifact {
  id: string;
  title: string;
  type: string;
  mainFile: string;
  pinned: boolean;
  folder: string;
  source?: string;
  updatedAt: number;
  files: ArtifactFile[];
  path: string;
  view: "file" | "page" | "images" | "folder";
  missing?: boolean;
}

export interface ArtifactReadResult {
  content: string;
  mediaType: string;
  size: number;
  offset: number;
  eof: boolean;
  path: string;
}

export interface PairedDevice {
  deviceId: string;
  label: string;
  platform?: "ios" | "mac" | "web";
  pairedAt: number;
  lastSeen?: number;
  online: boolean;
  current: boolean;
}

export interface WaitingWords {
  count: number;
  canHandleNow: boolean;
}

export interface LoginStatus {
  state: "starting" | "waiting" | "invalid" | "checking" | "failed";
  startedAt: number;
  url?: string;
  error?: string;
}

export interface StoppedWork {
  assistant: boolean;
  until?: number;
  agents: { id: string; name: string; until?: number }[];
  schedules: number;
}

export interface AuthStatus {
  state: "expired" | "ok";
  stopped?: StoppedWork;
  signedOut?: boolean;
  since?: number;
  login?: LoginStatus;
}

export interface LoginAccount {
  email?: string;
  organization?: string;
  plan?: string;
  provider?: string;
  apiKeySource?: string;
}

export interface PlanLimit {
  kind: string;
  group: string;
  used: number;
  resetsAt?: number;
  windowMs?: number;
  scope?: string;
}

export interface Credit {
  used: number;
  limit?: number;
  currency?: string;
}

export interface CreditStop {
  kind: string;
  group: string;
  scope?: string;
  used: number;
  resetsAt?: number;
}

export interface UsageStatus {
  state: "loading" | "limits" | "none" | "hidden" | "unsupported";
  limits: PlanLimit[];
  extraUsage?: boolean;
  credit?: Credit;
  useCredit?: boolean;
  guard?: CreditStop;
  account?: LoginAccount;
  at?: number;
  stale?: boolean;
  stopped?: StoppedWork;
}

export interface Status {
  online: boolean;
  busy: boolean;
  activity?: string;
  waiting?: WaitingWords;
  model: string;
  effort?: string;
  sessionId?: string;
  wechat: "off" | "connected" | "expired";
  version: string;
  metAt?: number;
  auth?: AuthStatus;
  contextTokens?: number;
  contextWindow?: number;
  contextPct?: number;
  queued?: QueuedMessage[];
}

export interface SlashCommand {
  name: string;
  description: string;
  argumentHint?: string;
}

export interface SuggestionItem {
  id: string;
  text: string;
  label?: string;
}

export interface MediaGetResult {
  mediaType: string;
  data: string;
}

export interface MediaReadResult {
  data: string;
  size: number;
  mime: string;
  eof: boolean;
}

export interface QueuedMessage {
  id: string;
  text: string;
  clientMsgId?: string;
  at: number;
  attachments?: number;
}

export type PalStatus = "busy" | "idle" | "waiting" | "starting" | "stopped" | "asleep";
export type PalAttention = "working" | "waiting" | "done" | "idle";

export interface Pal {
  id: string;
  name: string;
  cwd: string;
  sessionId: string;
  status: PalStatus;
  activity?: string;
  waiting?: WaitingWords;
  note?: string;
  lastLine?: string;
  pending: number;
  model?: string;
  lastWakeUsd?: number;
  createdBy: "owner" | "palo";
  updatedAt: number;
  attention: PalAttention;
  finishedAt?: number;
  seenAt?: number;
  workspaceId?: string;
  contextPct?: number;
  tasksRunning?: number;
  effort?: string;
  permissionMode?: string;
  folded: boolean;
  openInTerminal?: true;
  queued?: QueuedMessage[];
  harness?: string;
}

export interface PalTask {
  id: string;
  title: string;
  kind: "subagent" | "bg";
  startedAt: number;
  summary?: string;
}

export interface PastPalTask extends PalTask {
  endedAt: number;
  status: "done" | "failed" | "stopped";
}

export interface PalDetail {
  pal: Pal;
  contextTokens?: number;
  contextWindow: number;
  costTotalUsd: number;
  spentToday: number;
  model?: string;
  effort?: string;
  models: { id: string; name: string; efforts: string[] }[];
  modelOption?: string;
  efforts: string[];
  permissionMode: string;
  runningMode?: string;
  permissionModes: string[];
  tasks: PalTask[];
  pastTasks: PastPalTask[];
  lastCompactAt?: number;
}

export interface EarlierItem {
  kind: "ended" | "folded" | "recent";
  key: string;
  id?: string;
  sessionId: string;
  name: string;
  cwd: string;
  at: number;
  workspaceId?: string;
  harness?: string;
}

export interface ModelOption {
  value: string;
  displayName: string;
  description: string;
  efforts: string[];
  resolved?: string;
}

export interface HarnessInfo {
  id: string;
  name: string;
  commandPrefix: string | null;
  login: { kind: "oauth-code" | "api-key" | "none"; account: string; fromPhone: boolean };
  models: ModelOption[];
  efforts: string[];
  permissionModes: string[];
  labels: Record<string, string>;
  features: {
    rewind: boolean;
    restoreFiles: boolean;
    compact: boolean;
    autoCompact: boolean;
    takeOverTerminal: boolean;
    handBackToTerminal: boolean;
    rename: boolean;
    subagents: boolean;
    backgroundTasks: boolean;
    images: boolean;
    files: boolean;
    questions: { multiSelect: boolean; maxOptions: number };
    liveModelSwitch: boolean;
    liveModeSwitch: boolean;
    projectMemory: boolean;
    globalHooks: boolean;
  };
  terminal: { exitCommand: string; resumeCommand: string; newCommand: string };
  memory: { projectFile: string };
}

export interface MemoryFile {
  path: string;
  scope: "core" | "auto";
  size: number;
  updatedAt: number;
  missing?: true;
}

export interface MemoryListResult {
  files: MemoryFile[];
  coreSize?: number;
}

export interface MemoryReadResult {
  content: string;
  updatedAt: number;
}

export interface MemoryWriteResult {
  ok: boolean;
  updatedAt: number;
}

export interface ModelInfo {
  model: string;
  setting?: string | null;
  effort?: string | null;
  models: ModelOption[];
}

export interface TerminalCommandResult {
  command: string;
}

export type FileScope =
  | { kind: "pal"; id: string }
  | { kind: "palo" }
  | { kind: "home" }
  | { kind: "folder"; id: string }
  | { kind: "artifact"; id: string }
  | { kind: "root" };

export interface FileEntry {
  name: string;
  kind: "file" | "dir";
  size: number;
  mtime: number;
}

export interface FileReadResult {
  content: string;
  path: string;
  size: number;
  mediaType: string;
  version?: string;
  truncated?: boolean;
  binary?: boolean;
}

export interface FileSearchHit {
  path: string;
  name: string;
  kind: "file" | "dir";
  size: number;
  mtime: number;
}

export interface FileWriteResult {
  version: string;
  size: number;
  mtime: number;
  conflict?: boolean;
}

export interface FileWatchResult {
  size: number;
  mtime: number;
  lease: number;
}

export interface FileChangedEvent {
  scope: FileScope;
  path: string;
  size: number;
  mtime: number;
  gone?: boolean;
}

export interface OwnerFolder {
  id: string;
  path: string;
  name: string;
  addedAt: number;
}

export interface RecentFolder {
  path: string;
  name: string;
  lastUsedAt: number;
}

export interface FolderBrowseResult {
  path: string;
  parent: string | null;
  entries: FileEntry[];
  truncated: boolean;
}

export type LayoutNode =
  | { type: "leaf"; session: string; w: number; h: number; x: number; y: number }
  | {
      type: "hsplit" | "vsplit";
      w: number;
      h: number;
      x: number;
      y: number;
      children: LayoutNode[];
    };

export interface Workspace {
  id: string;
  name: string;
  memberIds: string[];
  layout: LayoutNode | null;
  createdAt: number;
  updatedAt: number;
}

export type PaneTab =
  | { kind: "pending" }
  | { kind: "files" }
  | { kind: "library" }
  | { kind: "backlog" }
  | { kind: "preview"; path: string; title?: string; scope?: FileScope }
  | { kind: "web"; id?: string; url: string; title?: string }
  | { kind: "artifact"; path: string; title?: string }
  | { kind: string; [k: string]: unknown };

export interface TabsState {
  tabs: PaneTab[];
  active: number;
  open: boolean;
  updatedAt: number;
}

export type BacklogState = "queued" | "doing" | "done";

export interface BacklogItem {
  id: string;
  text: string;
  note?: string;
  state: BacklogState;
  pal?: string;
  palName?: string;
  addedAt?: number;
  doneAt?: number;
}

export interface Backlog {
  folder: string;
  name: string;
  assistant?: boolean;
  editable?: boolean;
  items: BacklogItem[];
}

export interface Settings {
  timezone: string;
  quietHours: { start: string; end: string } | null;
  probeIntervalMinutes: number;
  approvalTimeoutMinutes: number;
  wechatProactive: "off" | "hint" | "full";
  assistantName: string;
  language: "zh" | "en" | "";
  color: string;
  foldDays: number;
  maxAwake: number;
  useCredit: boolean;
}

export interface DirectEndpoints {
  port: number;
  addrs: string[];
}

export interface PairInviteResult {
  link: string;
  expiresAt: number;
}

export interface HostUpdateResult {
  status: string;
  current: string;
  latest?: string;
  detail?: string;
}

export interface HelloResult {
  hostName: string;
  version: string;
  status: Status;
  language: "zh" | "en";
  machineId?: string;
  direct?: DirectEndpoints;
  harnesses?: Record<string, HarnessInfo>;
  harness?: string;
}

export interface SyncResult {
  seq: number;
  messages: ChatMessage[];
  tasks: Task[];
  approvals: Approval[];
  questions: Question[];
  pending: PendingItem[];
  watches: Watch[];
  artifacts: Artifact[];
  settings: Settings;
  status: Status;
  workspaces: Workspace[];
  sessionOrder: string[];
  workbenchTabs: Record<string, TabsState>;
  rewound?: string[];
}

export interface ChatDeltaEvent {
  id: string;
  pal?: string;
  delta: string;
  text: string;
  done?: boolean;
}
