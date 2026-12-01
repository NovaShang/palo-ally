// DeepSeek Harness' own conversations (its TUI's, web's, headless runs' and
// Palo's alike): $DSH_HOME/sessions/<folder named after the path>/<session
// id>/, each with its log (session.v4.jsonl.zstd: one event a line) and a
// session.lock a process holds (flock) while it has the session open. Read
// only: listed from the logs' first lines and titles, and one's conversation
// copied into Palo's transcript when it is taken over.
import { execFile } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { OwnEntry } from "../own/transcript.ts";
import { compactedNotice } from "../own/transcript.ts";
import type { SessionInfo } from "../types.ts";
import { newId } from "../../util.ts";

/** What its list shows of one conversation, from its log. */
interface Head {
  id: string;
  cwd: string;
  title: string;
  firstPrompt: string;
  sub: boolean; // a subagent's (delegated), or one with nothing of the owner's in it
}

/** Which processes hold a lock file: pids (none: []), or null when it can't tell. */
export type LockHolders = (lockPath: string) => Promise<number[] | null>;

// lsof lists the processes that have the file open: dsh opens session.lock only to hold it.
export const lsofHolders: LockHolders = (lockPath) =>
  new Promise((resolve) => {
    execFile("/usr/sbin/lsof", ["-t", "-w", "--", lockPath], { timeout: 10_000 }, (err, stdout) => {
      const pids = String(stdout ?? "")
        .split(/\s+/)
        .map(Number)
        .filter((n) => n > 0);
      if (pids.length) return resolve(pids);
      // (It exits 1 when nothing has the file open; no lsof, or it timed out: can't tell.)
      resolve(err && (typeof (err as any).code !== "number" || (err as any).killed) ? null : []);
    });
  });

const LOG = /^session(\.v(\d+))?\.jsonl(\.zstd)?$/;

/** The text parts of a message's content, joined. */
function textOf(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .filter((c: any) => c?.type === "text")
    .map((c: any) => String(c.text ?? ""))
    .join("")
    .trim();
}

export class DshSessions {
  private heads = new Map<string, { key: string; head: Head }>(); // by log path

  constructor(private home: () => string) {}

  private root(): string {
    return join(this.home(), "sessions");
  }

  /** A session's log: the newest format there is. */
  private logIn(dir: string): string | null {
    let best: { file: string; v: number } | null = null;
    try {
      for (const f of readdirSync(dir)) {
        const m = LOG.exec(f);
        if (!m) continue;
        const v = Number(m[2] ?? 0) * 2 + (m[3] ? 1 : 0);
        if (!best || v > best.v) best = { file: f, v };
      }
    } catch {
      return null;
    }
    return best ? join(dir, best.file) : null;
  }

  /** Every session's folder with its log, newest change first. */
  private dirs(): { dir: string; log: string; mtime: number; size: number }[] {
    const out: { dir: string; log: string; mtime: number; size: number }[] = [];
    let projects: string[] = [];
    try {
      projects = readdirSync(this.root());
    } catch {
      return [];
    }
    for (const p of projects) {
      let ids: string[] = [];
      try {
        ids = readdirSync(join(this.root(), p));
      } catch {
        continue;
      }
      for (const id of ids) {
        const dir = join(this.root(), p, id);
        const log = this.logIn(dir);
        if (!log) continue;
        try {
          const st = statSync(log);
          out.push({ dir, log, mtime: st.mtimeMs, size: st.size });
        } catch {
          /* gone meanwhile */
        }
      }
    }
    return out.sort((a, b) => b.mtime - a.mtime);
  }

  /** Its events, one a line (a line cut short is left out). */
  events(log: string): any[] {
    let text: string;
    try {
      const raw = readFileSync(log);
      text = log.endsWith(".zstd") ? new TextDecoder().decode(Bun.zstdDecompressSync(raw)) : raw.toString("utf8");
    } catch {
      return [];
    }
    const out: any[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line));
      } catch {
        /* a line cut short */
      }
    }
    return out;
  }

  private head(log: string, key: string): Head | null {
    const known = this.heads.get(log);
    if (known?.key === key) return known.head;
    const events = this.events(log);
    const first = events[0];
    if (first?.type !== "session" || !first.id) return null;
    let title = "";
    let firstPrompt = "";
    for (const e of events) {
      if (e.type === "session/title" && e.data?.title) title = String(e.data.title);
      else if (!firstPrompt && e.type === "user/message" && e.data?.source?.kind === "user") firstPrompt = textOf(e.data.content);
    }
    const head: Head = { id: String(first.id), cwd: String(first.cwd ?? ""), title, firstPrompt, sub: Number(first.delegationDepth ?? 0) > 0 || !firstPrompt };
    this.heads.set(log, { key, head });
    return head;
  }

  private info(head: Head, d: { mtime: number; size: number }): SessionInfo {
    return { sessionId: head.id, summary: head.title, firstPrompt: head.firstPrompt, lastModified: d.mtime, cwd: head.cwd, fileSize: d.size };
  }

  /** Its conversations, newest first (at most `limit`): the owner's, not its subagents'. */
  list(limit: number): SessionInfo[] {
    const out: SessionInfo[] = [];
    for (const d of this.dirs()) {
      if (out.length >= limit) break;
      const h = this.head(d.log, `${d.mtime}:${d.size}`);
      if (h && !h.sub && h.cwd) out.push(this.info(h, d));
    }
    return out;
  }

  /** One session's folder (it is named after its id). */
  find(sessionId: string): { dir: string; log: string; mtime: number; size: number } | null {
    if (!sessionId || sessionId.includes("/") || sessionId.startsWith(".")) return null;
    let projects: string[] = [];
    try {
      projects = readdirSync(this.root());
    } catch {
      return null;
    }
    for (const p of projects) {
      const dir = join(this.root(), p, sessionId);
      if (!existsSync(dir)) continue;
      const log = this.logIn(dir);
      if (!log) continue;
      try {
        const st = statSync(log);
        return { dir, log, mtime: st.mtimeMs, size: st.size };
      } catch {
        continue;
      }
    }
    return null;
  }

  infoOf(sessionId: string): SessionInfo | undefined {
    const d = this.find(sessionId);
    const h = d && this.head(d.log, `${d.mtime}:${d.size}`);
    return d && h && h.id === sessionId && h.cwd ? this.info(h, d) : undefined;
  }

  /** Its conversation as Palo's transcript: the owner's words, the replies, compactions. */
  entries(log: string): OwnEntry[] {
    const out: OwnEntry[] = [];
    for (const e of this.events(log)) {
      const d = e?.data ?? {};
      const ts = Number(e?.time) || 0;
      if (e?.type === "user/message" && d.source?.kind === "user") {
        const text = textOf(d.content);
        if (text) out.push({ type: "user", uuid: String(d.id ?? newId("u_")), ts, text });
      } else if (e?.type === "assistant/message") {
        const text = textOf(d.message?.content);
        const model = d.message?.source?.model;
        if (text) out.push({ type: "assistant", uuid: String(d.id ?? newId("m_")), ts, text, ...(typeof model === "string" && model ? { model } : {}) });
      } else if (e?.type === "compaction/end") {
        out.push({ type: "notice", uuid: newId("n_"), ts, text: compactedNotice() });
      }
    }
    return out;
  }
}
