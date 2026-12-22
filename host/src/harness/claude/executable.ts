import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { t } from "../../i18n/index.ts";
import { readJson, writeJson } from "../../util.ts";
import { cleanSessionEnv } from "./cli.ts";

// Which Claude Code the host starts: the one installed on the computer when
// it is newer than the one bundled with the Agent SDK, else the bundled one.
// Updating Claude Code on the computer then updates Palo too, without a host
// release. A system one that fails to start (the process can't be spawned,
// exits before its init, or the SDK refuses it) is marked bad, by path and
// version, for this run and in a state file; the bundled one is used from
// then on, until a newer system version shows up.

export interface ClaudeExe {
  source: "system" | "bundled";
  version: string | null; // "2.1.354"
  path: string | null; // the system binary (symlinks resolved); the bundled one where known
}

export interface ExecutableDeps {
  /** Where a system `claude` may be (unresolved). */
  candidates?: () => string[];
  /** `claude --version` of a binary, "2.1.333"; null when it doesn't answer. */
  versionOf?: (path: string) => string | null;
  bundled?: () => { version: string | null; path: string | null };
  /** Bad system binaries, kept across runs. */
  stateFile?: string;
  log?: (s: string) => void;
}

interface BadEntry {
  path: string;
  version: string;
  at: number;
  why: string;
}

const KEEP_BAD = 20;

export function parseClaudeVersion(out: string): string | null {
  return /(\d+\.\d+\.\d+)/.exec(out)?.[1] ?? null;
}

/** <0, 0, >0 as a is older than, the same as, newer than b. */
export function compareClaudeVersions(a: string, b: string): number {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

export function systemCandidates(): string[] {
  const home = homedir();
  const viaPath = Bun.which("claude", { PATH: process.env.PATH ?? "" });
  return [
    ...(viaPath ? [viaPath] : []),
    join(home, ".local/bin/claude"),
    join(home, ".claude/local/claude"),
    "/opt/homebrew/bin/claude",
    "/usr/local/bin/claude",
  ];
}

function runVersion(path: string): string | null {
  const r = spawnSync(path, ["--version"], { encoding: "utf8", timeout: 5_000, env: cleanSessionEnv(process.env), stdio: ["ignore", "pipe", "ignore"] });
  return r.status === 0 ? parseClaudeVersion(r.stdout ?? "") : null;
}

/** The SDK's own Claude Code: its version from the SDK's package.json, its path where it resolves. */
export function bundledClaude(): { version: string | null; path: string | null } {
  let version: string | null = null;
  let path: string | null = null;
  try {
    const sdk = dirname(Bun.resolveSync("@anthropic-ai/claude-agent-sdk", import.meta.dir));
    const v = JSON.parse(readFileSync(join(sdk, "package.json"), "utf8")).claudeCodeVersion;
    if (typeof v === "string") version = v;
  } catch {
    /* unknown */
  }
  try {
    const pkg = Bun.resolveSync(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/package.json`, import.meta.dir);
    const exe = join(dirname(pkg), process.platform === "win32" ? "claude.exe" : "claude");
    if (existsSync(exe)) path = exe;
  } catch {
    /* another platform's package layout */
  }
  if (!version && path) version = runVersion(path);
  return { version, path };
}

export class ClaudeExecutable {
  private versions = new Map<string, { mtimeMs: number; version: string | null }>();
  private bad: BadEntry[];
  private bundledInfo: { version: string | null; path: string | null } | null = null;
  private logged = "";

  constructor(private d: ExecutableDeps = {}) {
    this.bad = d.stateFile ? readJson<{ bad?: BadEntry[] }>(d.stateFile, {}).bad ?? [] : [];
  }

  /** Point at the host's state file and log (once at start). */
  configure(d: Pick<ExecutableDeps, "stateFile" | "log">): void {
    Object.assign(this.d, d);
    if (d.stateFile) this.bad = readJson<{ bad?: BadEntry[] }>(d.stateFile, {}).bad ?? [];
  }

  private bundled() {
    this.bundledInfo ??= (this.d.bundled ?? bundledClaude)();
    return this.bundledInfo;
  }

  private versionOf(path: string): string | null {
    let mtimeMs = 0;
    try {
      mtimeMs = statSync(path).mtimeMs;
    } catch {
      return null;
    }
    const hit = this.versions.get(path);
    if (hit && hit.mtimeMs === mtimeMs) return hit.version;
    const version = (this.d.versionOf ?? runVersion)(path);
    this.versions.set(path, { mtimeMs, version });
    return version;
  }

  private isBad(path: string, version: string): boolean {
    return this.bad.some((b) => b.path === path && b.version === version);
  }

  /** The newest system `claude` that isn't marked bad. */
  private newestSystem(skip: string | null): { path: string; version: string } | null {
    let best: { path: string; version: string } | null = null;
    const seen = new Set<string>();
    for (const c of (this.d.candidates ?? systemCandidates)()) {
      let real: string;
      try {
        real = realpathSync(c);
      } catch {
        continue;
      }
      if (seen.has(real) || real === skip) continue;
      seen.add(real);
      const version = this.versionOf(real);
      if (!version || this.isBad(real, version)) continue;
      if (!best || compareClaudeVersions(version, best.version) > 0) best = { path: real, version };
    }
    return best;
  }

  /** The Claude Code to start now. */
  pick(): ClaudeExe {
    const bundled = this.bundled();
    const sys = this.newestSystem(bundled.path);
    const exe: ClaudeExe =
      sys && (!bundled.version || compareClaudeVersions(sys.version, bundled.version) > 0)
        ? { source: "system", version: sys.version, path: sys.path }
        : { source: "bundled", version: bundled.version, path: bundled.path };
    const line = `${exe.source} ${exe.version ?? "?"} ${exe.path ?? ""}`.trim();
    if (line !== this.logged) {
      this.logged = line;
      this.log(`using ${line}${exe.source === "bundled" && sys ? ` (system ${sys.version} at ${sys.path} is not newer)` : ""}`);
    }
    return exe;
  }

  /** What query() is given for an executable (nothing for the bundled one: the SDK finds its own). */
  options(exe: ClaudeExe): Partial<Options> {
    if (exe.source !== "system" || !exe.path) return {};
    // A Claude Code newer than the bundled one reads settings over stdin; this
    // keeps them off its command line (the SDK's argv default for a custom path).
    return { pathToClaudeCodeExecutable: exe.path, settingsDelivery: "initialize" };
  }

  /** A process started with `exe` ended before it was up: a system binary isn't used again. */
  failedToStart(exe: ClaudeExe, why: string): void {
    if (exe.source !== "system" || !exe.path || !exe.version || this.isBad(exe.path, exe.version)) return;
    this.bad = [...this.bad, { path: exe.path, version: exe.version, at: Date.now(), why: why.slice(0, 300) }].slice(-KEEP_BAD);
    this.log(`system ${exe.version} at ${exe.path} failed to start (${why.slice(0, 200)}); falling back`);
    if (this.d.stateFile) {
      try {
        writeJson(this.d.stateFile, { bad: this.bad });
      } catch (e) {
        this.log(`can't save ${this.d.stateFile}: ${e}`);
      }
    }
  }

  private log(s: string): void {
    (this.d.log ?? ((x: string) => console.log(`[claude] ${x}`)))(s);
  }
}

/** "Claude Code: 2.1.354 (bundled)", for status lines. */
export function claudeExeLine(exe: ClaudeExe): string {
  return t("cli.claudeLine", { version: exe.version ?? "?", source: t(exe.source === "system" ? "cli.claudeSystem" : "cli.claudeBundled") });
}

/** The host's one picker; the daemon points it at its state file. */
export const claudeExecutable = new ClaudeExecutable();

/**
 * Watches one SDK query started with `exe`: once it is up (its init answered
 * or a message arrived) nothing is marked; if it ends before, the binary is.
 */
export class StartWatch {
  private up = false;
  constructor(
    private exe: ClaudeExe,
    private picker: ClaudeExecutable = claudeExecutable,
  ) {}

  /** The query's init promise (initializationResult()). */
  watchInit(init: Promise<unknown>): void {
    init.then(
      () => (this.up = true),
      () => {},
    );
  }

  message(): void {
    this.up = true;
  }

  /** The query ended (not closed by us). */
  ended(error?: string): void {
    if (!this.up) this.picker.failedToStart(this.exe, error ?? "exited before init");
  }
}
