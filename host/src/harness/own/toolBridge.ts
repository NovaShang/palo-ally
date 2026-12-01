// Palo's own tools (palo_send, SendUserFile, add_pending…) for an agent whose
// harness takes them only as an MCP server it starts itself (Antigravity's
// ACP, DeepSeek Harness): the harness starts mcpBridge.ts, which asks this
// socket for the session's tools and runs them here. Each session gets a
// token; the bridge sees only that session's tools.
import { createServer, type Server, type Socket } from "node:net";
import { existsSync, mkdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import type { ToolSpec } from "../types.ts";

export interface BridgeLaunch {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export class ToolBridge {
  private server: Server | null = null;
  private sessions = new Map<string, ToolSpec[]>();

  constructor(private socketPath: string) {}

  /** The tools of one session, until it ends; how the harness starts the bridge for them. */
  open(specs: ToolSpec[]): { launch: BridgeLaunch; close: () => void } {
    this.listen();
    const token = randomBytes(18).toString("hex");
    this.sessions.set(token, specs);
    return {
      launch: {
        command: process.execPath,
        args: [join(import.meta.dir, "mcpBridge.ts")],
        env: { PALO_TOOLS_SOCK: this.socketPath, PALO_TOOLS_TOKEN: token },
      },
      close: () => this.sessions.delete(token),
    };
  }

  stop(): void {
    this.server?.close();
    this.server = null;
    try {
      unlinkSync(this.socketPath);
    } catch {
      /* not there */
    }
  }

  private listen(): void {
    if (this.server) return;
    mkdirSync(dirname(this.socketPath), { recursive: true });
    if (existsSync(this.socketPath)) unlinkSync(this.socketPath);
    this.server = createServer((s) => this.serve(s));
    this.server.listen(this.socketPath);
    this.server.unref();
  }

  private serve(s: Socket): void {
    let buf = "";
    s.setEncoding("utf8");
    s.on("error", () => {});
    s.on("data", (d: string) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        void this.answer(line).then((r) => s.write(JSON.stringify(r) + "\n"));
      }
    });
  }

  private async answer(line: string): Promise<Record<string, unknown>> {
    let q: any;
    try {
      q = JSON.parse(line);
    } catch {
      return { error: "bad request" };
    }
    const specs = this.sessions.get(String(q.token ?? ""));
    if (!specs) return { id: q.id, error: "this session's tools are gone" };
    if (q.op === "list") {
      return {
        id: q.id,
        tools: specs.map((t) => ({ name: t.name, description: t.description, inputSchema: z.toJSONSchema(z.object(t.schema)) })),
      };
    }
    const spec = specs.find((t) => t.name === q.name);
    if (!spec) return { id: q.id, error: `no tool ${q.name}` };
    try {
      const parsed = z.object(spec.schema).parse(q.args ?? {});
      return { id: q.id, text: await spec.run(parsed) };
    } catch (e) {
      return { id: q.id, error: e instanceof Error ? e.message : String(e) };
    }
  }
}
