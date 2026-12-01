// Antigravity (Google's `agy`), driven through its ACP server (`agy acp`).
// Allowed since Antigravity's terms of 2026-11-30 (§6: wrapping the
// unmodified harness with a third-party UI over ACP, calling it from another
// harness); its login is the owner's own, done in Antigravity on the computer.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { OwnHarness } from "../own/base.ts";
import { AcpSession, type AcpAgent } from "../acp/session.ts";
import { t } from "../../i18n/index.ts";
import type { HarnessDriver, ModelOption } from "../types.ts";

const EFFORTS = ["low", "medium", "high", "xhigh"];
const MODES = ["default", "accept-edits", "auto", "plan"];

// Its Gemini models, as `agy acp` 1.5.20 lists them (its sessions' own list replaces these).
const MODELS: ModelOption[] = [
  { value: "gemini-4-neon", displayName: "Gemini 4 Neon", description: "", efforts: EFFORTS },
  { value: "gemini-4-carbon", displayName: "Gemini 4 Carbon", description: "", efforts: EFFORTS },
  { value: "gemini-4-hydrogen", displayName: "Gemini 4 Hydrogen", description: "", efforts: EFFORTS },
];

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

  constructor(o: { state: string; run: string; bin?: string | null }) {
    super(
      {
        id: "antigravity",
        name: "Antigravity",
        models: MODELS,
        efforts: EFFORTS,
        permissionModes: MODES,
        defaultPermissionMode: "accept-edits",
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
}
