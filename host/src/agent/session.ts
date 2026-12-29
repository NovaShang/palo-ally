// One AgentSession for the assistant and every agent (docs/harness-adapter-design.md
// §1.3, step 13): its harness process (ProcessHost), the owner's messages in
// flight (TurnLedger), its turns, where its words go (OutputSink), its tasks (TaskProjection), its open tool
// calls and what it's doing, chosen by its
// flags. The assistant (conversation.ts) and an agent (palSession.ts) are
// this with their flags and what only each has: the assistant's
// host-initiated queue with its pieces (WeChat, an Ally's gated turn, idle
// compaction) and its runtime record; an agent's record, list line and cards.
//
// One turn model, its differences flags (flags.ts): who opens a turn
// (`turns`: the host or the harness), whose ids its replies carry
// (`replyIds`), whether a reply's text blocks are one message or several
// (`textBlocks`), whether a turn the harness started on its own closes when it
// goes quiet (`implicitQuiet`), whether a subagent's output is the session's
// (`subagentTurns`). What's done to a session is written once too: 停止
// (stopWork, flag `stop`),
// 回到这里重来 (goBack) and its model and depth (setModel); where they differ
// by how its process is started, `startMode` says. What each does at the
// edges of a turn or of these (its record, its cards, its pushes, what goes
// next) it says through the hooks below.
//
// When its work is over: a result ends a turn, and it's busy until the
// owner's words in flight are answered. A result may leave out words it
// answered, or never come; so the words the harness itself says are done
// count too, and when it says it's idle (event `state`) nothing it had is
// left on (harnessIdle).
import { randomUUID } from "node:crypto";
import { activityBackground, describeActivity } from "../copy.ts";
import type { FilesRewound, Harness, HarnessEvent, ImageInput, LimitHit, MainSession, RewindChain, RewindPoint, Rewinder, SessionRef } from "../harness/types.ts";
import { t as tr } from "../i18n/index.ts";
import { type PendingRewind, rewindBusy, rewindNoFiles, rewindNotFound } from "../rewind.ts";
import type { ChatMessage } from "../types.ts";
import { newId, sleep } from "../util.ts";
import type { AgentFlags } from "./flags.ts";
import type { OutputSink } from "./outputSink.ts";
import { ProcessHost, type ProcessHostDeps, type ProcessRecord } from "./processHost.ts";
import type { TaskProjection } from "./taskProjection.ts";
import { type Turn, type TurnEnd, timing } from "./turn.ts";
import { TurnLedger } from "./turnLedger.ts";
import { stripSkip } from "./skip.ts";

/** The harness session it goes on in, as its record keeps it (the assistant's runtime.json, an agent's pals.json). */
export interface KeptSession {
  sessionId?: string;
  // 回到这里重来 (docs/rewind-prd.md §4.1): sessionId is a fork of `from` that
  // the harness hasn't written yet; each start forks it until it has.
  rewind?: PendingRewind;
}

/** 回到这里重来, done: the conversation it was and the message it went back to, and the session it goes on in. */
export interface WentBack {
  conv: RewindChain;
  point: RewindPoint;
  from: string;
  to: string;
  copied: boolean; // `to` is a copy made now (the point is before the last compaction), not a fork to be made
}

export interface SessionParts<T extends TaskProjection, S extends OutputSink> {
  /** What of its process is kept with its record (an agent's PalRecord; the assistant keeps none). */
  record: ProcessRecord;
  process: ProcessHostDeps;
  /** The harness it runs on. */
  harness: Harness;
  kept: KeptSession;
  /** Writes what's kept. */
  keep: () => void;
  /** The folder it works in (its conversation is kept under it). */
  cwd: () => string;
  out: S;
  tasks: T;
}

/** What it keeps with each of the owner's messages in flight: the words, and where they came from (the host's turns read it). */
export type InFlight = { text: string; images?: ImageInput[]; origin?: Turn["origin"]; wechat?: Turn["wechat"]; sentAt?: number };

const HANDLE_NOW_MS = 5_000; // 立刻处理: how long what holds the turn may take to go to the background
const STOP_SETTLE_MS = 250; // a stopped turn not ended by the harness by then is ended here (stop "settle")

/** A model and/or thinking depth for its next turns: the ones asked for (null: back to the default). */
export interface ModelChoice {
  model?: string | null;
  effort?: string | null;
}

/** Where a limit of the plan stands, as the process says. */
export type LimitEvent = Extract<HarnessEvent, { type: "limit" }>;

export type ResultEvent = Extract<HarnessEvent, { type: "result" }>;

export abstract class AgentSession<P extends InFlight, T extends TaskProjection = TaskProjection, S extends OutputSink = OutputSink> {
  /** Its harness process. */
  protected readonly host: ProcessHost;
  /** The owner's words sent to the harness and not yet answered, by uuid. */
  protected readonly pending = new TurnLedger<P>();
  protected readonly harness: Harness;
  private readonly kept: KeptSession;
  private readonly keep: () => void;
  private readonly cwd: () => string;
  private readonly sessionName: () => string;
  /** Where its words go: the assistant's chat log, or events carrying an agent's id. */
  protected readonly out: S;
  /** Its subagents and background tasks. */
  protected readonly taskView: T;
  /** Every tool call without a result yet (subagents' too): id → name. */
  protected readonly openTools = new Map<string, string>();
  protected lastEventAt = 0;
  /** What it's doing right now, in words (empty: nothing to say). */
  activity = "";

  // ---- its turn ----
  /** The turn the harness is answering now (null: none open). */
  protected current: Turn | null = null;
  /** The open turn's own tool calls (the main thread's) without a result yet. */
  protected readonly turnTools = new Set<string>();
  /** What the harness said of the words it was given and hasn't answered by a result: being read, or done with. */
  private readonly wordStates = new Map<string, "read" | "done">();
  /** It says where words it was given stand (every harness here does; one that doesn't, only its results tell). */
  private tellsWords = false;
  /** The harness says it has nothing on (only one that says so; else its results alone tell). */
  private harnessIdle = false;
  /** A result ended a turn with words it didn't list still open: the ones it had read by then, and how it ended. */
  private leftOpen: { read: Set<string>; ok: boolean; stopped: boolean } | null = null;
  private takenTimer: ReturnType<typeof setTimeout> | null = null;
  /** The last events, for the log when a turn's end was missed. */
  private readonly trail: string[] = [];
  /** Messages put in that wait for a step of the open turn to end (uuid → since when). */
  private readonly waitingWords = new Map<string, number>();
  /** The harness' tasks for tool calls in the foreground that can go on in the background: task → tool call. */
  private readonly frontTasks = new Map<string, string>();
  private movedWaiters: (() => void)[] = [];
  /** The open turn's text blocks, as written. */
  protected texts: string[] = [];
  /** 停止 was asked during the open turn. */
  protected interrupted = false;
  /** A stopped turn was ended here: what's left of it doesn't open a turn or say what it's doing. */
  protected windingDown = false;
  /** The plan's limits its process says are used up, by kind; and whether it speaks of limits at all. */
  private readonly usedUpLimits = new Map<string, LimitHit>();
  private limitsSaid = false;
  /** When it last went from idle to busy. */
  protected workSince = 0;
  /** Ids already shown (followTranscript: a line read from the transcript isn't shown twice). */
  protected readonly emitted = new Set<string>();
  /** A reply's text so far, by its id (textBlocks "joined": its blocks are one message). */
  private readonly replies = new Map<string, string>();
  private implicitTimer: ReturnType<typeof setTimeout> | null = null;
  private turnEndWaiters: (() => void)[] = [];

  constructor(
    readonly flags: AgentFlags,
    parts: SessionParts<T, S>,
  ) {
    this.host = new ProcessHost(flags, parts.record, parts.process);
    this.harness = parts.harness;
    this.kept = parts.kept;
    this.keep = parts.keep;
    this.sessionName = parts.process.name;
    this.cwd = parts.cwd;
    this.out = parts.out;
    this.taskView = parts.tasks;
  }

  /** Its conversation as the harness keeps it (none before its first turn). */
  get ref(): SessionRef | undefined {
    const { sessionId } = this.kept;
    return sessionId ? { sessionId, cwd: this.cwd() } : undefined;
  }

  // ---------------- what each says about itself ----------------

  /** What it's called in the log. */
  protected abstract label(): string;

  /** What it shows changed (the assistant's status line, an agent's line in the list). */
  protected abstract changed(): void;

  /** It did something worth showing now (an agent's line also says when). */
  protected touched(): void {
    this.changed();
  }

  protected now(): number {
    return Date.now();
  }

  protected abstract log(s: string): void;

  /** A permission prompt or a question of its own is waiting for the owner. */
  abstract waitingOnOwner(): boolean;

  /** A harness event, before its turn sees it: what each keeps of it (its model, mode, effort, commands, compaction, an error). */
  protected sessionEvent(_e: HarnessEvent): void {}

  /** A turn began. */
  protected turnBegan(_turn: Turn): void {}

  /** A text block of the main thread was written (and shown, unless its turn is host-initiated). */
  protected said(_turn: Turn | null, _text: string): void {}

  /** A result came, before it settles anything (`stopped`: the turn was stopped, its error is the stop). */
  protected resultIn(_e: ResultEvent, _turn: Turn | null, _stopped: boolean): void {}

  /** A turn is over: what each does with it (its cost and record, pushes, what goes next). */
  protected turnEnded(_turn: Turn | null, _end: TurnEnd<P>): void {
    this.touched();
  }

  /** 停止: what of it waits is dropped (its open cards answered no, what's queued). */
  protected dropWaiting(_by: string): void {}

  /** Something else of it than a turn or words in flight keeps it from going back (回到这里重来). */
  protected abstract occupied(): boolean;

  /** Refuses a message it can't go back to (besides one that isn't there). */
  protected refusePoint(_conv: RewindChain, _point: RewindPoint): void {}

  /** Refuses to go back while another process holds the session (exclusive). */
  protected refuseHeld(_sessionId: string): Promise<void> {
    return Promise.resolve();
  }

  /** Its files as they were before the message `uuid` of the session (fileCheckpoints). */
  protected filesBack(_sessionId: string, _uuid: string): Promise<FilesRewound> {
    return Promise.resolve({ canRewind: false });
  }

  /** Why it couldn't be copied, as the owner is told. */
  protected copyFailed(e: unknown): unknown {
    return e;
  }

  /** It has gone back: what each keeps besides the session it goes on in (written right after). */
  protected wentBack(_w: WentBack): void {}

  /** A model and/or depth was chosen: kept where its record is (config.json, an agent's record). */
  protected abstract choose(o: ModelChoice): void;

  /** Its process didn't take a live switch. */
  protected switchFailed(_what: string, e: unknown): void {
    throw e;
  }

  /** Its process said where a limit of the plan stands. */
  protected limitHeard(_e: LimitEvent): void {}

  /** A turn's end is settled: by its result, or by the harness being done with its words or idle (`ok`: it didn't fail). */
  protected settled(_ok: boolean, _stopped: boolean): void {}

  /** Words in flight turned out answered after their turn had ended (the host's turns): what waited on them may go. */
  protected wordsAnswered(): void {}

  // ---------------- what it's doing ----------------

  protected setActivity(a: string | null): void {
    // (a stopped turn winding down doesn't say what it's doing)
    if (a === null || a === this.activity || this.windingDown) return;
    this.activity = a;
    this.changed();
  }

  /** The status line for a main-thread tool; some tools keep the current one. */
  protected setActivityFor(tool: string): void {
    this.setActivity(describeActivity(tool));
  }

  /** A turn is open, or (turns the harness opens) words of the owner wait for one. */
  get busy(): boolean {
    return this.current !== null || (this.flags.turns === "harness" && this.pending.size > 0);
  }

  /** When the work going on now began (0: none is). */
  get workingSince(): number {
    return this.busy ? this.workSince : 0;
  }

  /** How long the work that just ended ran: from when it went busy (0 if never). */
  workedMs(): number {
    return this.workSince ? Math.max(0, this.now() - this.workSince) : 0;
  }

  // ---------------- its turns ----------------

  protected beginTurn(turn: Turn): void {
    if (!this.busy) this.workSince = this.now();
    this.current = turn;
    this.texts = [];
    this.activity = "";
    if (turn.implicit && this.flags.implicitQuiet) this.armImplicitTimer();
    this.turnBegan(turn);
    this.touched();
  }

  /**
   * Words into its harness, each under its uuid, kept as in flight until a
   * result says they were answered. The host's turns: they open one for them
   * if none is open (`turnText`: what it says it's about).
   */
  protected put(words: [uuid: string, meta: P][], proc: () => MainSession, turnText = ""): void {
    for (const [uuid, meta] of words) this.pending.add(uuid, { ...meta, sentAt: this.now() });
    if (this.flags.turns === "host" && !this.current) {
      this.beginTurn({
        text: turnText,
        origin: words[0]![1].origin ?? "app",
        proactive: false,
        wechat: words.map(([, p]) => p.wechat).find(Boolean),
        uuids: words.map(([u]) => u),
      });
    }
    for (const [uuid, p] of words) proc().send(p.text, uuid, p.images);
  }

  /** The turn that output with none open belongs to. */
  private turnFor(): Turn {
    // The harness' own turn: a plain reply.
    if (this.flags.turns === "harness") return { text: "", origin: "app", proactive: false, uuids: this.pending.uuids() };
    if (this.pending.size) {
      // The harness is now answering owner messages it had queued.
      const [first] = this.pending.values();
      const wechat = this.pending.values().find((x) => x.wechat)?.wechat;
      return { text: "", origin: first!.origin ?? "app", proactive: false, wechat, uuids: this.pending.uuids() };
    }
    // The harness started a turn on its own (e.g. a background task finished).
    return { text: "", origin: "system", proactive: true, implicit: true };
  }

  /** Whether this event, with no turn open, opens one. */
  private opens(e: HarnessEvent): boolean {
    // (said while it has nothing on, a command's own output say: no result will end it)
    if (this.harnessIdle && this.flags.turns === "harness") return false;
    switch (e.type) {
      case "init":
        return this.flags.turns === "harness";
      case "assistant_text":
      case "tool_use":
      case "tool_start":
        return !e.parentToolUseId || this.flags.subagentTurns;
      default:
        return false;
    }
  }

  private armImplicitTimer(): void {
    if (this.implicitTimer) clearTimeout(this.implicitTimer);
    this.implicitTimer = setTimeout(() => {
      // Waiting on the owner or on a running tool is not "quiet".
      if (this.current?.implicit && (this.turnTools.size || this.waitingOnOwner())) return this.armImplicitTimer();
      if (this.current?.implicit) {
        this.log("implicit turn went quiet without a result; closing it");
        this.endTurn();
      }
    }, timing.implicitQuietMs);
  }

  /** Where its words in a turn go: the turn's channel (the host's turns), or its page (an agent's). */
  private channelOf(turn: Turn | null): { channel?: ChatMessage["channel"] } {
    return this.flags.turns === "host" ? { channel: turn?.origin ?? "system" } : {};
  }

  /** The turn is over: its result came, it was stopped, it went quiet, its process failed. */
  protected endTurn(end: TurnEnd<P> = {}): void {
    const turn = this.current;
    this.current = null;
    for (const u of turn?.uuids ?? []) if (!this.pending.has(u)) this.wordStates.delete(u);
    this.activity = "";
    this.interrupted = false;
    if (this.implicitTimer) clearTimeout(this.implicitTimer);
    if (this.flags.subagentTurns) {
      this.turnTools.clear();
      this.openTools.clear();
    }
    for (const w of this.turnEndWaiters.splice(0)) w();
    this.turnEnded(turn, end);
  }

  // ---------------- the end of its work, as the harness says it ----------------

  // Where words it was given stand. Being done with them isn't the turn's end
  // (its result comes right after, or came right before): only words left open
  // by a result that came already are settled here.
  private noteWords(uuid: string, state: "read" | "done"): void {
    if (!this.pending.has(uuid) && !this.current?.uuids?.includes(uuid)) return;
    this.wordStates.set(uuid, state);
    const left = this.leftOpen;
    if (state !== "done" || this.current || !left?.read.has(uuid)) return;
    this.log(`${this.label()} had words answered that a result left out (${uuid.slice(0, 8)}); ${this.trail.join(" ")}`);
    this.answer([uuid]);
    this.settleLeft(left.ok, left.stopped);
  }

  /** Words in flight taken off as answered. */
  private answer(uuids: Iterable<string>): P[] {
    const out: P[] = [];
    for (const u of uuids) {
      out.push(...this.pending.consume([u]));
      this.wordStates.delete(u);
      this.waitingWords.delete(u);
    }
    return out;
  }

  // With no turn open, words were taken off: if they were the last, its work is over.
  private settleLeft(ok: boolean, stopped: boolean): void {
    if (this.flags.turns === "host") return this.wordsAnswered();
    if (this.pending.size) return this.touched();
    this.leftOpen = null;
    this.endTurn();
    this.settled(ok, stopped);
  }

  /**
   * The harness went to work, or is idle: then nothing it had is on any more.
   * Normally its result has said so already. Words it hasn't taken yet (sent
   * as it went idle) stay in flight: it's about to.
   */
  private heardState(idle: boolean): void {
    this.harnessIdle = idle;
    if (this.takenTimer) clearTimeout(this.takenTimer);
    this.takenTimer = null;
    if (!idle) return;
    this.windingDown = false;
    this.openTools.clear();
    this.turnTools.clear();
    const turn = this.current;
    const had = this.pending.uuids().filter((u) => this.wordStates.has(u));
    // The host opens a turn as it sends its words: one the harness hasn't got to isn't over.
    const over = !!turn && (this.flags.turns === "harness" || !turn.uuids?.length || turn.uuids.some((u) => this.wordStates.has(u)));
    if (over || had.length) this.missedEnd(over ? turn : null, had);
    const untaken = this.pending.uuids();
    if (!untaken.length) return;
    this.takenTimer = setTimeout(() => {
      this.takenTimer = null;
      const lost = untaken.filter((u) => this.pending.has(u) && !this.wordStates.has(u));
      const turn = this.current;
      const theirs = turn && (this.flags.turns === "harness" || turn.uuids?.some((u) => lost.includes(u)));
      if (lost.length) this.missedEnd(theirs ? turn : null, lost);
    }, timing.takenMs);
    (this.takenTimer as any).unref?.();
  }

  // It's idle with a turn still open here, or with words it had (or never took) unanswered.
  private missedEnd(turn: Turn | null, words: string[]): void {
    const left = this.leftOpen;
    this.log(
      `${this.label()} idle, but ${turn ? "a turn was open" : "no turn was open"} and ${words.length} message(s) unanswered` +
        ` (${words.map((u) => `${u.slice(0, 8)} ${this.wordStates.get(u) ?? "never taken"}`).join(", ")}); ${this.trail.join(" ")}`,
    );
    const stopped = this.interrupted || (left?.stopped ?? false);
    const answered = this.answer(words);
    if (!turn) return this.settleLeft(left?.ok ?? true, stopped);
    if (this.flags.turns === "harness" && this.pending.size) {
      this.current = null;
      this.touched();
      return;
    }
    const ok = left?.ok ?? (words.length > 0 || this.texts.length > 0);
    this.leftOpen = null;
    this.endTurn({ answered });
    this.settled(ok, stopped);
  }

  /** Nothing of the owner's is in flight any more (stopped, or its process ended). */
  protected forgetWords(): void {
    this.pending.clear();
    this.wordStates.clear();
    this.leftOpen = null;
    if (this.takenTimer) clearTimeout(this.takenTimer);
    this.takenTimer = null;
    this.forgetWaiting();
  }

  // ---------------- model and thinking depth ----------------

  /**
   * Model and/or effort for its next turns (checked already: modelChoice.ts).
   * Running: switched live (a turn in progress keeps its own). Not running:
   * only kept, it isn't started; both apply when it next starts.
   */
  async setModel(o: ModelChoice): Promise<void> {
    this.choose(o);
    const proc = this.host.running ? this.host.proc : null;
    if (proc && "model" in o) await proc.setModel(o.model || undefined).catch((e) => this.switchFailed("setModel", e));
    if (proc && "effort" in o) await proc.setEffort(o.effort || undefined).catch((e) => this.switchFailed("setEffort", e));
    this.touched();
  }

  // ---------------- 回到这里重来 (docs/rewind-prd.md) ----------------

  /** A rewind whose fork the harness hasn't written yet (none once it has). */
  pendingRewind(): PendingRewind | undefined {
    const r = this.kept.rewind;
    if (r && this.ref && this.harness.history.exists(this.ref)) {
      delete this.kept.rewind;
      this.keep();
      return undefined;
    }
    return r;
  }

  /**
   * Its conversation as it stands, as the harness keeps it: the session's
   * own, or, gone back and not spoken to since, the old session's up to where
   * it was cut. Oldest first.
   */
  conversationEntries(): RewindChain & { pending?: PendingRewind } {
    const ref = this.ref;
    if (!ref) throw new Error(rewindNotFound());
    const pending = this.pendingRewind();
    return { ...this.harness.rewind.chain(ref, pending), ...(pending ? { pending } : {}) };
  }

  /**
   * Which session its process starts on: the one it's in, resumed; gone back
   * and not written since, a new one forked from the old one after the last
   * entry kept (none: a fresh one); one it has no transcript of yet, that one.
   */
  protected startOn(pending = this.pendingRewind()): { resumeSessionId?: string; sessionId?: string; fork?: { fromSessionId: string; at: string } } {
    const { sessionId } = this.kept;
    // (an agent's session has its id before the harness has written any of it)
    const known = this.flags.history === "chatLog" || (!!this.ref && this.harness.history.exists(this.ref));
    if (!pending && known) return { resumeSessionId: sessionId };
    return { sessionId, ...(pending?.at ? { fork: { fromSessionId: pending.from, at: pending.at } } : {}) };
  }

  private cantGoBackNow(): boolean {
    return this.current !== null || this.pending.size > 0 || !!this.host.starting || !!this.host.sleeping || this.occupied();
  }

  /**
   * Goes back to just before one of the owner's messages: its process ends
   * and the next one is a new session, forked from the entry before that
   * message (past the last compaction, where the harness can't fork: a copy
   * made here), the old one left as it is; its files go back too if asked
   * (fileCheckpoints). Refused while it's at work. A process started awaited
   * ends first, and comes back if it was up; one started by the words that
   * need it goes on until the new session is there, unless words came meanwhile.
   * `done` is called the moment it has gone back, before anything else can happen.
   */
  async goBack(by: Parameters<Rewinder["find"]>[1], o: { restoreFiles?: boolean; done?: (w: WentBack) => void } = {}): Promise<WentBack> {
    // (A turn stopped but still winding down is no matter: its process ends here.)
    if (this.cantGoBackNow()) throw new Error(rewindBusy());
    const rw = this.harness.rewind;
    const conv = this.conversationEntries();
    const { sessionId } = conv;
    const point = rw.find(conv, by);
    if (!point) throw new Error(rewindNotFound());
    this.refusePoint(conv, point);
    if (o.restoreFiles && !(this.flags.fileCheckpoints && rw.canRestoreFiles(conv, point.uuid))) throw new Error(rewindNoFiles());
    if (this.flags.exclusive) await this.refuseHeld(sessionId);
    const awaited = this.flags.startMode === "awaited";
    const awake = awaited && (this.host.running || this.host.restarting || this.host.queued);
    const backUp = () => this.host.start().catch((e) => this.log(`${this.label()} couldn't start again: ${e instanceof Error ? e.message : e}`));
    if (awaited) await this.host.shutdown();
    if (o.restoreFiles) {
      const r = await this.filesBack(sessionId, point.uuid);
      if (!r.canRewind) {
        this.log(`${this.label()} files not restored (${r.error ?? "no reason"})`);
        if (awake) await backUp();
        throw new Error(rewindNoFiles());
      }
    }
    let to: string = randomUUID();
    const copied = rw.needsCopy(conv, point);
    if (copied) {
      try {
        to = await rw.copy({ sessionId, cwd: this.cwd() }, point.at!, this.sessionName());
      } catch (e) {
        if (awake) await backUp();
        throw this.copyFailed(e);
      }
    }
    if (!awaited) {
      // (The conversation may have moved meanwhile.)
      if (this.cantGoBackNow()) throw new Error(rewindBusy());
      this.host.close();
    }
    if (copied) delete this.kept.rewind;
    else this.kept.rewind = { from: sessionId, at: point.at, cut: point.uuid };
    this.kept.sessionId = to;
    const w = { conv, point, from: sessionId, to, copied };
    this.wentBack(w);
    this.keep();
    this.touched();
    o.done?.(w);
    if (awake) await backUp();
    return w;
  }

  // ---------------- 停止 ----------------

  /**
   * Ends what it's doing: what waits is dropped, the harness interrupted, its
   * turn ended and the owner's words in flight with it. How is its flag
   * (`stop`): "cut" is over when this returns, a process that can't be
   * interrupted (a tool that never returns) closed; "settle" gives the harness
   * a moment to end it itself.
   */
  protected stopWork(by: string): void | Promise<void> {
    const settle = this.flags.stop === "settle";
    this.dropWaiting(by);
    const proc = this.host.proc;
    if (settle) {
      this.changed();
      if (!this.busy || !proc) return;
      this.interrupted = true;
    }
    const ended = settle ? this.turnEnds() : null;
    void proc?.interrupt();
    if (!ended) {
      this.cutTurn();
      this.changed();
      return;
    }
    return Promise.race([ended, sleep(STOP_SETTLE_MS)]).then(() => {
      if (this.interrupted && proc === this.host.proc) this.cutTurn();
    });
  }

  // The stopped turn ends here: nothing stays blocked, the next words work as usual.
  private cutTurn(): void {
    if (!this.busy) return;
    this.forgetWords();
    this.endTurn();
    if (this.flags.stop === "cut") this.host.close();
    else this.windingDown = true;
  }

  /** Resolves when the open turn ends (or its process does). */
  private turnEnds(): Promise<void> {
    return new Promise<void>((r) => this.turnEndWaiters.push(r));
  }

  /** Its process ended (restart "backoff"): its turn and whatever was going on in it end too. */
  protected processDown(): void {
    this.current = null;
    this.forgetWords();
    this.harnessIdle = false;
    this.openTools.clear();
    this.turnTools.clear();
    // what was still running ends with its process
    this.taskView.processEnded();
    this.activity = "";
    this.windingDown = false;
    for (const w of this.turnEndWaiters.splice(0)) w();
  }

  // ---------------- 立刻处理 ----------------
  //
  // Words that come while a step runs are read when it ends. When every step
  // that holds the turn is one the harness can let go on in the background (a
  // command, a subagent; not an MCP tool), the owner can have that done, so
  // they are read now and nothing is lost.

  /** The owner's words it hasn't read yet, and whether 立刻处理 would have them read. */
  waiting(): { count: number; canHandleNow: boolean } | undefined {
    if (!this.waitingWords.size || !this.current) return undefined;
    return { count: this.waitingWords.size, canHandleNow: this.movable() };
  }

  private movable(): boolean {
    if (!this.turnTools.size || !this.host.proc?.backgroundSteps) return false;
    const front = new Set(this.frontTasks.values());
    for (const id of this.turnTools) if (!front.has(id)) return false;
    return true;
  }

  /** 立刻处理: what holds the turn goes on in the background. Says so when it couldn't. */
  async handleNow(): Promise<void> {
    const proc = this.host.proc;
    if (!this.waitingWords.size) return; // read meanwhile
    if (!proc?.backgroundSteps || !this.movable()) throw new Error(tr("session.cantHandleNow"));
    const held = [...this.turnTools];
    // (What it answers doesn't say whether anything moved: the steps ending does.)
    await proc.backgroundSteps();
    const until = this.now() + HANDLE_NOW_MS;
    while (held.some((id) => this.turnTools.has(id)) && this.waitingWords.size && this.now() < until) {
      await Promise.race([new Promise<void>((r) => this.movedWaiters.push(r)), sleep(100)]);
    }
    if (held.some((id) => this.turnTools.has(id)) && this.waitingWords.size) throw new Error(tr("session.cantHandleNow"));
  }

  private trackWaiting(e: HarnessEvent): void {
    const before = JSON.stringify(this.waiting() ?? null);
    if (e.type === "words") {
      if (e.state === "queued" && this.pending.has(e.uuid) && this.current) this.waitingWords.set(e.uuid, this.now());
      else if (e.state !== "queued") this.waitingWords.delete(e.uuid);
    } else if (e.type === "task_started" && e.toolUseId && e.background !== true) this.frontTasks.set(e.taskId, e.toolUseId);
    else if (e.type === "task_backgrounded" || e.type === "task_notification") this.frontTasks.delete(e.taskId);
    else if (e.type === "tool_result" && !e.parentToolUseId) {
      for (const [task, tool] of this.frontTasks) if (tool === e.toolUseId) this.frontTasks.delete(task);
    } else if (e.type === "result") {
      for (const u of e.consumedUuids ?? []) this.waitingWords.delete(u);
    } else return;
    if (JSON.stringify(this.waiting() ?? null) !== before) this.touched();
    for (const w of this.movedWaiters.splice(0)) w();
  }

  private forgetWaiting(): void {
    this.waitingWords.clear();
    this.frontTasks.clear();
    for (const w of this.movedWaiters.splice(0)) w();
  }

  // ---------------- a limit of the plan used up ----------------

  /**
   * The used-up limit a failed turn failed on; null: it failed otherwise (a
   * busy server says rate_limit too). What its process said of the limits
   * decides; one that said nothing of them, the error's own words (those
   * also when the error has no kind: a crash while a limit is used up isn't one).
   */
  protected usedUp(text: string, category?: string): LimitHit | null {
    if (category && category !== "rate_limit") return null;
    const words = this.harness.auth.isLimit(text);
    if (!category && !words) return null;
    if (!this.limitsSaid) return words;
    const now = this.now();
    for (const [key, l] of this.usedUpLimits) if (l.resetsAt !== undefined && l.resetsAt <= now) this.usedUpLimits.delete(key);
    return [...this.usedUpLimits.values()].at(-1) ?? null;
  }

  // ---------------- harness events ----------------

  // The last events by name, each once in a row, words with whose (no contents).
  private follow(e: HarnessEvent): void {
    const s =
      e.type === "words" ? `${e.uuid.slice(0, 8)}:${e.state}` : e.type === "state" ? (e.idle ? "idle" : "running") : e.type === "result" ? `result(${e.consumedUuids?.map((u) => u.slice(0, 8)).join(",") ?? "none listed"})` : e.type;
    if (this.trail.at(-1) === s) return;
    this.trail.push(s);
    if (this.trail.length > 24) this.trail.shift();
  }

  onHarnessEvent(e: HarnessEvent): void {
    this.lastEventAt = this.now();
    if (e.type === "tool_use") this.openTools.set(e.id, e.name);
    else if (e.type === "tool_result") this.openTools.delete(e.toolUseId);
    this.trackWaiting(e);
    this.follow(e);
    if (e.type === "words") {
      this.tellsWords = true;
      if (e.state !== "queued") this.noteWords(e.uuid, e.state);
      return;
    }
    if (e.type === "state") return this.heardState(e.idle);
    if (e.type === "limit") {
      this.limitsSaid = true;
      const key = `${e.kind ?? ""}/${e.scope ?? ""}`;
      if (e.blocked) this.usedUpLimits.set(key, { ...(e.kind ? { kind: e.kind } : {}), ...(e.scope ? { scope: e.scope } : {}), ...(e.resetsAt ? { resetsAt: e.resetsAt } : {}) });
      else this.usedUpLimits.delete(key);
      this.limitHeard(e);
      return;
    }
    if (e.type === "answering") {
      // The harness names the owner messages a turn answers on its first
      // frames: the host's turn starts with exactly those, instead of guessing.
      if (this.flags.turns === "host" && !this.current) {
        const mine = e.uuids.filter((u) => this.pending.has(u));
        if (mine.length) {
          const first = this.pending.get(mine[0]!)!;
          const wechat = mine.map((u) => this.pending.get(u)!.wechat).find(Boolean);
          this.beginTurn({ text: "", origin: first.origin ?? "app", proactive: false, wechat, uuids: mine });
        }
      }
      return;
    }
    if (e.type === "init" && this.flags.turns === "harness") this.windingDown = false; // a new turn
    this.sessionEvent(e);
    if (!this.current && !this.windingDown && this.opens(e)) this.beginTurn(this.turnFor());
    else if (this.current?.implicit && this.flags.implicitQuiet) this.armImplicitTimer();
    const turn = this.current;
    switch (e.type) {
      case "assistant_text": {
        if (e.parentToolUseId) {
          this.taskView.onEvent(e);
          break;
        }
        this.texts.push(e.text);
        // A reply shows whole, when its text block is written (it isn't streamed).
        if (!turn?.proactive) {
          const id = this.flags.replyIds === "api" ? (e.messageId ?? newId("m_")) : undefined;
          let text = e.text;
          if (this.flags.textBlocks === "joined" && id) {
            const before = this.replies.get(id);
            text = before ? `${before}\n\n${e.text}` : e.text;
            this.replies.set(id, text);
            if (this.replies.size > 50) this.replies.delete(this.replies.keys().next().value!);
          }
          if (id && this.flags.followTranscript) this.emitted.add(id);
          // A reply of only [skip] (a schedule of its own that found nothing new) isn't shown.
          const shown = stripSkip(text);
          if (shown) this.out.message({ id, role: "assistant", kind: "text", text: shown, ...this.channelOf(turn) });
        }
        this.said(turn, e.text);
        break;
      }
      case "tool_start":
      case "tool_use":
        if (e.type === "tool_use") {
          if (!e.parentToolUseId) this.turnTools.add(e.id);
          this.taskView.onEvent(e);
        }
        if (e.parentToolUseId) {
          if (this.flags.subagentTurns && e.type === "tool_use") this.setActivity(activityBackground());
          break;
        }
        this.setActivityFor(e.name);
        break;
      case "tool_result":
        this.turnTools.delete(e.toolUseId);
        this.taskView.onEvent(e);
        break;
      case "task_started":
      case "task_progress":
      case "background_tasks":
      case "task_backgrounded":
      case "task_notification":
        if (this.taskView.onEvent(e)) this.touched();
        break;
      case "result": {
        const stopped = this.interrupted || this.windingDown;
        this.windingDown = false;
        this.resultIn(e, turn, stopped);
        // When the harness doesn't say which it answered: the host's owner
        // turn answered its own, a host-initiated one none; the harness' turn
        // all that were in flight (that it had read, if it says so of words).
        const listed = e.consumedUuids ?? (this.flags.turns === "harness" ? this.pending.uuids().filter((u) => !this.tellsWords || this.wordStates.has(u)) : turn && !turn.proactive ? (turn.uuids ?? []) : []);
        const answered = this.answer(new Set([...listed, ...this.pending.uuids().filter((u) => this.wordStates.get(u) === "done")]));
        this.leftOpen = this.pending.size ? { read: new Set(this.pending.uuids().filter((u) => this.wordStates.has(u))), ok: !e.isError, stopped } : null;
        // its own tool calls end with the turn (a stopped one may not say so)
        for (const id of this.turnTools) this.openTools.delete(id);
        this.turnTools.clear();
        if (this.flags.turns === "harness" && this.pending.size) {
          // more of the owner's words to answer: the next turn goes on with them
          this.current = null;
          this.touched();
        } else {
          this.endTurn({ costUsd: e.costUsd, contextTokens: e.contextTokens, ...(e.isError ? { error: e.text } : {}), errorCategory: e.errorCategory, answered });
        }
        this.settled(!e.isError, stopped);
        break;
      }
    }
  }
}
