// DeepSeek Harness (`dsh`, open source, MIT), driven through its SDK profile
// (`dsh --profile sdk`, stdio JSON-RPC). Its key is the owner's own, set in
// dsh on the computer ($DSH_HOME, ~/.dsh by default).
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { OwnHarness } from "../own/base.ts";
import { DshSession, type DshLaunch } from "./session.ts";
import { DshSessions, lsofHolders, type LockHolders } from "./directory.ts";
import { t } from "../../i18n/index.ts";
import type { HarnessDriver, ModelOption, SessionInfo, SessionRef } from "../types.ts";

const EFFORTS = ["low", "medium", "high", "max"];
const MODES = ["read-only", "workspace-write", "danger-full-access"];

const MODELS: ModelOption[] = [
  { value: "deepseek-v4-pro", displayName: "DeepSeek V4 Pro", description: "", efforts: EFFORTS },
  { value: "deepseek-v4-flash", displayName: "DeepSeek V4 Flash", description: "", efforts: EFFORTS },
];

// DeepSeek's list prices, per million tokens in USD (2026-11; for 今日花费 only: dsh reports tokens, not money).
const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  "deepseek-v4-pro": { input: 0.55, output: 2.19, cacheRead: 0.14 },
  "deepseek-v4-flash": { input: 0.07, output: 0.28, cacheRead: 0.02 },
};

export function findDsh(): string | null {
  for (const p of ["/opt/homebrew/bin/dsh", "/usr/local/bin/dsh", join(homedir(), ".local", "bin", "dsh")]) if (existsSync(p)) return p;
  try {
    return execFileSync("/bin/sh", ["-lc", "command -v dsh"], { encoding: "utf8", timeout: 5000 }).trim() || null;
  } catch {
    return null;
  }
}

/** It has a DeepSeek key: in the environment, its .env, or its saved credentials. */
function hasKey(): boolean {
  if (process.env.DEEPSEEK_API_KEY) return true;
  const home = process.env.DSH_HOME || join(homedir(), ".dsh");
  return existsSync(join(home, ".env")) || existsSync(join(home, ".credentials.yaml"));
}

// Where lsof can't say whether a process holds a session, one that changed
// in the last minutes may still be open, and isn't taken over.
export const DSH_QUIET_MS = 10 * 60_000;

export class DshHarness extends OwnHarness {
  private bin: string | null | undefined;
  readonly driver: HarnessDriver;
  private readonly kept: DshSessions;
  private readonly holders: LockHolders;
  private readonly now: () => number;

  constructor(o: { state: string; run: string; bin?: string | null; launch?: Partial<DshLaunch>; holders?: LockHolders; now?: () => number }) {
    super(
      {
        id: "dsh",
        name: "DeepSeek Harness",
        models: MODELS,
        efforts: EFFORTS,
        permissionModes: MODES,
        defaultPermissionMode: "workspace-write",
        labels: {
          "read-only": t("harness.mode.readOnly"),
          "workspace-write": t("harness.mode.workspaceWrite"),
          "danger-full-access": t("harness.mode.fullAccess"),
          max: t("harness.effort.xhigh"),
        },
        projectFile: "AGENTS.md",
        questions: { multiSelect: true, maxOptions: 6 },
        liveModelSwitch: true,
        contextWindow: 1_000_000,
        prices: (model) => PRICES[model ?? ""],
        loginFailure: /api key|unauthori[sz]ed|401|invalid.*key/i,
        limit: /insufficient balance|quota|402|rate.?limit|429/i,
      },
      o,
    );
    if (o.bin !== undefined) this.bin = o.bin;
    // Its home as its processes here have it.
    this.kept = new DshSessions(() => o.launch?.env?.DSH_HOME || process.env.DSH_HOME || join(homedir(), ".dsh"));
    this.holders = o.holders ?? lsofHolders;
    this.now = o.now ?? Date.now;
    this.driver = {
      name: "dsh",
      startMain: () => {
        throw new Error("the assistant runs on Claude Code");
      },
      startPal: (opts) => {
        const bin = this.binary();
        if (!bin) throw new Error(t("harness.notInstalled", { name: "DeepSeek Harness" }));
        return new DshSession({ command: bin, provider: "deepseek-official", model: MODELS[0]!.value, ...o.launch }, opts, this.transcripts, this.bridge);
      },
      runProbe: () => Promise.reject(new Error("unsupported")),
    };
  }

  private binary(): string | null {
    if (this.bin === undefined) this.bin = findDsh();
    return this.bin;
  }

  available(): boolean {
    return !!this.binary() && hasKey();
  }

  // ---------------- its conversations, to take over ----------------

  protected override async listSessions(o: { limit: number }): Promise<SessionInfo[]> {
    return this.kept.list(o.limit);
  }

  protected override async sessionInfo(sessionId: string): Promise<SessionInfo | undefined> {
    return this.kept.infoOf(sessionId);
  }

  // No process may hold it (its TUI, web or a headless run); then its
  // conversation is copied into Palo's transcript, and the agent resumes it
  // under the same id.
  protected override async adoptSession(ref: SessionRef): Promise<void> {
    const d = this.kept.find(ref.sessionId);
    if (!d) throw new Error(t("pals.noSession"));
    const held = await this.holders(join(d.dir, "session.lock"));
    if (held?.length) throw new Error(t("pals.dshInUse", { pids: held.join("、") }));
    if (held === null) {
      const quiet = this.now() - d.mtime;
      if (quiet < DSH_QUIET_MS) throw new Error(t("pals.dshRecent", { min: Math.max(1, Math.ceil((DSH_QUIET_MS - quiet) / 60_000)) }));
    }
    this.transcripts.replace(ref, this.kept.entries(d.log));
  }
}
