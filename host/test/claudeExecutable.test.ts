import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import {
  ClaudeExecutable,
  StartWatch,
  bundledClaude,
  compareClaudeVersions,
  parseClaudeVersion,
} from "../src/harness/claude/executable.ts";

// A fake `claude`: answers --version with `version`, and with anything else
// exits at once (a binary that can't start a session).
function fakeClaude(dir: string, name: string, version: string): string {
  const p = join(dir, name);
  writeFileSync(p, `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "${version} (Claude Code)"; exit 0; fi\necho "broken" >&2\nexit 3\n`);
  chmodSync(p, 0o755);
  return p;
}

const BUNDLED = { version: "2.1.354", path: "/bundled/claude" };

describe("which Claude Code the host starts", () => {
  let dir: string;
  let logs: string[];
  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), "pa-cc-exe-")));
    logs = [];
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const picker = (candidates: string[], extra: Partial<ConstructorParameters<typeof ClaudeExecutable>[0]> = {}) =>
    new ClaudeExecutable({ candidates: () => candidates, bundled: () => BUNDLED, log: (s) => logs.push(s), ...extra });

  test("versions read and compared", () => {
    expect(parseClaudeVersion("2.1.333 (Claude Code)\n")).toBe("2.1.333");
    expect(parseClaudeVersion("nope")).toBeNull();
    expect(compareClaudeVersions("2.1.355", "2.1.354")).toBeGreaterThan(0);
    expect(compareClaudeVersions("2.1.354", "2.1.354")).toBe(0);
    expect(compareClaudeVersions("2.1.99", "2.1.354")).toBeLessThan(0);
    expect(compareClaudeVersions("3.0.0", "2.9.999")).toBeGreaterThan(0);
  });

  test("the system one only when it is newer than the bundled one", () => {
    const older = fakeClaude(dir, "older", "2.1.333");
    const same = fakeClaude(dir, "same", "2.1.354");
    expect(picker([older]).pick()).toEqual({ source: "bundled", ...BUNDLED });
    expect(picker([same]).pick().source).toBe("bundled");
    expect(picker([]).pick().source).toBe("bundled");
    expect(picker([join(dir, "missing")]).pick().source).toBe("bundled");
    const newer = fakeClaude(dir, "newer", "2.1.360");
    const p = picker([older, newer]);
    const exe = p.pick();
    expect(exe).toEqual({ source: "system", version: "2.1.360", path: newer });
    expect(p.options(exe)).toEqual({ pathToClaudeCodeExecutable: newer, settingsDelivery: "initialize" });
    expect(p.options(picker([older]).pick())).toEqual({});
  });

  test("the newest of several, links followed, said once in the log", () => {
    const a = fakeClaude(dir, "a", "2.1.360");
    const b = fakeClaude(dir, "b", "2.1.400");
    const link = join(dir, "link");
    symlinkSync(b, link);
    let runs = 0;
    const p = picker([a, link, b], {
      versionOf: (path) => {
        runs++;
        return parseClaudeVersion(readFileSync(path, "utf8").match(/echo "([^"]+)"/)![1]!);
      },
    });
    expect(p.pick()).toEqual({ source: "system", version: "2.1.400", path: b });
    p.pick();
    expect(runs).toBe(2); // one per binary, then cached
    expect(logs.length).toBe(1);
    expect(logs[0]).toContain("system 2.1.400");
    // updated in place: its mtime changes and it is asked again
    writeFileSync(b, readFileSync(b, "utf8").replace("2.1.400", "2.1.401"));
    utimesSync(b, new Date(), new Date(Date.now() + 5_000));
    expect(p.pick().version).toBe("2.1.401");
    expect(runs).toBe(3);
    expect(logs.length).toBe(2);
  });

  test("a system one that fails to start is left for the bundled one, across runs, until a newer one comes", () => {
    const state = join(dir, "claude-exe.json");
    const newer = fakeClaude(dir, "newer", "2.1.360");
    const p = picker([newer], { stateFile: state });
    const exe = p.pick();
    expect(exe.source).toBe("system");

    const watch = new StartWatch(exe, p);
    watch.ended("Claude Code native binary exited with code 3");
    expect(p.pick().source).toBe("bundled");
    expect(logs.some((l) => l.includes("failed to start"))).toBe(true);
    expect(JSON.parse(readFileSync(state, "utf8")).bad[0]).toMatchObject({ path: newer, version: "2.1.360" });

    // the next host run reads it
    expect(picker([newer], { stateFile: state }).pick().source).toBe("bundled");

    // a newer release of it is tried again
    writeFileSync(newer, readFileSync(newer, "utf8").replace("2.1.360", "2.1.361"));
    utimesSync(newer, new Date(), new Date(Date.now() + 5_000));
    expect(p.pick()).toEqual({ source: "system", version: "2.1.361", path: newer });
  });

  test("a process that came up isn't marked, nor is the bundled one", () => {
    const state = join(dir, "claude-exe.json");
    const newer = fakeClaude(dir, "newer", "2.1.360");
    const p = picker([newer], { stateFile: state });
    const exe = p.pick();
    const up = new StartWatch(exe, p);
    up.message();
    up.ended("later crash");
    expect(p.pick().source).toBe("system");

    const viaInit = new StartWatch(exe, p);
    viaInit.watchInit(Promise.resolve({}));
    return Promise.resolve().then(() => {
      viaInit.ended("later crash");
      expect(p.pick().source).toBe("system");
      new StartWatch(picker([]).pick(), p).ended("no login");
      expect(existsSync(state)).toBe(false);
    });
  });

  test("the bundled one's version comes from the SDK", () => {
    const b = bundledClaude();
    expect(b.version).toMatch(/^\d+\.\d+\.\d+$/);
    const sdk = JSON.parse(readFileSync(join(import.meta.dir, "../node_modules/@anthropic-ai/claude-agent-sdk/package.json"), "utf8"));
    expect(b.version).toBe(sdk.claudeCodeVersion);
  });

  // The real SDK with a system binary that can't run a session: the query
  // ends before its init, which is what marks it.
  test("a broken binary given to the SDK ends before init and is marked", async () => {
    const newer = fakeClaude(dir, "claude", "9.9.9");
    const p = new ClaudeExecutable({ candidates: () => [newer], log: (s) => logs.push(s) });
    const exe = p.pick();
    expect(exe).toMatchObject({ source: "system", version: "9.9.9" });
    const watch = new StartWatch(exe, p);
    const q = query({ prompt: "hi", options: { cwd: dir, persistSession: false, settingSources: [], ...p.options(exe) } });
    watch.watchInit(q.initializationResult());
    let error: string | undefined;
    try {
      for await (const _m of q) watch.message();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    watch.ended(error);
    expect(p.pick().source).toBe("bundled");
  }, 30_000);
});
