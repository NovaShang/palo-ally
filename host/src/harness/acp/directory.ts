// An ACP agent's own conversations (Antigravity's: its app's and its CLI's
// too): listed with session/list, and one's history replayed with
// session/load, each through a short-lived process of its own. The replay
// has no ids or times; it is written once, as Palo's transcript, when the
// conversation is taken over.
import { homedir } from "node:os";
import { JsonRpcPeer } from "../own/jsonrpc.ts";
import type { OwnEntry } from "../own/transcript.ts";
import { newId } from "../../util.ts";

/** One conversation as its list has it (updatedAt: ms, 0 when it doesn't say). */
export interface AcpListed {
  sessionId: string;
  cwd: string;
  title: string;
  updatedAt: number;
}

/** Where the conversations come from (tests give their own). */
export interface AcpDirectory {
  list(): Promise<AcpListed[]>;
  /** Its conversation so far, as Palo's transcript entries (the last at `updatedAt`). */
  load(sessionId: string, cwd: string, updatedAt: number): Promise<OwnEntry[]>;
}

const LIST_TIMEOUT_MS = 20_000;
const LOAD_TIMEOUT_MS = 90_000;
const MAX_PAGES = 20;

function timeLimit<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${what} timed out`)), ms);
      (timer as any).unref?.();
    }),
  ]).finally(() => clearTimeout(timer));
}

function stamp(iso: unknown): number {
  const ms = Date.parse(String(iso ?? ""));
  // (It says year 1 for one it never wrote to.)
  return Number.isFinite(ms) && ms > Date.UTC(2000, 0, 1) ? ms : 0;
}

/** The agent's own process (`command args`), for one look; `onNote` hears its notifications. */
export function acpDirectory(command: () => string | null, args: string[]): AcpDirectory {
  const run = async <T>(ms: number, what: string, f: (peer: JsonRpcPeer) => Promise<T>, onNote?: (method: string, p: any) => void): Promise<T> => {
    const bin = command();
    if (!bin) throw new Error("not installed");
    const peer = new JsonRpcPeer(
      { command: bin, args, cwd: homedir() },
      {
        request: async (m) => {
          throw new Error(`unsupported: ${m}`);
        },
        notification: (m, p) => onNote?.(m, p),
        exit: () => {},
      },
    );
    try {
      return await timeLimit(
        (async () => {
          await peer.request("initialize", {
            protocolVersion: 1,
            clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
            clientInfo: { name: "palo", version: "1" },
          });
          return await f(peer);
        })(),
        ms,
        what,
      );
    } finally {
      peer.kill();
    }
  };
  return {
    list: () =>
      run(LIST_TIMEOUT_MS, "session/list", async (peer) => {
        const out: AcpListed[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < MAX_PAGES; page++) {
          const r: any = await peer.request("session/list", cursor ? { cursor } : {});
          for (const s of Array.isArray(r?.sessions) ? r.sessions : []) {
            if (!s?.sessionId) continue;
            out.push({ sessionId: String(s.sessionId), cwd: String(s.cwd ?? ""), title: String(s.title ?? ""), updatedAt: stamp(s.updatedAt) });
          }
          cursor = typeof r?.nextCursor === "string" && r.nextCursor ? r.nextCursor : undefined;
          if (!cursor) break;
        }
        return out;
      }),
    load: (sessionId, cwd, updatedAt) => {
      const replay = new Replay();
      return run(
        LOAD_TIMEOUT_MS,
        "session/load",
        async (peer) => {
          await peer.request("session/load", { sessionId, cwd, mcpServers: [] });
          // (What it replays comes before its answer; a moment for any still on the way.)
          await new Promise((r) => setTimeout(r, 100));
          return replay.entries(updatedAt || Date.now());
        },
        (m, p) => {
          if (m === "session/update" && p?.sessionId === sessionId) replay.add(p.update ?? {});
        },
      );
    },
  };
}

/**
 * A replayed conversation as Palo's transcript: the owner's words and the
 * agent's, each run of chunks one entry; a tool call ends the words before it
 * (as a live turn shows them). Times are made up, a second apart, ending at
 * its last change.
 */
export class Replay {
  private out: { type: "user" | "assistant"; text: string }[] = [];
  private cur: { type: "user" | "assistant"; text: string } | null = null;

  add(u: any): void {
    const kind = u?.sessionUpdate;
    if (kind === "user_message_chunk" || kind === "agent_message_chunk") {
      const type = kind === "user_message_chunk" ? "user" : "assistant";
      const text = u.content?.type === "text" ? String(u.content.text ?? "") : "";
      if (this.cur && this.cur.type !== type) this.flush();
      this.cur ??= { type, text: "" };
      this.cur.text += text;
      return;
    }
    if (kind === "tool_call") this.flush();
  }

  private flush(): void {
    if (this.cur?.text.trim()) this.out.push({ type: this.cur.type, text: this.cur.text.trim() });
    this.cur = null;
  }

  entries(lastAt: number): OwnEntry[] {
    this.flush();
    const n = this.out.length;
    return this.out.map((e, i) => ({ type: e.type, uuid: newId(e.type === "user" ? "u_" : "m_"), ts: lastAt - (n - 1 - i) * 1000, text: e.text }));
  }
}
