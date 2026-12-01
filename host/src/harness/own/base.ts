// What a harness that isn't Claude Code has in common in Palo (Antigravity,
// DeepSeek Harness): Palo keeps its conversations (own/transcript.ts), it has
// no going back, no terminal handoff and no list of its own live sessions, its
// login is done on the computer, and its tools are named as Palo's cards know
// them. Each one gives its process, models, modes and words.
import { join } from "node:path";
import { tools as vocabulary } from "../vocabulary.ts";
import { OwnTranscripts } from "./transcript.ts";
import { ToolBridge } from "./toolBridge.ts";
import type { Harness, HarnessAuth, HarnessCapabilities, HarnessDriver, HarnessSettings, MemoryLocator, ModelOption, Rewinder, SessionDirectory, SessionInfo, SessionRef } from "../types.ts";

export interface OwnHarnessParts {
  id: string;
  name: string;
  /** Its models before any of its sessions has said (the first is the default). */
  models: ModelOption[];
  efforts: string[];
  permissionModes: string[];
  defaultPermissionMode: string;
  /** Words for its own mode and depth ids, in the host's language. */
  labels: Record<string, string>;
  projectFile: string;
  questions: { multiSelect: boolean; maxOptions: number };
  liveModelSwitch: boolean;
  /** The context window when it hasn't said. */
  contextWindow: number;
  /** Prices per million tokens by model, when it doesn't say what a turn cost. */
  prices?: (model: string | undefined) => { input: number; output: number; cacheRead: number } | undefined;
  /** Its words for a login that ran out / a used-up allowance. */
  loginFailure: RegExp;
  limit: RegExp;
}

export abstract class OwnHarness implements Harness {
  readonly id: string;
  readonly tools = vocabulary;
  readonly transcripts: OwnTranscripts;
  readonly bridge: ToolBridge;
  readonly history;
  private seenModels: ModelOption[] | null = null;

  constructor(
    protected parts: OwnHarnessParts,
    o: { state: string; run: string },
  ) {
    this.id = parts.id;
    this.transcripts = new OwnTranscripts(join(o.state, "transcripts", parts.id));
    this.bridge = new ToolBridge(join(o.run, `tools-${parts.id}.sock`));
    this.history = this.transcripts.store({ prices: parts.prices });
  }

  abstract readonly driver: HarnessDriver;
  /** It's installed here (and, as far as Palo can tell, signed in). */
  abstract available(): boolean;

  /** Its sessions said which models it has: those, from now on. */
  heardModels(models: ModelOption[]): void {
    if (models.length) this.seenModels = models;
  }

  capabilities(): HarnessCapabilities {
    const p = this.parts;
    return {
      id: p.id,
      name: p.name,
      commandPrefix: "/",
      login: { kind: "none", account: p.name, fromPhone: false },
      models: this.seenModels ?? p.models,
      efforts: [...p.efforts],
      permissionModes: [...p.permissionModes],
      labels: p.labels,
      features: {
        rewind: false,
        restoreFiles: false,
        compact: true,
        autoCompact: true,
        takeOverTerminal: false,
        handBackToTerminal: false,
        rename: false,
        subagents: false,
        backgroundTasks: false,
        images: true,
        files: true,
        questions: p.questions,
        liveModelSwitch: p.liveModelSwitch,
        liveModeSwitch: true,
        projectMemory: false,
        globalHooks: false,
      },
      terminal: { exitCommand: "", resumeCommand: "", newCommand: "" },
      memory: { projectFile: p.projectFile },
    };
  }

  readonly rewind: Rewinder = {
    chain: (ref) => ({ sessionId: ref.sessionId, entries: [], chain: [] }),
    ownerChain: (ref) => ({ sessionId: ref.sessionId, entries: [], chain: [] }),
    find: () => null,
    keptIds: () => new Set(),
    needsCopy: () => false,
    copy: () => Promise.reject(new Error("unsupported")),
    renamed: () => new Map(),
    canRestoreFiles: () => false,
    ownerWords: () => null,
    dropped: () => [],
  };

  // Its conversations opened in its own app or CLI, to take over (each harness reads its own).
  readonly sessions: SessionDirectory = {
    live: () => [],
    recent: { list: (o) => this.listSessions(o), info: (id) => this.sessionInfo(id) },
    rename: async () => {},
    resumeCommand: () => "",
    terminalRun: () => {
      throw new Error("unsupported");
    },
    adopting: (ref) => this.adoptSession(ref),
    nativeId: (id) => this.nativeId(id),
  };

  /** Its conversations, newest first (at most `limit`). */
  protected async listSessions(_o: { limit: number }): Promise<SessionInfo[]> {
    return [];
  }

  /** One of them, read afresh. */
  protected async sessionInfo(_sessionId: string): Promise<SessionInfo | undefined> {
    return undefined;
  }

  /** Refuses one in use; copies its conversation into Palo's transcript under the same id. */
  protected async adoptSession(_ref: SessionRef): Promise<void> {
    throw new Error("unsupported");
  }

  protected nativeId(sessionId: string): string | null {
    return sessionId;
  }

  get settings(): HarnessSettings {
    const p = this.parts;
    return {
      defaultEffort: () => undefined,
      defaultPermissionMode: () => p.defaultPermissionMode,
      permissionModes: p.permissionModes,
      efforts: p.efforts,
      contextWindow: (_model, _tokens, reported) => reported || p.contextWindow,
      startError: (raw) => raw.trim().split("\n").slice(-3).join("\n"),
      peerWrap: (name, text) => `[${name}] ${text}`,
    };
  }

  readonly memory: MemoryLocator = {
    autoMemoryDir: (cwd) => join(cwd, ".palo", "memory"),
    agentMemoryDir: (cwd) => join(cwd, ".palo", "memory"),
    projectFiles: [],
  };

  get auth(): HarnessAuth {
    const p = this.parts;
    return {
      isFailure: (text) => !!text && p.loginFailure.test(text),
      isLimit: (text) => (text && p.limit.test(text) ? {} : null),
      loggedIn: async () => this.available(),
      stamp: async () => null,
      account: async () => null,
      logout: async () => false,
      spawnLogin: () => {
        throw new Error("unsupported");
      },
    };
  }
}
