// Antigravity (Google's `agy`), driven through its ACP server (`agy acp`).
// Allowed since Antigravity's terms of 2026-11-30 (§6: wrapping the
// unmodified harness with a third-party UI over ACP, calling it from another
// harness); its login is the owner's own, done in Antigravity on the computer.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { OwnHarness } from "../own/base.ts";
import { AcpSession, acpSessionOf, copiedFrom, setAcpSession, setCopiedFrom, type AcpAgent } from "../acp/session.ts";
import { acpDirectory, type AcpDirectory, type AcpListed } from "../acp/directory.ts";
import { IdeStore, type IdeListed } from "./ideStore.ts";
import { t } from "../../i18n/index.ts";
import type { HarnessDriver, ModelOption, SessionInfo, SessionRef } from "../types.ts";

const EFFORTS = ["low", "medium", "high", "xhigh"];
const MODES = ["default", "accept-edits", "auto", "plan"];

// Its Gemini models, as `agy acp` 1.5.20 lists them (its sessions' own list replaces these).
const MODELS: ModelOption[] = [
  { value: "gemini-4-neon", displayName: "Gemini 4 Neon", description: "", efforts: EFFORTS },
  { value: "gemini-4-carbon", displayName: "Gemini 4 Carbon", description: "", efforts: EFFORTS },
  { value: "gemini-4-hydrogen", displayName: "Gemini 4 Hydrogen", description: "", efforts: EFFORTS },
];

// ACP can't tell whether a conversation is open in Antigravity's own app: one
// that changed in the last minutes may be, and isn't taken over.
export const AGY_QUIET_MS = 10 * 60_000;
const LIST_CACHE_MS = 30_000;

/** Where `agy` is: on PATH, or where Antigravity installs it. */
export function findAgy(): string | null {
  for (const p of [join(homedir(), ".local", "bin", "agy"), "/opt/homebrew/bin/agy", "/usr/local/bin/agy"]) if (existsSync(p)) return p;
  try {
    const out = execFileSync("/bin/sh", ["-lc", "command -v agy"], { encoding: "utf8", timeout: 5000 }).trim();
    return out || null;
  } catch {
    return null;
  }
}

export class AntigravityHarness extends OwnHarness {
  private bin: string | null | undefined;
  readonly driver: HarnessDriver;
  private readonly dir: AcpDirectory;
  private readonly now: () => number;
  private listed: { at: number; list: AcpListed[] } | null = null;
  private listing: Promise<AcpListed[]> | null = null;

  private readonly ide: IdeStore[];

  constructor(o: { state: string; run: string; bin?: string | null; directory?: AcpDirectory; ide?: IdeStore[]; now?: () => number }) {
    super(
      {
        id: "antigravity",
        name: "Antigravity",
        models: MODELS,
        efforts: EFFORTS,
        permissionModes: MODES,
        defaultPermissionMode: "auto",
        labels: { "accept-edits": t("harness.mode.acceptEdits"), auto: t("harness.mode.auto"), default: t("harness.mode.default"), plan: t("harness.mode.plan"), xhigh: t("harness.effort.xhigh") },
        projectFile: "AGENTS.md",
        questions: { multiSelect: true, maxOptions: 6 },
        liveModelSwitch: true,
        contextWindow: 1_048_576,
        loginFailure: /not (logged|signed) in|authenticat|oauth|login required|unauthori[sz]ed/i,
        limit: /quota|rate.?limit|resource.?exhausted|usage limit|429/i,
      },
      o,
    );
    if (o.bin !== undefined) this.bin = o.bin;
    this.dir = o.directory ?? acpDirectory(() => this.binary(), ["acp"]);
    // The IDE's (and desktop app's) own conversations: agy hides them, Palo reads them itself.
    // (The desktop app's and the IDE app's: each keeps its own.)
    this.ide = o.ide ?? ["antigravity", "antigravity-ide"].map((d) => new IdeStore(join(homedir(), ".gemini", d)));
    this.now = o.now ?? Date.now;
    const agent: AcpAgent = {
      command: "",
      args: ["acp"],
      // Its Claude models are left out: Palo runs Claude natively, with all it can do.
      models: (opts) => opts.filter((m) => !/^claude-/i.test(m.value)),
      promptMeta: (append) => ({ antigravity: { systemPrompt: { append } } }),
    };
    this.driver = {
      name: "antigravity",
      startMain: () => {
        throw new Error("the assistant runs on Claude Code");
      },
      startPal: (opts) => {
        const bin = this.binary();
        if (!bin) throw new Error(t("harness.notInstalled", { name: "Antigravity" }));
        const session = new AcpSession({ ...agent, command: bin }, { ...opts, onEvent: (e) => {
          if (e.type === "models") this.heardModels(e.models);
          opts.onEvent(e);
        } }, this.transcripts, this.bridge);
        return session;
      },
      runProbe: () => Promise.reject(new Error("unsupported")),
    };
  }

  private binary(): string | null {
    if (this.bin === undefined) this.bin = findAgy();
    return this.bin;
  }

  available(): boolean {
    return !!this.binary();
  }

  // ---------------- its conversations, to take over ----------------

  private async all(fresh = false): Promise<AcpListed[]> {
    if (!fresh && this.listed && this.now() - this.listed.at < LIST_CACHE_MS) return this.listed.list;
    // (A look that failed isn't tried again for a while either: the list goes on without its conversations.)
    this.listing ??= this.dir
      .list()
      .catch((e) => {
        this.listed = { at: this.now(), list: [] };
        throw e;
      })
      .then((list) => (this.listed = { at: this.now(), list }).list)
      .finally(() => (this.listing = null));
    return this.listing;
  }

  private info(s: AcpListed | IdeListed): SessionInfo {
    return { sessionId: s.sessionId, summary: s.title, lastModified: s.updatedAt, cwd: s.cwd, firstPrompt: "" };
  }

  // The IDE's, read from its files (a store it's writing may fail to read: none, this time).
  private ideList(): (IdeListed & { store: IdeStore })[] {
    try {
      const seen = new Set<string>();
      return this.ide.flatMap((store) => store.list().map((s) => ({ ...s, store }))).filter((s) => !seen.has(s.sessionId) && !!seen.add(s.sessionId));
    } catch {
      return [];
    }
  }

  // agy's own and the IDE's, newest first.
  private async both(fresh = false): Promise<(AcpListed | IdeListed)[]> {
    const cli = await this.all(fresh).catch(() => [] as AcpListed[]);
    const seen = new Set(cli.map((s) => s.sessionId));
    return [...cli, ...this.ideList().filter((s) => !seen.has(s.sessionId))].filter((s) => s.cwd && s.updatedAt).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  protected override async listSessions(o: { limit: number }): Promise<SessionInfo[]> {
    if (!this.available()) return [];
    return (await this.both()).slice(0, o.limit).map((s) => this.info(s));
  }

  protected override async sessionInfo(sessionId: string): Promise<SessionInfo | undefined> {
    if (!this.available()) return undefined;
    const s = (await this.both()).find((x) => x.sessionId === sessionId) ?? (await this.both(true)).find((x) => x.sessionId === sessionId);
    return s ? this.info(s) : undefined;
  }

  // Not touched in the last minutes (it may be open in Antigravity), then its
  // conversation copied once into Palo's transcript. One of agy's own is
  // resumed under the same id; one of the IDE's can't be (agy refuses it), so
  // the agent goes on in a new session that starts with the conversation so far.
  protected override async adoptSession(ref: SessionRef): Promise<void> {
    const ide = this.ideList().find((x) => x.sessionId === ref.sessionId);
    const s = ide ?? (await this.all(true)).find((x) => x.sessionId === ref.sessionId);
    if (!s) throw new Error(t("pals.noSession"));
    const quiet = this.now() - s.updatedAt;
    if (ide?.busy) throw new Error(t("pals.agyBusy"));
    if (quiet < AGY_QUIET_MS) throw new Error(t("pals.agyRecent", { min: Math.max(1, Math.ceil((AGY_QUIET_MS - quiet) / 60_000)) }));
    let entries;
    try {
      entries = ide ? ide.store.load(ide.sessionId) : await this.dir.load(s.sessionId, s.cwd || ref.cwd, s.updatedAt);
    } catch (e) {
      throw new Error(t("pals.adoptReadFailed", { why: e instanceof Error ? e.message : String(e) }));
    }
    this.transcripts.replace(ref, entries);
    if (ide) setCopiedFrom(this.transcripts, ref.sessionId, ide.sessionId);
    else setAcpSession(this.transcripts, ref.sessionId, s.sessionId);
    this.listed = null;
  }

  protected override nativeId(sessionId: string): string | null {
    return acpSessionOf(this.transcripts, sessionId) ?? copiedFrom(this.transcripts, sessionId);
  }
}
