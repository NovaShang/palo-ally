import { createHash } from "node:crypto";
import { homedir, hostname } from "node:os";
import { join } from "node:path";
import { t } from "./i18n/index.ts";
import { isValidTimeZone, parseHHMM, readJson, writeJson } from "./util.ts";
import { hostVersion } from "./version.ts";

// The running code's version: its release tag, or tag+N on a dev checkout (version.ts).
export const VERSION = hostVersion().version;

// Paths is the on-disk layout under the PaloAlly root (default ~/.paloally).
// `home` is the agent's working directory: CLAUDE.md, core files, artifacts.
export class Paths {
  constructor(readonly root: string) {}
  get home() { return join(this.root, "home"); }
  get artifacts() { return join(this.home, "artifacts"); }
  get claudeMd() { return join(this.home, "CLAUDE.md"); }
  get userMd() { return join(this.home, "user.md"); }
  get soulMd() { return join(this.home, "soul.md"); }
  get config() { return join(this.root, "config.json"); }
  get state() { return join(this.root, "state"); }
  get chat() { return join(this.state, "chat.jsonl"); }
  get tasks() { return join(this.state, "tasks.json"); }
  get taskActivity() { return join(this.state, "task-activity"); }
  get approvals() { return join(this.state, "approvals.json"); }
  get questions() { return join(this.state, "questions.json"); }
  get pending() { return join(this.state, "pending.json"); }
  /** 待办: one Markdown file per folder (backlog.ts). */
  get backlog() { return join(this.state, "backlog"); }
  get handoffs() { return join(this.state, "handoffs.json"); }
  get power() { return join(this.state, "power.json"); }
  get update() { return join(this.state, "update.json"); }
  get updateStaging() { return join(this.root, "update"); }
  get watches() { return join(this.state, "watches.json"); }
  get runtime() { return join(this.state, "runtime.json"); }
  get usage() { return join(this.state, "usage.json"); }
  get metrics() { return join(this.state, "metrics.jsonl"); }
  get devices() { return join(this.state, "devices.json"); }
  get deviceMeta() { return join(this.state, "device-meta.json"); }
  get pushTokens() { return join(this.state, "push-tokens.json"); }
  get wechat() { return join(this.state, "wechat.json"); }
  get media() { return join(this.state, "media"); }
  get allies() { return join(this.state, "allies.json"); }
  get allyLogs() { return join(this.state, "allies"); }
  get alliesOutbox() { return join(this.state, "allies-outbox.json"); }
  get identity() { return join(this.root, "identity.json"); }
  get audit() { return join(this.root, "audit"); }
  get run() { return join(this.root, "run"); }
  // Unix socket paths are capped (~104 bytes on macOS); deep roots fall back to /tmp.
  get socket() {
    const p = join(this.run, "host.sock");
    if (Buffer.byteLength(p) <= 100) return p;
    return join("/tmp", `paloally-${createHash("sha256").update(this.root).digest("hex").slice(0, 16)}.sock`);
  }
  // The hook Claude Code sessions run (docs/sessions-prd.md §6.3) asks the host here.
  get hookSocket() {
    const p = join(this.run, "hooks.sock");
    if (Buffer.byteLength(p) <= 100) return p;
    return join("/tmp", `paloally-${createHash("sha256").update(this.root).digest("hex").slice(0, 16)}-hooks.sock`);
  }
  get bin() { return join(this.root, "bin"); }
  get ccHooks() { return join(this.state, "cc-hooks.json"); }
  /** System Claude Code binaries that failed to start (harness/claude/executable.ts). */
  get claudeExe() { return join(this.state, "claude-exe.json"); }
  get ccSettingsBackup() { return join(this.state, "cc-settings.backup.json"); }
  get pals() { return join(this.state, "pals.json"); }
  get workbench() { return join(this.state, "workbench.json"); }
  get logs() { return join(this.root, "logs"); }
  get browserProfile() { return join(this.root, "browser-profile"); }
}

export function defaultRoot(): string {
  return process.env.PALOALLY_HOME ?? join(homedir(), ".paloally");
}

export interface Settings {
  timezone: string;
  quietHours: { start: string; end: string } | null;
  probeIntervalMinutes: number;
  approvalTimeoutMinutes: number;
  wechatProactive: "off" | "hint" | "full";
  // The assistant's identity, chosen by the owner after the first pairing.
  // "" = not chosen yet (the app asks once). The name also lives in soul.md.
  assistantName: string;
  // The owner's language: what the assistant says and writes. "" = not chosen
  // yet: the first owner device that reports a locale sets it, else the
  // computer's preferred language is used (i18n/index.ts).
  language: "zh" | "en" | "";
  color: string; // the assistant's color = the app's theme color; one of COLORS, "" = not chosen yet
  // Sessions (docs/workbench-rpc.md): a session outside any workspace unused this many days is folded into 以前的 (0 = never).
  foldDays: number;
  // How many sessions may have a process at once; past it the least recently used idle one goes to sleep.
  maxAwake: number;
  // Extra usage (credit) may be spent: off, work winds down when a limit is near its end and goes on when it resets (creditGuard.ts).
  useCredit: boolean;
}

// The assistant's colors = the app's theme presets (AppTheme in the iOS app;
// keep in sync). One avatar form; the color is what the owner picks.
export const COLORS = ["magenta", "orchid", "rose", "berry", "blue", "violet", "teal", "orange", "graphite"] as const;

export interface Config {
  hostName: string;
  model?: string; // main agent model; undefined = CLI default
  effort?: "low" | "medium" | "high" | "xhigh" | "max"; // undefined = the model's default
  probeModel: string; // cheap model for the probe
  // Let the probe see claude.ai connectors (Gmail, Calendar…) when logged in with a subscription.
  // Off by default: those connectors add ~100k tokens to every probe run.
  probeInheritConnectors: boolean;
  permissionMode: "default" | "auto" | "acceptEdits" | "dontAsk";
  session: {
    // When the assistant compacts. The usual one is the host's: once the
    // context is past idleCompactMinTokens, at the first idle stretch this long
    // that is a clean break, through the harness' native /compact. Claude
    // Code's own compaction mid-work stays as the backstop, near
    // compactWindowTokens (below its ~1M-token default).
    compactWindowTokens: number; // Claude Code autocompacts near this (about 33k below it); 0 = its own default
    idleCompactMinutes: number; // idle this long with a big context: compact; 0 = off
    idleCompactMinTokens: number; // ...if the context is at least this
  };
  budget: {
    probeDailyUsd: number; // probe stops for the day after this
    mainDailyUsd: number; // 0 = unlimited
  };
  // A heads-up when the host laptop runs on battery (it goes offline when it dies).
  // No effect on machines without a battery.
  power: { alerts: boolean };
  // Follow official releases (v* tags). auto unset: on for install.sh installs
  // (~/.paloally/app), off for dev checkouts and copies (update.ts).
  update: { auto?: boolean; channel: "release" };
  relay: { enabled: boolean; url: string };
  // The app connects straight to this computer when it can reach it (same
  // Mac, local network, Tailscale), skipping the relay (localTunnel.ts).
  // port: the first one tried; taken, the next free one.
  direct: { enabled: boolean; port: number };
  wechat: { enabled: boolean; baseUrl: string };
  apns: {
    enabled: boolean;
    keyPath?: string;
    keyId?: string;
    teamId?: string;
    bundleId: string;
    host?: string; // override for tests
  };
  browser: {
    enabled: boolean;
    // shared: drive the owner's everyday Chrome through Claude in Chrome (needs a
    // claude.ai login + the extension); dedicated: a separate Playwright profile
    // (works with any model / API key).
    mode: "shared" | "dedicated";
    command?: string[]; // MCP server command; default Playwright MCP
  };
  extraMcpServers: Record<string, unknown>;
  // Pals (docs/pals-prd.md §7.3): how their Claude Code processes start.
  // auto: through PaloAlly Helper when it's installed (its macOS permissions
  // apply), else directly; helperApp: where the helper is, if not in
  // ~/Applications or /Applications.
  pals: { launch: "auto" | "direct"; helperApp?: string };
  // The stall watchdog (stallWatch.ts): a session with work in it that shows
  // no progress for stallMinutes (toolMinutes while a tool call like a long
  // Bash runs) is killed and resumed, the owner told; at most
  // maxRestartsPerHour per session, then the owner is told instead.
  watchdog: { enabled: boolean; stallMinutes: number; toolMinutes: number; maxRestartsPerHour: number };
  // extra environment for the harness, e.g. ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN for third-party models
  env?: Record<string, string>;
  settings: Settings;
}

export function defaultConfig(): Config {
  return {
    hostName: hostname().replace(/\.local$/, ""),
    probeModel: "claude-haiku-4-5",
    probeInheritConnectors: false,
    // Claude Code's own classifier approves safe calls and asks the owner only
    // when it can't tell. Safety is the harness' job (PRD §6.5).
    permissionMode: "auto",
    session: { compactWindowTokens: 400_000, idleCompactMinutes: 10, idleCompactMinTokens: 200_000 },
    // About 300 probe runs a day at ~$0.01 each: a few goals checked every
    // 5–15 minutes. ($1 ran out by early morning and the goals went quiet.)
    budget: { probeDailyUsd: 5, mainDailyUsd: 0 },
    power: { alerts: true },
    update: { channel: "release" },
    relay: { enabled: true, url: "https://relay.bentoai.dev" },
    direct: { enabled: true, port: 47820 },
    wechat: { enabled: false, baseUrl: "https://ilinkai.weixin.qq.com" },
    apns: { enabled: false, bundleId: "com.novashang.paloally" },
    browser: {
      enabled: true,
      mode: "shared",
    },
    extraMcpServers: {},
    pals: { launch: "auto" },
    watchdog: { enabled: true, stallMinutes: 10, toolMinutes: 60, maxRestartsPerHour: 3 },
    settings: {
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Los_Angeles",
      quietHours: { start: "23:00", end: "08:00" },
      probeIntervalMinutes: 10,
      approvalTimeoutMinutes: 30,
      wechatProactive: "hint",
      assistantName: "",
      language: "",
      color: "",
      foldDays: 3,
      maxAwake: 8,
      useCredit: false,
    },
  };
}

// validateSettings checks a settings patch merged over the current settings
// and returns the result, or throws a message the owner can act on.
export function validateSettings(current: Settings, patch: Record<string, unknown>): Settings {
  const allowed = new Set(Object.keys(defaultConfig().settings));
  // Older apps still send the avatar form id they used to pick; there's one form now.
  const { avatar: _legacyAvatar, ...rest } = patch;
  for (const k of Object.keys(rest)) if (!allowed.has(k)) throw new Error(t("config.noSetting", { key: k }));
  const next = { ...current, ...rest } as Settings;
  if (!isValidTimeZone(next.timezone)) throw new Error(t("config.badTimezone", { tz: String(next.timezone) }));
  if (next.quietHours !== null) {
    const q = next.quietHours as any;
    if (!q || typeof q !== "object" || parseHHMM(String(q.start ?? "")) === null || parseHHMM(String(q.end ?? "")) === null)
      throw new Error(t("config.badQuiet"));
    next.quietHours = { start: String(q.start), end: String(q.end) };
  }
  const int = (v: unknown, min: number, max: number, name: string) => {
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new Error(t("config.badRange", { name, min, max }));
    return Math.round(v);
  };
  next.probeIntervalMinutes = int(next.probeIntervalMinutes, 1, 1440, t("config.probeInterval"));
  next.approvalTimeoutMinutes = int(next.approvalTimeoutMinutes, 1, 24 * 60, t("config.approvalTimeout"));
  if (!["off", "hint", "full"].includes(next.wechatProactive)) throw new Error(t("config.badWechat"));
  if (typeof next.assistantName !== "string") throw new Error(t("config.nameText"));
  next.assistantName = next.assistantName.replace(/[\r\n]+/g, " ").trim();
  if ([...next.assistantName].length > 20) throw new Error(t("config.nameLong"));
  if (next.language !== "" && next.language !== "zh" && next.language !== "en") throw new Error(t("config.badLanguage"));
  next.foldDays = int(next.foldDays, 0, 365, t("config.foldDays"));
  next.maxAwake = int(next.maxAwake, 1, 50, t("config.maxAwake"));
  if (typeof next.useCredit !== "boolean") throw new Error(t("config.badUseCredit"));
  if (typeof next.color !== "string") next.color = "";
  if (next.color !== "" && !(COLORS as readonly string[]).includes(next.color)) throw new Error(t("config.badColor", { color: String(next.color) }));
  return next;
}

// loadConfig deep-merges the saved file over defaults so new keys appear
// without a migration step.
export function loadConfig(paths: Paths): Config {
  const saved = readJson<Partial<Config>>(paths.config, {});
  const cfg = deepMerge(defaultConfig(), saved) as Config;
  delete (cfg.settings as any).maxProactivePerDay; // removed 2026-10-04 (runaway guard instead)
  delete (cfg.settings as any).avatar; // removed 2026-10-05 (one avatar form; color is the choice)
  delete (cfg.session as any).rollAfterTokens; // 2026-10-06: native compaction instead of rolling sessions
  delete (cfg.session as any).compactAfterTokens; // 2026-10-18: Claude Code compacts at session.compactWindowTokens
  delete (cfg.session as any).idleCompactHours; // 2026-10-18: now idleCompactMinutes (before the prompt cache expires)
  delete (cfg.session as any).compactBeforeBrief; // 2026-10-18: no compaction before the 晨报
  delete (cfg.session as any).idleCloseMinutes; // 2026-10-18: the assistant's process stays up (conversation.ts)
  // Until 2026-11-29 Claude Code compacted at 200k mid-work (three to five
  // times a day, as each compaction leaves ~80k behind), and the host only
  // before the prompt cache expired (54 minutes idle). A config still carrying
  // exactly those defaults gets the new ones: compact when idle, with 200k's
  // the backstop at 400k.
  if (cfg.session.compactWindowTokens === 200_000 && cfg.session.idleCompactMinutes === 54) {
    cfg.session.compactWindowTokens = defaultConfig().session.compactWindowTokens;
    cfg.session.idleCompactMinutes = defaultConfig().session.idleCompactMinutes;
  }
  // $1 was the default until 2026-10-06 and stopped every probe by morning;
  // a config still carrying exactly that old default gets the new one.
  if (cfg.budget.probeDailyUsd === 1) cfg.budget.probeDailyUsd = defaultConfig().budget.probeDailyUsd;
  // A hand-edited bad value falls back to its default instead of crash-looping.
  const defaults = defaultConfig().settings as any;
  for (const k of Object.keys(defaults)) {
    try {
      validateSettings({ ...defaults, [k]: (cfg.settings as any)[k] }, {});
    } catch {
      (cfg.settings as any)[k] = defaults[k];
    }
  }
  return cfg;
}

// patchConfig re-reads the file, applies `mutate`, and saves, so a daemon
// holding an older copy never clobbers what the CLI wrote meanwhile.
export function patchConfig(paths: Paths, mutate: (c: Config) => void): Config {
  const disk = loadConfig(paths);
  mutate(disk);
  saveConfig(paths, disk);
  return disk;
}

export function saveConfig(paths: Paths, cfg: Config): void {
  writeJson(paths.config, cfg);
}

function deepMerge(base: any, over: any): any {
  if (over === undefined) return base;
  if (base === null || typeof base !== "object" || Array.isArray(base)) return over;
  if (over === null || typeof over !== "object" || Array.isArray(over)) return over;
  const out: any = { ...base };
  for (const k of Object.keys(over)) out[k] = deepMerge(base[k], over[k]);
  return out;
}
