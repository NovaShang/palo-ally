// Live: real Claude Code sessions (Haiku), an agent each and the assistant,
// each ending its work another way (agent/session.ts, "the end of its work"):
// after each, idle here once Claude Code is, with nothing missed in the log.
// Costs a few cents. Run with:
//   PALOALLY_LIVE_TURN_END=1 bun test test/turnEnd.live.test.ts
import { describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AwayDetector } from "../src/away.ts";
import { ClaudeCodeDriver } from "../src/harness/claude.ts";
import { claudeConfigDir, transcriptPath } from "../src/harness/claude/paths.ts";
import { loginEnv } from "../src/harness/claude/cli.ts";
import { Hub } from "../src/hub.ts";
import { handleRpc } from "../src/rpc.ts";
import { FakeCli } from "./fakeClaude.ts";
import { RecordingPusher, testConfig, tick, tmpPaths } from "./helpers.ts";

const d = process.env.PALOALLY_LIVE_TURN_END === "1" ? describe : describe.skip;
const model = "claude-haiku-4-5";
const SLEEP = "Run the shell command `sleep 5; echo hi` with Bash in the foreground, then say done.";

d("the end of a turn, live", () => {
  test(
    "steered, sent back to back, sent as it ends, a background agent, a stop; the assistant steered",
    async () => {
      const claudeDir = claudeConfigDir();
      const cwd = realpathSync(mkdtempSync(join(tmpdir(), "paloally-turnend-")));
      const logs: string[] = [];
      const env = await loginEnv();
      const hub = new Hub({
        paths: tmpPaths(),
        config: testConfig((c) => ((c.model = model), ((c as any).permissionMode = "bypassPermissions"), (c.browser.enabled = false))),
        driver: new ClaudeCodeDriver(),
        pushers: [new RecordingPusher()],
        log: (s) => logs.push(s),
        claudeDir,
        // (never sessions.start(): it would refresh the global hooks)
        sessions: { claudeDir, cli: new FakeCli(), away: new AwayDetector(() => null, Date.now, () => false) },
        pals: { palMode: () => "bypassPermissions", palModel: () => model, usesHelper: () => false, launch: async () => ({ helper: null, env }), log: (s: string) => logs.push(s) } as any,
      });
      hub.pals.start();
      const of = (id: string) => hub.pals.list().find((p) => p.id === id)!;
      const until = async (what: string, f: () => boolean, ms = 90_000) => {
        const end = Date.now() + ms;
        while (!f()) {
          if (Date.now() > end) throw new Error(`timed out: ${what}\n${logs.join("\n")}`);
          await tick(50);
        }
      };
      const sids: string[] = [];
      const run = async (name: string, work: (id: string) => Promise<void>, attention = "done") => {
        const { pal } = (await handleRpc(hub, { method: "pals.create", params: { cwd, name } }, { clientId: "live", deviceId: "dev-test", channel: "app", local: false })) as any;
        sids.push(pal.sessionId);
        await until(`${name} up`, () => of(pal.id).status === "idle");
        await work(pal.id);
        await until(`${name} idle`, () => of(pal.id).status === "idle");
        await tick(1_500); // Claude Code's own idle has come by now
        console.log(`[live] ${name}: ${of(pal.id).status} ${of(pal.id).attention}`);
        expect([name, of(pal.id).status, of(pal.id).attention]).toEqual([name, "idle", attention]);
      };
      const tool = (id: string) => until("a tool", () => (hub.pals.get(id) as any).openTools.size > 0);
      const send = (id: string, text: string) => hub.pals.send(id, text);
      try {
        await Promise.all([
          run("steer", async (id) => {
            await send(id, SLEEP);
            await tool(id);
            await send(id, "Also say banana.");
            await send(id, "And say cherry.");
          }),
          run("three", async (id) => void (await Promise.all(["one", "two", "three"].map((w) => send(id, `Reply with the word ${w}.`))))),
          run("late", async (id) => {
            await send(id, "Reply with the word ok.");
            await until("said", () => /ok/i.test(of(id).lastLine ?? ""));
            await send(id, "Reply with the word later.");
            await until("said later", () => /later/i.test(of(id).lastLine ?? ""));
          }),
          run("background", async (id) => {
            await send(id, "Use the Agent tool with run_in_background true for a subagent that runs `sleep 6; echo hi` with Bash and reports. Then say started at once, without waiting. When it reports, say finished.");
            await until("finished", () => /finished/i.test(of(id).lastLine ?? "") && of(id).status === "idle");
          }),
          run("stop", async (id) => {
            await send(id, "Run the shell command `sleep 30` with Bash in the foreground.");
            await tool(id);
            await hub.pals.stopTurn(id, "app");
          }, "idle"),
          (async () => {
            hub.userMessage(SLEEP, "app");
            await until("the assistant's tool", () => (hub.conversation as any).openTools.size > 0);
            hub.userMessage("Also say banana.", "app");
            await until("the assistant idle", () => hub.conversation.quiet);
            await tick(1_500);
            console.log("[live] assistant:", hub.chat.since(0).filter((m) => m.role === "assistant").map((m) => m.text));
          })(),
        ]);
        const missed = logs.filter((l) => /idle, but|left out/.test(l));
        console.log("[live] missed:", missed);
        expect(missed).toEqual([]);
      } finally {
        await hub.pals.stopAndWait();
        hub.conversation.process?.close();
        const at = [...sids.map((s) => transcriptPath(claudeDir, cwd, s))];
        for (const p of at) rmSync(p, { force: true });
        rmSync(cwd, { recursive: true, force: true });
        hub.stop();
      }
    },
    170_000,
  );
});
