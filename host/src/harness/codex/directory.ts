// Codex's own conversations (its app's, its CLI's and its IDE extension's):
// listed with thread/list, and one's history read with thread/read, each
// through a short-lived `codex app-server` of its own. The history is written
// once, as Palo's transcript, when the conversation is taken over.
import { homedir } from "node:os";
import { JsonRpcPeer } from "../own/jsonrpc.ts";
import type { OwnEntry } from "../own/transcript.ts";
import { newId } from "../../util.ts";

/** One conversation as its list has it (updatedAt: ms). */
export interface CodexListed {
  sessionId: string;
  cwd: string;
  title: string;
  firstPrompt: string;
  updatedAt: number;
}

/** Where the conversations come from (tests give their own). */
export interface CodexDirectory {
  list(): Promise<CodexListed[]>;
  /** Its conversation so far, as Palo's transcript entries. */
  load(sessionId: string): Promise<OwnEntry[]>;
  /** The models its account has, and the one it starts on. */
  models(): Promise<{ models: { value: string; displayName: string; efforts: string[] }[]; current?: string }>;
}

const LIST_TIMEOUT_MS = 20_000;
const LOAD_TIMEOUT_MS = 60_000;
const MAX_PAGES = 5;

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

/** The words of a user message's content. */
function wordsOf(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((c: any) => (c?.type === "text" ? String(c.text ?? "") : ""))
    .join("\n")
    .trim();
}

/** A thread's turns as Palo's transcript: the owner's words and its replies. */
export function entriesOf(turns: any[]): OwnEntry[] {
  const out: OwnEntry[] = [];
  for (const turn of turns ?? []) {
    const start = Number(turn?.startedAt ?? 0) * 1000;
    const end = Number(turn?.completedAt ?? turn?.startedAt ?? 0) * 1000;
    for (const item of turn?.items ?? []) {
      if (item?.type === "userMessage") {
        const text = wordsOf(item.content);
        if (text) out.push({ type: "user", uuid: newId("u_"), ts: start, text });
      } else if (item?.type === "agentMessage") {
        const text = String(item.text ?? "").trim();
        if (text) out.push({ type: "assistant", uuid: String(item.id || newId("m_")), ts: end, text });
      }
    }
  }
  // (Times it doesn't say: a second apart, so the order stays.)
  let last = 0;
  for (const e of out) {
    if (!e.ts || e.ts <= last) e.ts = last + 1000;
    last = e.ts;
  }
  return out;
}

/** Codex's own process (`command app-server`), for one look. */
export function codexDirectory(command: () => string | null): CodexDirectory {
  const run = async <T>(ms: number, what: string, f: (peer: JsonRpcPeer) => Promise<T>): Promise<T> => {
    const bin = command();
    if (!bin) throw new Error("not installed");
    const peer = new JsonRpcPeer(
      { command: bin, args: ["app-server"], cwd: homedir() },
      {
        request: async (m) => {
          throw new Error(`unsupported: ${m}`);
        },
        notification: () => {},
        exit: () => {},
      },
    );
    try {
      return await timeLimit(
        (async () => {
          await peer.request("initialize", { clientInfo: { name: "palo", title: "Palo", version: "1" }, capabilities: { experimentalApi: true } });
          peer.notify("initialized", {});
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
      run(LIST_TIMEOUT_MS, "thread/list", async (peer) => {
        const out: CodexListed[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < MAX_PAGES; page++) {
          const r: any = await peer.request("thread/list", { limit: 100, sortKey: "updated_at", useStateDbOnly: true, ...(cursor ? { cursor } : {}) });
          for (const s of Array.isArray(r?.data) ? r.data : []) {
            if (!s?.id || s.ephemeral) continue;
            out.push({
              sessionId: String(s.id),
              cwd: String(s.cwd ?? ""),
              title: String(s.name ?? ""),
              firstPrompt: String(s.preview ?? ""),
              updatedAt: Number(s.updatedAt ?? 0) * 1000,
            });
          }
          cursor = typeof r?.nextCursor === "string" && r.nextCursor ? r.nextCursor : undefined;
          if (!cursor) break;
        }
        return out;
      }),
    load: (sessionId) =>
      run(LOAD_TIMEOUT_MS, "thread/read", async (peer) => {
        const r: any = await peer.request("thread/read", { threadId: sessionId, includeTurns: true });
        return entriesOf(r?.thread?.turns ?? []);
      }),
    models: () =>
      run(LIST_TIMEOUT_MS, "model/list", async (peer) => {
        const r: any = await peer.request("model/list", {});
        const data: any[] = Array.isArray(r?.data) ? r.data : [];
        const models = data
          .filter((m) => !m.hidden)
          .map((m) => ({ value: String(m.model ?? m.id), displayName: String(m.displayName ?? m.model), efforts: (m.supportedReasoningEfforts ?? []).map((e: any) => String(e.reasoningEffort)) }));
        const current = data.find((m) => m.isDefault)?.model;
        return { models, ...(current ? { current: String(current) } : {}) };
      }),
  };
}
