// Wire models shared by every channel. Mirrors docs/design.md §5.3 — keep in sync.

export type Channel = "app" | "cli" | "wechat" | "probe" | "schedule" | "system";

export interface ChatMessage {
  seq: number;
  id: string;
  role: "user" | "assistant" | "system";
  kind: "text" | "task" | "approval" | "question" | "notice" | "clipboard" | "ally" | "helper" | "pal_adopt" | "pending";
  text: string;
  channel: Channel;
  ts: number;
  proactive?: boolean;
  taskId?: string;
  approvalId?: string;
  questionId?: string; // kind "question": the choice card it shows
  // kind "pending": one of the owner's pending items (等你的事), surfaced at
  // the bottom of the conversation (its card follows the item's state). On
  // the owner's own message: the item it answers.
  pendingId?: string;
  clientMsgId?: string; // echoed for app-sent messages so clients can merge their optimistic copy
  attachments?: Attachment[]; // images the owner sent with the message
  label?: string; // kind "clipboard": what the copied text is ("地址", "验证码")
  replyTo?: ReplyTo; // the owner quoted part of an earlier message
  card?: MessageCard; // a schedule goal's output (e.g. 晨报): shown as a card titled by the goal
  // kind "ally": words to or from an Ally (docs/allies-prd.md §7.6, §11). "in"
  // is their message as it arrived (role "system"); "out" is the assistant's
  // (role "assistant": a draft card, or sent at once to a 能对话 Ally) or the
  // owner's own words (role "user", from ally.say). The entry (ally.entry /
  // ally.log) has the latest text and status.
  allyId?: string;
  allyName?: string; // the other owner's name; shown as 「<allyName>的助理」
  dir?: "in" | "out";
  entryId?: string;
  author?: AllyAuthor; // kind "ally": who wrote it (§11.2)
  // kind "helper": the assistant proposes a Pal (docs/pals-prd.md §6, the
  // card of docs/sessions-prd.md §6.6); the owner answers with helper.decide.
  // kind "pal_adopt": the assistant proposes taking over a conversation that
  // ended on the computer (docs/pals-prd.md §10); the same helper.decide.
  // The message is sent again (same id and seq) when the proposal's status changes.
  proposal?: HelperProposal | PalAdoptProposal;
  // A Pal's conversation (docs/pals-prd.md §8): the Pal's id. Absent = the
  // assistant's own. A Pal's messages aren't kept in the assistant's
  // conversation: `seq` is their time in ms, and pals.history reads them back.
  pal?: string;
  // In a Pal's conversation, who said a user line that isn't the owner's:
  // the assistant's name for its words, or another session's name.
  from?: string;
  // The owner's message in the assistant's conversation: the uuid Claude Code
  // has it under. Only these can be gone back to (docs/rewind-prd.md §4.2).
  uuid?: string;
  // Gone back to before it (回到这里重来): kept in the log, never sent to clients.
  rewound?: boolean;
  rewoundSeq?: number; // the seq the rewind took (sync tells clients that missed it)
  // Sent again with a change (a proposal card's status): the seq that change
  // took. sync{sinceSeq} gives it again to a client that missed it.
  updatedSeq?: number;
}

export interface ReplyTo {
  messageId: string;
  excerpt: string; // ≤ 300 chars of the quoted text
}

export interface MessageCard {
  title: string;
  goalId?: string;
}

// Something sent along with a message. "image"/"file" live in the media
// store (owner uploads, and assistant sends marked temporary); "artifact"
// points into the library, where it can be found again.
export interface Attachment {
  id: string;
  kind: "image" | "file" | "artifact";
  mediaType: string;
  name?: string;
  size?: number;
  display?: "render" | "attach"; // SendUserFile's hint: show it, or just a file card
  /** A file sent from the computer: where it is there, so the owner can keep it in 成果 (「留着」). */
  path?: string;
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
  // internal linkage (not needed by clients but harmless)
  toolUseId?: string;
  sdkTaskId?: string;
  peer?: string; // handed to an agent (its name), which the host follows; or to another Claude Code session, which it does not
}

export interface TaskActivity {
  ts: number;
  kind: "tool_use" | "tool_result" | "text";
  tool?: string;
  label?: string; // plain words for the step ("跑命令"), from copy.ts
  text: string;
}

export type ApprovalStatus = "pending" | "allowed" | "denied" | "expired";

// A card one of the computer's Claude Code sessions asked for, not the
// assistant itself: "session", one the host doesn't run, through PaloAlly's
// hooks while the owner is away (docs/sessions-prd.md §7); "pal", a Pal
// (docs/pals-prd.md §7.4), always.
export interface CardSource {
  kind: "session" | "pal";
  id: string; // the session's id (CCSession.id), or the Pal's (Pal.id)
  name: string;
}

export interface Approval {
  id: string;
  tool: string;
  title: string;
  detail: string;
  taskId?: string;
  careful: boolean; // the harness marked this prompt as needing care (defaultToNo)
  status: ApprovalStatus;
  createdAt: number;
  decidedAt?: number;
  decidedBy?: string;
  suggestedScope?: string;
  reason?: string; // the harness' own words for why it asked
  source?: CardSource; // asked by a session on the computer
  // A short line on how it ended when that isn't the owner's answer:
  // 「在电脑上等你」 (the session asks in its terminal now), 「已在电脑上处理」.
  note?: string;
}

// The harness asking the owner to choose (Claude Code's AskUserQuestion).
// Not a permission: the answers go back to the model as the tool's input.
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

/** Claude Code's login, while it's out or being signed in again (auth.ts). */
export interface AuthStatus {
  state: "expired" | "ok"; // ok: a sign-in started while it still worked
  stopped?: StoppedWork; // expired: what stopped for it
  signedOut?: boolean; // the owner signed out from the app (state "expired", which an older app takes it for)
  since?: number; // when it was found expired
  login?: LoginStatus;
}

/** A sign-in from the phone: starting → waiting (the link is out) → checking → gone; invalid: try the code again. */
export interface LoginStatus {
  state: "starting" | "waiting" | "invalid" | "checking" | "failed";
  startedAt: number;
  url?: string; // the authorization page
  error?: string;
}

/** How much of the plan of this computer's login is used (planUsage.ts). loading: not read yet; the rest as the harness says (PlanReport). */
export interface UsageStatus {
  state: "loading" | "limits" | "none" | "hidden" | "unsupported";
  limits: import("./harness/types.ts").PlanLimit[];
  extraUsage?: boolean; // past the limits it goes on, paid by use
  credit?: import("./harness/types.ts").Credit; // extra usage spent this month
  useCredit?: boolean; // settings.useCredit: off, work stops near a limit instead of going on credit (creditGuard.ts)
  guard?: CreditStop; // off, and a limit is near its end: what stopped for it
  account?: import("./harness/types.ts").LoginAccount;
  at?: number; // when the numbers came
  stale?: boolean; // asked since and got no answer
  stopped?: StoppedWork; // what a used-up limit stopped, to go on when it resets
}

/** A limit near its end with 用 credit off (creditGuard.ts). */
export interface CreditStop {
  kind: string;
  group: string;
  scope?: string;
  used: number;
  resetsAt?: number;
}

/** What stopped, and goes on by itself. */
export interface StoppedWork {
  assistant: boolean;
  until?: number; // when the assistant goes on
  agents: { id: string; name: string; until?: number }[];
  schedules: number; // scheduled runs that go again
}

export interface Question {
  id: string;
  items: QuestionItem[];
  taskId?: string;
  status: QuestionStatus;
  createdAt: number;
  // question text → the chosen label(s) (multi-select: "A, B") or the owner's own words
  answers?: Record<string, string>;
  skipped?: string[]; // question texts the owner skipped (no entry in answers)
  answeredAt?: number;
  answeredBy?: string;
  source?: CardSource; // asked by a session on the computer
  note?: string; // see Approval.note
}

// ---- 等你的事: what waits for the owner (pending.ts) ----

// Who put it there: the assistant ("palo"), one of the Pals, a computer
// session (its blocking question or permission prompt), a brief (a schedule
// goal's run), or an Ally.
export interface PendingSource {
  kind: "palo" | "pal" | "session" | "brief" | "ally";
  id?: string; // the Pal's / session's / goal's / Ally's id
  name: string;
}

export type PendingStatus = "open" | "done" | "ignored" | "snoozed";

// One thing the owner has to decide, kept by the host (not remembered by the
// model). `blocking`: a session is actually stopped waiting on it (its
// question or permission prompt); answering the item answers that.
export interface PendingItem {
  id: string;
  source: PendingSource;
  title: string; // one sentence: what the owner must decide
  context?: string; // a sentence or two of background
  options?: string[]; // answers to pick from, when there are some
  createdAt: number;
  blocking: boolean;
  status: PendingStatus;
  conclusion?: string; // when done: what was decided, one line
  resolvedAt?: number; // when it left the open list (done, ignored, snoozed)
  messageId?: string; // the message it came from (看原文)
  pal?: string; // …in this Pal's conversation (absent: the assistant's)
  questionId?: string; // a blocking question (answered through it)
  approvalId?: string; // a blocking permission prompt
  remindedAt?: number; // open a long while: when a brief mentioned it
  link?: PendingLink; // a card it stands for (answering the item answers it; it closes with it)
}

// What else waits on the owner, each kept as an item while it does: a
// proposal card (开吧 / 接管), an Ally draft (发送 / 不发), a task that needs
// the owner. `id`: the proposal's, the Ally entry's, the task's.
export interface PendingLink {
  kind: "proposal" | "allyDraft" | "task";
  id: string;
}

export interface Watch {
  id: string;
  title: string;
  kind: "check" | "schedule";
  instruction: string;
  intervalMinutes?: number;
  at?: string[];
  // schedule with `at`: only on this day of the month (1–31, -1 = the last
  // day); 29–31 fall on a shorter month's last day
  dayOfMonth?: number;
  // A timed schedule, as cron in the owner's zone ("0 9 * * 5"; several
  // joined by "; "). `at` and `dayOfMonth` are given as another way to set
  // it, and kept alongside it when it is one of them (daily, or one day a
  // month), for apps that read only those; any other cron has neither.
  cron?: string;
  enabled: boolean;
  createdBy: "agent" | "user";
  createdAt?: number;
  lastCheckedAt?: number;
  lastTriggeredAt?: number;
  skipIfActiveMinutes?: number;
  // dedupe cursor: opaque state the probe hands back each check
  cursor?: string;
  // keys of recent triggers, to suppress repeats
  recentKeys?: string[];
  // schedule bookkeeping: "YYYY-MM-DD HH:MM" slots already fired
  firedSlots?: string[];
  // check watches: how the last probe attempt went (also set when the probe
  // was skipped, e.g. the day's budget is used up), so nothing fails silently
  lastResult?: { at: number; ok: boolean; reason?: string };
  // What the owner sees: a watch is shown as a 「目标」 with a live progress
  // line and a state. The mechanism above stays as it is.
  state?: GoalState; // defaults: tracking (enabled) / paused (disabled)
  progress?: string; // one short latest-status line, in Chinese
  progressAt?: number;
  ratio?: number; // 0…1, only when the assistant can actually measure it
  outcome?: string; // a short line once done
  history?: GoalProgress[]; // the last few progress lines, newest last
}

export type GoalState = "tracking" | "waiting" | "done" | "paused";

export interface GoalProgress {
  at: number;
  text: string;
}

export interface Artifact {
  id: string;
  title: string;
  type: string;
  mainFile: string;
  pinned: boolean;
  /** The group it is kept under in 成果, "" for none. */
  folder: string;
  /** Who published it: "palo", or the id of the session. Absent for older ones. */
  source?: string;
  updatedAt: number;
  files: { path: string; size: number }[];
  /** Where it is on the computer (absolute): a file, or a folder. */
  path: string;
  /**
   * How it opens: `file` its file; a folder's `page` its mainFile (its
   * index.html, or its one page or document), `images` its pictures one
   * after another, `folder` its files to browse.
   */
  view: "file" | "page" | "images" | "folder";
  /** Its file or folder is no longer there. */
  missing?: boolean;
}

/**
 * One of the owner's devices paired with this computer (device.list,
 * docs/devices-prd.md). `platform` is what the app said in hello (absent
 * until it has connected since); `current` is the device asking.
 */
export interface PairedDevice {
  deviceId: string;
  label: string;
  platform?: "ios" | "mac";
  pairedAt: number;
  lastSeen?: number; // ms; absent: never connected since pairing
  online: boolean; // connected right now
  current: boolean;
}

/** Words put in while a step runs, not read yet; `canHandleNow`: 立刻处理 (chat.handleNow, pals.handleNow) would have them read. */
export interface WaitingWords {
  count: number;
  canHandleNow: boolean;
}

export interface Status {
  online: boolean;
  busy: boolean;
  activity?: string; // what it is doing right now, in plain words (only while busy)
  waiting?: WaitingWords; // busy: the owner's words it hasn't read yet
  model: string; // the model actually running (reported by the harness)
  effort?: string; // chosen effort level; absent = the model's default
  sessionId?: string;
  wechat: "off" | "connected" | "expired";
  version: string;
  metAt?: number; // when the owner first talked to it (first chat message), for 「认识你 N 天」
  auth?: AuthStatus; // Claude Code's login, only while it's out or being signed in again
  contextTokens?: number; // the assistant's context size after its last turn (absent until a turn has reported it)
  contextWindow?: number; // the running model's window, in tokens
  contextPct?: number; // how full its context is, whole percent 0 to 100
}

// ---- Allies (docs/allies-prd.md §6–7) ----

export type AllyKind = "family" | "mine"; // 家人朋友 / 我的

export type AllyStatus = "draft" | "queued" | "sent" | "delivered" | "seen" | "rejected";

// How the owner's assistant answers an Ally (§11.1): "converse" (能对话) it
// replies on its own, every word kept; "review" (每句要你看) every reply is a
// draft card the owner sends.
export type AllyTrust = "converse" | "review";

// Who wrote an exchange (§11.2): that side's owner in their own words, or
// their assistant.
export type AllyAuthor = "owner" | "assistant";

export interface AllySlot {
  start: string; // ISO 8601 with a time zone
  end: string;
}

// One message to or from an Ally. Outgoing: draft → queued → sent →
// delivered → seen, or "rejected" (final; `note` says why in a few words).
// Incoming: delivered → seen. An incoming entry keeps the sender's id.
export interface AllyEntry {
  id: string;
  allyId: string;
  dir: "in" | "out";
  ts: number;
  text: string;
  urgent: boolean;
  slots?: AllySlot[];
  replyTo?: string; // the entry this answers
  status: AllyStatus;
  note?: string;
  // Who wrote it. Out: the owner (ally.say) or the assistant for them. In:
  // the other owner or their assistant (absent from a pre-§11 host: "assistant").
  author: AllyAuthor;
}

export interface AllyInfo {
  id: string;
  kind: AllyKind;
  ownerName: string;
  assistantName: string;
  online: boolean;
  lastSeen: number; // 0 = never reached
  lastEntry?: AllyEntry;
  trust: AllyTrust; // how our assistant answers them
  theirTrust?: AllyTrust; // how theirs answers us, when their host says
}

// ---- Sessions: the computer's Claude Code sessions (docs/sessions-prd.md §7) ----

export type CCSessionKind = "helper" | "terminal" | "background";
export type CCSessionStatus = "busy" | "idle" | "waiting" | "stopped";

export interface CCSession {
  id: string; // Claude Code's session id
  name: string;
  cwd: string;
  kind: CCSessionKind; // "helper" isn't used any more (Pals replaced helpers)
  status: CCSessionStatus;
  waitingFor?: string;
  lastLine?: string;
  contextTokens?: number;
  updatedAt: number;
  // pals.adopt is waiting for it to quit in its terminal (/exit), then it becomes a Pal
  adopting?: boolean;
  // the owner's words sent to it meanwhile (pals.send): they go in once it's taken over
  queued?: { id: string; text: string; clientMsgId?: string; at: number; attachments?: number }[];
}

// ---- Pals (docs/pals-prd.md §8) ----

// "asleep" (§12): idle a while, its process ended; the record stays and the
// next word for it (or pals.wake) resumes it.
export type PalStatus = "busy" | "idle" | "waiting" | "starting" | "stopped" | "asleep";

// A Claude Code session the host runs itself, by resuming its transcript.
export interface Pal {
  id: string;
  name: string; // fixed: the list's, and the name the assistant SendMessages it by
  cwd: string;
  sessionId: string; // Claude Code's (claude --resume <sessionId>)
  status: PalStatus;
  activity?: string; // busy: what it's doing, in plain words
  waiting?: WaitingWords; // busy: words it hasn't read yet
  note?: string; // stopped: why (spending limit, couldn't start, open somewhere else)
  lastLine?: string;
  pending: number; // its cards waiting on the owner
  model?: string;
  lastWakeUsd?: number; // what the first turn after its last wake cost (USD)
  createdBy: "owner" | "palo";
  updatedAt: number;
  // The workbench (docs/workbench-rpc.md §1).
  attention: PalAttention; // working / waiting / done / idle, worked out from status and finishedAt/seenAt; status itself is unchanged
  finishedAt?: number; // when its last turn ended normally (a real turn only)
  seenAt?: number; // when the owner last looked, shared by every device
  workspaceId?: string; // the workspace it belongs to, at most one
  contextPct?: number; // how full its context is, whole percent; absent until a turn has reported it
  tasksRunning?: number; // its subagents and background tasks running now; absent when none
  effort?: string; // chosen effort level; absent = the model's default
  permissionMode?: string; // the permission mode it runs in: what Claude Code reports while it runs, else the one it starts in
  folded: boolean; // not stored: outside any workspace and unused for longer than settings.foldDays
  openInTerminal?: true; // stopped because its session is open in a terminal (or about to be, 在终端打开); it comes back once that quits
  queued?: CCSession["queued"]; // the owner's words sent to it meanwhile: they go in, in order, once it's back
  harness?: string; // the harness it runs on (an id of hello's `harnesses`); absent: Claude Code
}

export type PalAttention = "working" | "waiting" | "done" | "idle";

/** One line of 以前的 (pals.earlier). */
export interface EarlierItem {
  kind: "ended" | "folded" | "recent";
  key: string; // "ended:<sessionId>" | "folded:<palId>" | "recent:<sessionId>"
  id?: string; // folded: the session's id
  sessionId: string;
  name: string;
  cwd: string;
  at: number;
  workspaceId?: string; // ended: the workspace it was in
  harness?: string; // the harness it is on, when not Claude Code's
}

// One line of a session's conversation. "palo": it came through PaloAlly —
// `from` is 「主人」 for the owner's words from the app, or the assistant's
// name for its own. "peer": another session; `from` is its name.
export interface CCMessage {
  id: string;
  ts: number;
  role: "owner" | "assistant" | "peer" | "palo";
  text: string;
  from?: string;
}

export type HelperProposalStatus = "pending" | "created" | "discarded" | "expired";

export interface HelperProposal {
  id: string; // helper.decide's proposalId
  name: string;
  cwd: string;
  duty: string; // what it's for; becomes the Pal's first message
  harness?: string; // the harness it runs on (proposed, then what the owner chose); absent: Claude Code
  status: HelperProposalStatus;
  sessionId?: string; // once created
  palId?: string; // once created: the Pal it became
  note?: string; // why it didn't start, when it didn't
}

// ---- 接管最近的对话 (docs/pals-prd.md §10) ----

// A Claude Code conversation on the computer that ended lately (pals.recent).
export interface RecentSession {
  sessionId: string;
  cwd: string;
  title: string; // its custom title, else Claude Code's summary, else its first words
  lastModified: number; // ms: when its transcript last changed
  size: number; // its transcript's bytes
  harness?: string; // the harness it was opened in, when not Claude Code's (Antigravity's app, DeepSeek Harness)
}

export type PalAdoptStatus = "pending" | "adopted" | "discarded" | "failed" | "expired";

// The assistant's card proposing to take one over (pal_adopt); the owner
// answers with helper.decide.
export interface PalAdoptProposal {
  id: string; // helper.decide's proposalId
  sessionId: string;
  cwd: string;
  title: string;
  status: PalAdoptStatus;
  palId?: string; // adopted: the Pal it became
  note?: string; // failed: why
}

export interface MemoryFile {
  path: string;
  scope: "core" | "auto";
  size: number;
  updatedAt: number;
  /** Listed for the owner to start (an agent's CLAUDE.md), not there yet: reads as empty. */
  missing?: true;
}

export interface AuditEntry {
  ts: number;
  type: string;
  [k: string]: unknown;
}

// ---- Workspaces and the right pane's tabs (docs/workbench-rpc.md §3) ----

/** A tiling layout: ratio rectangles on the unit canvas; the host stores it and checks only the leaves. */
export type LayoutNode =
  | { type: "leaf"; session: string; w: number; h: number; x: number; y: number }
  | { type: "hsplit" | "vsplit"; w: number; h: number; x: number; y: number; children: LayoutNode[] };

export interface Workspace {
  id: string;
  name: string; // "" = not named yet
  memberIds: string[];
  layout: LayoutNode | null;
  createdAt: number;
  updatedAt: number;
}

/** A right-pane tab. Kinds the host doesn't know (a newer app wrote them) are kept as they are. */
export type PaneTab = { kind: "files" } | { kind: "library" } | { kind: "preview"; path: string } | { kind: "web"; url: string } | { kind: "artifact"; path: string } | { kind: string; [k: string]: unknown };

export interface TabsState {
  tabs: PaneTab[];
  active: number;
  open: boolean;
  updatedAt: number;
}

// 待办 (backlog.ts): what the owner wants done and hasn't got to yet, one
// list per folder, shared by the agents working in it. `pal`: who is doing
// it (doing), or who it's meant for (queued); `palName` its name now.
export type BacklogState = "queued" | "doing" | "done";

export interface BacklogItem {
  id: string;
  text: string; // one line: what to do
  note?: string; // a few lines more
  state: BacklogState;
  pal?: string;
  palName?: string;
  addedAt?: number;
  doneAt?: number;
}

// A folder's list, in order: being done, the queue (top first), the done ones.
export interface Backlog {
  folder: string; // absolute
  name: string; // the folder's name
  assistant?: boolean; // the assistant's own folder
  editable?: boolean; // the host answers backlog.update (one from before it doesn't say)
  items: BacklogItem[];
}
