// Codex (OpenAI's `codex`, open source, Apache-2.0), driven through its app
// server (`codex app-server`, the protocol its own IDE extension and app use).
// Its login is the owner's own (ChatGPT or an API key), done in Codex on the
// computer ($CODEX_HOME, ~/.codex by default).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { OwnHarness } from "../own/base.ts";
import { CodexSession, CODEX_MODES, codexThreadOf, setCodexThread } from "./session.ts";
import { codexDirectory, type CodexDirectory, type CodexListed } from "./directory.ts";
import { t } from "../../i18n/index.ts";
import type { HarnessDriver, ModelOption, SessionInfo, SessionRef } from "../types.ts";

const EFFORTS = ["low", "medium", "high", "xhigh"];

// Its models before it has said (its own list replaces these).
const MODELS: ModelOption[] = [
  { value: "gpt-6.1-terra", displayName: "GPT-6.1 Terra", description: "", efforts: EFFORTS },
  { value: "gpt-6.1-sol", displayName: "GPT-6.1 Sol", description: "", efforts: EFFORTS },
];

// Palo can't tell whether a conversation is open in Codex's own app or CLI:
// one that changed in the last minutes may be, and isn't taken over.
export const CODEX_QUIET_MS = 10 * 60_000;
const LIST_CACHE_MS = 30_000;

export function findCodex(): string | null {
  for (const p of ["/opt/homebrew/bin/codex", "/usr/local/bin/codex", join(homedir(), ".local", "bin", "codex")]) if (existsSync(p)) return p;
  try {
    return execFileSync("/bin/sh", ["-lc", "command -v codex"], { encoding: "utf8", timeout: 5000 }).trim() || null;
  } catch {
    return null;
  }
}

function codexHome(): string {
  return process.env.CODEX_HOME || join(homedir(), ".codex");
}

/** It's signed in: its saved login, or a key in the environment. */
function signedIn(): boolean {
  return !!process.env.OPENAI_API_KEY || !!process.env.CODEX_API_KEY || existsSync(join(codexHome(), "auth.json"));
}

/** The model its config starts conversations on (`model = "…"` at the top of config.toml). */
export function configuredModel(toml: string): string | undefined {
  for (const line of toml.split("\n")) {
    if (/^\s*\[/.test(line)) return undefined;
    const m = line.match(/^\s*model\s*=\s*"([^"]+)"/);
    if (m) return m[1];
  }
  return undefined;
}

function readConfiguredModel(): string | undefined {
  try {
    return configuredModel(readFileSync(join(codexHome(), "config.toml"), "utf8"));
  } catch {
    return undefined;
  }
}

export class CodexHarness extends OwnHarness {
  private bin: string | null | undefined;
  readonly driver: HarnessDriver;
  private readonly dir: CodexDirectory;
  private readonly now: () => number;
  private listed: { at: number; list: CodexListed[] } | null = null;
  private listing: Promise<CodexListed[]> | null = null;

  constructor(o: { state: string; run: string; bin?: string | null; directory?: CodexDirectory; now?: () => number; env?: Record<string, string> }) {
    super(
      {
        id: "codex",
        name: "Codex",
        models: MODELS,
        efforts: EFFORTS,
        permissionModes: [...CODEX_MODES],
        defaultPermissionMode: "workspace-write",
        labels: {
          "read-only": t("harness.mode.readOnly"),
          "workspace-write": t("harness.mode.workspaceWrite"),
          "danger-full-access": t("harness.mode.fullAccess"),
          xhigh: t("harness.effort.xhigh"),
        },
        projectFile: "AGENTS.md",
        questions: { multiSelect: false, maxOptions: 4 },
        liveModelSwitch: true,
        contextWindow: 272_000,
        loginFailure: /not (logged|signed) in|unauthori[sz]ed|401|login required|token.*expired|refresh token/i,
        limit: /usage limit|rate.?limit|quota|429|insufficient_quota/i,
      },
      o,
    );
    if (o.bin !== undefined) this.bin = o.bin;
    this.dir = o.directory ?? codexDirectory(() => this.binary());
    this.now = o.now ?? Date.now;
    this.driver = {
      name: "codex",
      startMain: () => {
        throw new Error("the assistant runs on Claude Code");
      },
      startPal: (opts) => {
        const bin = this.binary();
        if (!bin) throw new Error(t("harness.notInstalled", { name: "Codex" }));
        return new CodexSession({ command: bin, ...(o.env ? { env: o.env } : {}), heardModels: (m) => this.heard(m) }, opts, this.transcripts, this.bridge);
      },
      runProbe: () => Promise.reject(new Error("unsupported")),
    };
    // Its account's models, for the first agent's tile and details (a look in the background).
    if (o.bin !== null && !o.directory && this.available()) {
      this.dir
        .models()
        .then((r) => this.heard(r.models.map((m) => ({ ...m, description: "" }))))
        .catch(() => {});
    }
  }

  // Its models, the one its config starts on first (that's an agent's default).
  private heard(models: ModelOption[]): void {
    const first = readConfiguredModel();
    const i = first ? models.findIndex((m) => m.value === first) : -1;
    this.heardModels(i > 0 ? [models[i]!, ...models.slice(0, i), ...models.slice(i + 1)] : models);
  }

  private binary(): string | null {
    if (this.bin === undefined) this.bin = findCodex();
    return this.bin;
  }

  available(): boolean {
    return !!this.binary() && signedIn();
  }

  // ---------------- its conversations, to take over ----------------

  private async all(fresh = false): Promise<CodexListed[]> {
    if (!fresh && this.listed && this.now() - this.listed.at < LIST_CACHE_MS) return this.listed.list;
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

  private info(s: CodexListed): SessionInfo {
    return { sessionId: s.sessionId, summary: s.title || s.firstPrompt, lastModified: s.updatedAt, cwd: s.cwd, firstPrompt: s.firstPrompt, ...(s.title ? { customTitle: s.title } : {}) };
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

  // Not touched in the last minutes (it may be open in Codex), then its
  // conversation read once into Palo's transcript; the agent resumes it under the same id.
  protected override async adoptSession(ref: SessionRef): Promise<void> {
    const s = (await this.all(true)).find((x) => x.sessionId === ref.sessionId);
    if (!s) throw new Error(t("pals.noSession"));
    const quiet = this.now() - s.updatedAt;
    if (quiet < CODEX_QUIET_MS) throw new Error(t("pals.codexRecent", { min: Math.max(1, Math.ceil((CODEX_QUIET_MS - quiet) / 60_000)) }));
    let entries;
    try {
      entries = await this.dir.load(s.sessionId);
    } catch (e) {
      throw new Error(t("pals.adoptReadFailed", { why: e instanceof Error ? e.message : String(e) }));
    }
    this.transcripts.replace(ref, entries);
    setCodexThread(this.transcripts, ref.sessionId, s.sessionId);
    this.listed = null;
  }

  protected override nativeId(sessionId: string): string | null {
    return codexThreadOf(this.transcripts, sessionId);
  }
}
