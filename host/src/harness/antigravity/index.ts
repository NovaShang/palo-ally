// Antigravity (Google's `agy`), driven through its ACP server (`agy acp`).
// Allowed since Antigravity's terms of 2026-11-30 (§6: wrapping the
// unmodified harness with a third-party UI over ACP, calling it from another
// harness); its login is the owner's own, done in Antigravity on the computer.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { OwnHarness } from "../own/base.ts";
import { AcpSession, acpSessionOf, setAcpSession, type AcpAgent } from "../acp/session.ts";
import { acpDirectory, type AcpDirectory, type AcpListed } from "../acp/directory.ts";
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

  constructor(o: { state: string; run: string; bin?: string | null; directory?: AcpDirectory; now?: () => number }) {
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

  private info(s: AcpListed): SessionInfo {
    return { sessionId: s.sessionId, summary: s.title, lastModified: s.updatedAt, cwd: s.cwd, firstPrompt: "" };
  }

  protected override async listSessions(o: { limit: number }): Promise<SessionInfo[]> {
    if (!this.available()) return [];
    const list = (await this.all()).filter((s) => s.cwd && s.updatedAt);
    return list.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, o.limit).map((s) => this.info(s));
  }

  protected override async sessionInfo(sessionId: string): Promise<SessionInfo | undefined> {
    if (!this.available()) return undefined;
    const s = (await this.all()).find((x) => x.sessionId === sessionId) ?? (await this.all(true)).find((x) => x.sessionId === sessionId);
    return s?.cwd ? this.info(s) : undefined;
  }

  // Not touched in the last minutes (it may be open in Antigravity), then its
  // conversation replayed once into Palo's transcript; the agent resumes it under the same id.
  protected override async adoptSession(ref: SessionRef): Promise<void> {
    const s = (await this.all(true)).find((x) => x.sessionId === ref.sessionId);
    if (!s) throw new Error(t("pals.noSession"));
    const quiet = this.now() - s.updatedAt;
    if (quiet < AGY_QUIET_MS) throw new Error(t("pals.agyRecent", { min: Math.max(1, Math.ceil((AGY_QUIET_MS - quiet) / 60_000)) }));
    let entries;
    try {
      entries = await this.dir.load(s.sessionId, s.cwd || ref.cwd, s.updatedAt);
    } catch (e) {
      throw new Error(t("pals.adoptReadFailed", { why: e instanceof Error ? e.message : String(e) }));
    }
    this.transcripts.replace(ref, entries);
    setAcpSession(this.transcripts, ref.sessionId, s.sessionId);
    this.listed = null;
  }

  protected override nativeId(sessionId: string): string | null {
    return acpSessionOf(this.transcripts, sessionId);
  }
}
