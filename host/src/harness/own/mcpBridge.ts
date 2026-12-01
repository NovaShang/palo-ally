// The MCP server (stdio) a harness that isn't Claude Code starts for an
// agent's Palo tools (toolBridge.ts): it lists and runs them by asking the
// host over PALO_TOOLS_SOCK with the session's PALO_TOOLS_TOKEN. Nothing but
// stdio JSON-RPC on stdout.
import { connect } from "node:net";

const sock = process.env.PALO_TOOLS_SOCK ?? "";
const token = process.env.PALO_TOOLS_TOKEN ?? "";
let next = 1;
const waiting = new Map<number, (r: any) => void>();
let host: ReturnType<typeof connect> | null = null;
let hostBuf = "";

function ask(q: Record<string, unknown>): Promise<any> {
  if (!host) {
    host = connect(sock);
    host.setEncoding("utf8");
    host.on("data", (d: string) => {
      hostBuf += d;
      let i: number;
      while ((i = hostBuf.indexOf("\n")) >= 0) {
        const line = hostBuf.slice(0, i);
        hostBuf = hostBuf.slice(i + 1);
        try {
          const r = JSON.parse(line);
          waiting.get(r.id)?.(r);
          waiting.delete(r.id);
        } catch {
          /* ignore */
        }
      }
    });
    host.on("error", (e) => {
      for (const w of waiting.values()) w({ error: `Palo isn't reachable: ${e.message}` });
      waiting.clear();
      host = null;
    });
    host.on("close", () => (host = null));
  }
  const id = next++;
  return new Promise((r) => {
    waiting.set(id, r);
    host!.write(JSON.stringify({ ...q, id, token }) + "\n");
  });
}

const out = (m: Record<string, unknown>): void => void process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");

async function handle(m: any): Promise<void> {
  if (m.id == null) return; // notifications (initialized, cancelled): nothing to do
  switch (m.method) {
    case "initialize":
      return out({ id: m.id, result: { protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "paloally", version: "1" } } });
    case "ping":
      return out({ id: m.id, result: {} });
    case "tools/list": {
      const r = await ask({ op: "list" });
      return out(r.error ? { id: m.id, error: { code: -32603, message: r.error } } : { id: m.id, result: { tools: r.tools } });
    }
    case "tools/call": {
      const r = await ask({ op: "call", name: m.params?.name, args: m.params?.arguments ?? {} });
      return out({ id: m.id, result: { content: [{ type: "text", text: r.error ? String(r.error) : String(r.text ?? "") }], ...(r.error ? { isError: true } : {}) } });
    }
    default:
      return out({ id: m.id, error: { code: -32601, message: `unknown method ${m.method}` } });
  }
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d: string) => {
  buf += d;
  let i: number;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    try {
      void handle(JSON.parse(line));
    } catch {
      /* not JSON */
    }
  }
});
process.stdin.on("end", () => process.exit(0));
