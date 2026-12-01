// The conversation of an agent whose harness keeps none we can read (ACP's
// Antigravity replays history without ids; DeepSeek Harness keeps it
// compressed in its own format): Palo writes its own, a JSON line per entry,
// as the words go in and come out, and the app's pages are read from it.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ChatMessage } from "../../types.ts";
import { t as tr } from "../../i18n/index.ts";
import type { HarnessEntry, HistoryMapOptions, HistoryStore, SessionRef } from "../types.ts";

/** One line of it. */
export interface OwnEntry {
  type: "user" | "assistant" | "notice";
  uuid: string; // the owner's message: the id it was sent under; a reply: its message id
  ts: number;
  text: string;
  from?: string; // a user line that isn't the owner's: whose (the assistant, another session)
  model?: string; // a reply: the model that wrote it
  costUsd?: number; // a reply's turn: what it cost, when the harness says
  usage?: { input: number; output: number; cacheRead?: number }; // a reply's turn: tokens
}

export class OwnTranscripts {
  constructor(private root: string) {}

  path(ref: SessionRef): string {
    return join(this.root, `${ref.sessionId}.jsonl`);
  }

  append(ref: SessionRef, e: OwnEntry): void {
    const p = this.path(ref);
    mkdirSync(dirname(p), { recursive: true });
    appendFileSync(p, JSON.stringify(e) + "\n", { mode: 0o600 });
  }

  /**
   * A conversation taken over from the harness' own app or CLI: what it said
   * so far, written as Palo's (the file is there even when it said nothing,
   * so the agent resumes it rather than starting a new one).
   */
  replace(ref: SessionRef, entries: OwnEntry[]): void {
    const p = this.path(ref);
    mkdirSync(dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.tmp`;
    writeFileSync(tmp, entries.map((e) => JSON.stringify(e) + "\n").join(""), { mode: 0o600 });
    renameSync(tmp, p);
  }

  read(ref: SessionRef): OwnEntry[] {
    const p = this.path(ref);
    if (!existsSync(p)) return [];
    const out: OwnEntry[] = [];
    for (const line of readFileSync(p, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line));
      } catch {
        /* a line cut short by a crash */
      }
    }
    return out;
  }

  /** The app's view of its entries. */
  toMessages(entries: HarnessEntry[], map: HistoryMapOptions): ChatMessage[] {
    const out: ChatMessage[] = [];
    for (const e of entries as OwnEntry[]) {
      const m = entryMessage(e, map);
      if (m) out.push(m);
    }
    return out;
  }

  store(o: { prices?: (model: string | undefined) => { input: number; output: number; cacheRead: number } | undefined } = {}): HistoryStore {
    const day = (ts: number, tz: string) => new Date(ts).toLocaleDateString("en-CA", { timeZone: tz });
    return {
      exists: (ref) => existsSync(this.path(ref)),
      page: async (ref, { map, pick }) => pick(this.toMessages(this.read(ref), map)),
      toMessages: (entries, map) => this.toMessages(entries, map),
      tail: (ref) => this.read(ref).slice(-200),
      head: (ref) => this.read(ref).slice(0, 50),
      model: (entries) => [...(entries as OwnEntry[])].reverse().find((e) => e.type === "assistant" && e.model)?.model ?? null,
      lastLine: (entries) => {
        const e = [...(entries as OwnEntry[])].reverse().find((x) => x.type === "assistant" && x.text.trim());
        return e ? e.text.trim().split("\n")[0]!.slice(0, 200) : undefined;
      },
      // Nothing reaches it but through the host: there is nothing else to follow.
      follow: () => ({ start() {}, poke() {}, stop() {} }),
      entryMessage: (e, map) => entryMessage(e as OwnEntry, map),
      took: (ref, uuid) => this.read(ref).some((e) => e.uuid === uuid),
      growth: (ref) => {
        try {
          const st = statSync(this.path(ref));
          return `${st.size}:${st.mtimeMs}`;
        } catch {
          return "";
        }
      },
      size: (ref) => {
        try {
          return statSync(this.path(ref)).size;
        } catch {
          return null;
        }
      },
      spentOn: (ref, d, tz) => {
        let usd = 0;
        for (const e of this.read(ref)) {
          if (e.type !== "assistant" || day(e.ts, tz) !== d) continue;
          if (typeof e.costUsd === "number") usd += e.costUsd;
          else if (e.usage) {
            const p = o.prices?.(e.model);
            if (p) usd += (e.usage.input * p.input + e.usage.output * p.output + (e.usage.cacheRead ?? 0) * p.cacheRead) / 1e6;
          }
        }
        return usd;
      },
      locate: (ref) => this.path(ref),
    };
  }
}

function entryMessage(e: OwnEntry, map: HistoryMapOptions): ChatMessage | null {
  if (!e || typeof e.uuid !== "string") return null;
  const base = { seq: e.ts, id: e.uuid, ts: e.ts, pal: map.pal };
  if (e.type === "notice") return { ...base, role: "system", kind: "notice", text: e.text, channel: "system" };
  if (e.type === "assistant") return { ...base, role: "assistant", kind: "text", text: e.text, channel: "app" };
  if (e.from) return { ...base, role: "user", kind: "text", text: e.text, channel: "system", from: e.from };
  const sent = map.recall?.(e.uuid);
  if (sent) return { ...base, role: "user", kind: "text", text: sent.text, channel: "app", ...(sent.attachments.length ? { attachments: sent.attachments } : {}) };
  return { ...base, role: "user", kind: "text", text: e.text, channel: "app" };
}

/** A compaction, as the conversation shows it. */
export const compactedNotice = (): string => tr("pals.compacted");
