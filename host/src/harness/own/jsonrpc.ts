// A JSON-RPC 2.0 peer over a child process' stdio, one message a line: what
// the harnesses that aren't Claude Code speak (ACP for Antigravity, the SDK
// protocol for DeepSeek Harness). Requests both ways and notifications.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

export type RequestHandler = (method: string, params: any) => Promise<unknown>;
export type NotificationHandler = (method: string, params: any) => void;

export class RpcError extends Error {
  constructor(
    message: string,
    readonly code: number,
    readonly data?: unknown,
  ) {
    super(message);
  }
}

export interface RpcProcess {
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string | undefined>;
}

export class JsonRpcPeer {
  private proc: ChildProcessWithoutNullStreams;
  private buf = "";
  private nextId = 1;
  private waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private gone: string | null = null;
  /** When it last said anything (ms): the stall watchdog's sign of life. */
  lastActivity = Date.now();
  readonly pid: number | undefined;

  constructor(
    p: RpcProcess,
    private on: {
      request: RequestHandler;
      notification: NotificationHandler;
      exit: (why: string | null) => void;
      stderr?: (s: string) => void;
    },
  ) {
    this.proc = spawn(p.command, p.args, { cwd: p.cwd, env: (p.env ?? process.env) as NodeJS.ProcessEnv, stdio: ["pipe", "pipe", "pipe"] });
    this.pid = this.proc.pid;
    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", (d: string) => this.read(d));
    this.proc.stderr.on("data", (d) => this.on.stderr?.(String(d)));
    this.proc.on("error", (e) => this.end(e.message));
    this.proc.on("exit", (code, signal) => this.end(signal ? `signal ${signal}` : code ? `exit ${code}` : null));
    this.proc.stdin.on("error", () => {});
  }

  get closed(): boolean {
    return this.gone !== null;
  }

  request<T = any>(method: string, params: unknown): Promise<T> {
    if (this.gone !== null) return Promise.reject(new Error(this.gone || "closed"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.write({ id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    if (this.gone === null) this.write({ method, params });
  }

  kill(): void {
    if (this.gone !== null) return;
    try {
      this.proc.stdin.end();
    } catch {
      /* gone */
    }
    this.proc.kill("SIGTERM");
    // Not gone in a while: for good.
    const t = setTimeout(() => {
      if (this.proc.exitCode === null && this.proc.signalCode === null) this.proc.kill("SIGKILL");
    }, 3000);
    (t as any).unref?.();
  }

  /** Resolves once the process is gone. */
  exited(): Promise<void> {
    if (this.proc.exitCode !== null || this.proc.signalCode !== null) return Promise.resolve();
    return new Promise((r) => this.proc.once("exit", () => r()));
  }

  private write(m: Record<string, unknown>): void {
    try {
      this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
    } catch (e) {
      this.end(e instanceof Error ? e.message : String(e));
    }
  }

  private read(d: string): void {
    this.lastActivity = Date.now();
    this.buf += d;
    let i: number;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      let m: any;
      try {
        m = JSON.parse(line);
      } catch {
        this.on.stderr?.(`[not json] ${line.slice(0, 200)}\n`);
        continue;
      }
      this.handle(m);
    }
  }

  private handle(m: any): void {
    if (m.id != null && !m.method) {
      const w = this.waiting.get(m.id);
      if (!w) return;
      this.waiting.delete(m.id);
      if (m.error) w.reject(new RpcError(String(m.error.message ?? "error"), Number(m.error.code ?? -1), m.error.data));
      else w.resolve(m.result);
      return;
    }
    if (m.id != null && m.method) {
      this.on.request(m.method, m.params).then(
        (result) => this.write({ id: m.id, result: result ?? null }),
        (e) => this.write({ id: m.id, error: { code: e instanceof RpcError ? e.code : -32603, message: e instanceof Error ? e.message : String(e) } }),
      );
      return;
    }
    if (m.method) {
      try {
        this.on.notification(m.method, m.params);
      } catch (e) {
        this.on.stderr?.(`[notification ${m.method}] ${e instanceof Error ? e.message : e}\n`);
      }
    }
  }

  private end(why: string | null): void {
    if (this.gone !== null) return;
    this.gone = why ?? "";
    for (const w of this.waiting.values()) w.reject(new Error(why || "the process ended"));
    this.waiting.clear();
    this.on.exit(why);
  }
}
