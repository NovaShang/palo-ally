// The Antigravity IDE's (and desktop app's) own conversations, in
// ~/.gemini/antigravity: `agy acp` hides them and won't resume them (agy
// 1.5.20), so Palo reads them itself. Its index is conversation_summaries.db
// (title, folder, last change, whether it's still working); each conversation
// is conversations/<id>.db, a SQLite table of steps whose payloads are
// protobuf: a step of type 14 is the owner's words (field 19.2), one of type
// 15 the agent's reply (20.1), each with its time (5.1.1, seconds). The same
// layout as agy's own store (~/.gemini/antigravity-cli). Files are copied
// before they're read, so a write in progress there is never touched.
import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { OwnEntry } from "../own/transcript.ts";
import { newId } from "../../util.ts";

export interface IdeListed {
  sessionId: string;
  cwd: string;
  title: string;
  updatedAt: number;
  /** It says it's still working on something (a turn, a command). */
  busy: boolean;
}

const USER_STEP = 14;
const REPLY_STEP = 15;

// ---------------- protobuf, as much as it takes ----------------

function varint(b: Uint8Array, i: number): [number, number] {
  let r = 0;
  let s = 0;
  for (;;) {
    if (i >= b.length) throw new Error("short");
    const x = b[i++]!;
    r += (x & 0x7f) * 2 ** s;
    s += 7;
    if (!(x & 0x80)) return [r, i];
  }
}

/** The fields of one message: number → its values (numbers, or bytes for length-delimited ones). */
export function fields(b: Uint8Array): Map<number, (number | Uint8Array)[]> {
  const out = new Map<number, (number | Uint8Array)[]>();
  let i = 0;
  while (i < b.length) {
    let key: number;
    [key, i] = varint(b, i);
    const f = Math.floor(key / 8);
    const w = key & 7;
    let v: number | Uint8Array;
    if (w === 0) [v, i] = varint(b, i);
    else if (w === 2) {
      let n: number;
      [n, i] = varint(b, i);
      if (i + n > b.length) throw new Error("short");
      v = b.subarray(i, i + n);
      i += n;
    } else if (w === 1) {
      i += 8;
      continue;
    } else if (w === 5) {
      i += 4;
      continue;
    } else throw new Error(`wire type ${w}`);
    const list = out.get(f);
    if (list) list.push(v);
    else out.set(f, [v]);
  }
  return out;
}

/** The value at a path of field numbers (the first of each), or undefined. */
export function at(b: Uint8Array, path: number[]): number | Uint8Array | undefined {
  let cur: number | Uint8Array = b;
  for (const f of path) {
    if (!(cur instanceof Uint8Array)) return undefined;
    try {
      cur = fields(cur).get(f)?.[0] as number | Uint8Array;
    } catch {
      return undefined;
    }
    if (cur === undefined) return undefined;
  }
  return cur;
}

const text = (v: number | Uint8Array | undefined) => (v instanceof Uint8Array ? new TextDecoder().decode(v) : "");

/** One step's payload as a transcript entry (the owner's words or the agent's reply), else null. */
export function stepEntry(type: number, payload: Uint8Array): { type: "user" | "assistant"; text: string; ts: number } | null {
  const secs = at(payload, [5, 1, 1]);
  const ts = typeof secs === "number" ? secs * 1000 : 0;
  if (type === USER_STEP) {
    const t = text(at(payload, [19, 2])).trim();
    return t ? { type: "user", text: t, ts } : null;
  }
  if (type === REPLY_STEP) {
    const t = text(at(payload, [20, 1])).trim();
    return t ? { type: "assistant", text: t, ts } : null;
  }
  return null;
}

// ---------------- the store ----------------

/** A copy of a SQLite file (with its write-ahead log) to read, gone after `f`. */
function withCopy<T>(file: string, f: (db: Database) => T): T {
  const dir = mkdtempSync(join(tmpdir(), "palo-agy-"));
  try {
    const copy = join(dir, "c.db");
    copyFileSync(file, copy);
    for (const ext of ["-wal", "-shm"]) if (existsSync(file + ext)) copyFileSync(file + ext, copy + ext);
    const db = new Database(copy);
    try {
      return f(db);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function folderOf(uris: string): string {
  const first = String(uris ?? "")
    .split(/[\s,;\n]+/)
    .map((u) => u.replace(/^\[?"?|"?\]?$/g, ""))
    .find((u) => u.startsWith("file://"));
  if (!first) return "";
  try {
    return fileURLToPath(first);
  } catch {
    return "";
  }
}

function stamp(v: unknown): number {
  if (typeof v === "number") return v > 1e12 ? v : v * 1000;
  const ms = Date.parse(String(v ?? "").replace(" ", "T"));
  return Number.isFinite(ms) ? ms : 0;
}

export class IdeStore {
  constructor(private root: string) {}

  here(): boolean {
    return existsSync(join(this.root, "conversations"));
  }

  /** Its conversations (top-level ones), as its index has them; without an index, from the files. */
  list(): IdeListed[] {
    if (!this.here()) return [];
    const index = join(this.root, "conversation_summaries.db");
    if (existsSync(index)) {
      try {
        return withCopy(index, (db) =>
          (db.query("select conversation_id, title, preview, workspace_uris, last_modified_time, not_fully_idle, nesting_depth from conversation_summaries").all() as any[])
            .filter((r) => !Number(r.nesting_depth) && existsSync(this.file(String(r.conversation_id))))
            .map((r) => ({
              sessionId: String(r.conversation_id),
              cwd: folderOf(r.workspace_uris),
              title: String(r.title || r.preview || ""),
              updatedAt: stamp(r.last_modified_time),
              busy: !!Number(r.not_fully_idle),
            })),
        );
      } catch {
        /* an index it's rewriting: the files say enough */
      }
    }
    return readdirSync(join(this.root, "conversations"))
      .filter((f) => /^[0-9a-f-]{36}\.db$/.test(f))
      .map((f) => this.fromFile(f.slice(0, -3)))
      .filter((x): x is IdeListed => !!x);
  }

  private file(id: string): string {
    return join(this.root, "conversations", `${id}.db`);
  }

  // One conversation from its own file: its folder from its metadata, its title its first words.
  private fromFile(id: string): IdeListed | null {
    try {
      const f = this.file(id);
      const mtime = statSync(f).mtimeMs;
      return withCopy(f, (db) => {
        const meta = (db.query("select data from trajectory_metadata_blob limit 1").get() as any)?.data;
        const cwd = meta ? folderOf(text(at(new Uint8Array(meta), [1, 1])) || text(at(new Uint8Array(meta), [7]))) : "";
        const first = db.query(`select step_payload from steps where step_type = ${USER_STEP} order by idx limit 1`).get() as any;
        const words = first?.step_payload ? (stepEntry(USER_STEP, new Uint8Array(first.step_payload))?.text ?? "") : "";
        return { sessionId: id, cwd, title: words.split("\n")[0]!.slice(0, 80), updatedAt: mtime, busy: false };
      });
    } catch {
      return null;
    }
  }

  /** Its conversation so far, as Palo's transcript entries. */
  load(id: string): OwnEntry[] {
    return withCopy(this.file(id), (db) => {
      const out: OwnEntry[] = [];
      let last = 0;
      for (const r of db.query(`select step_type, step_payload from steps where step_type in (${USER_STEP}, ${REPLY_STEP}) order by idx`).all() as any[]) {
        if (!r.step_payload) continue;
        let e;
        try {
          e = stepEntry(Number(r.step_type), new Uint8Array(r.step_payload));
        } catch {
          continue;
        }
        if (!e) continue;
        const ts = e.ts > last ? e.ts : last + 1000;
        last = ts;
        out.push({ type: e.type, uuid: newId(e.type === "user" ? "u_" : "m_"), ts, text: e.text });
      }
      return out;
    });
  }
}
