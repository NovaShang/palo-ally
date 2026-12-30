import type { DisconnectReason, HostTransport, TransportEvent } from "./transport";

export class RPCError extends Error {
  readonly code: "notConnected" | "disconnected" | "timeout" | "remote" | "badResponse";

  constructor(
    code: "notConnected" | "disconnected" | "timeout" | "remote" | "badResponse",
    message?: string,
  ) {
    super(
      message ??
        (code === "timeout"
          ? "等太久了，稍后再试"
          : code === "badResponse"
            ? "收到的回复看不懂"
            : "暂时连不上，等连上了再试"),
    );
    this.name = "RPCError";
    this.code = code;
  }
}

export type RPCEventHandler = (data: unknown) => void;
export type ConnectionListener = (
  connected: boolean,
  reason?: DisconnectReason,
) => void;

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * JSON-RPC client with numeric request ids, timeout handling, and event
 * subscription over any HostTransport.
 */
export class RPCClient {
  readonly transport: HostTransport;
  defaultTimeoutMs: number;
  reconnectOnTimeout = true;
  timeoutCount = 0;

  private nextId = 1;
  private pending = new Map<number, PendingCall>();
  private eventListeners = new Map<string, Set<RPCEventHandler>>();
  private anyEventListeners = new Set<(event: string, data: unknown) => void>();
  private connectionListeners = new Set<ConnectionListener>();
  private unsubTransport: (() => void) | null = null;
  private connected = false;

  constructor(transport: HostTransport, defaultTimeoutMs = 20_000) {
    this.transport = transport;
    this.defaultTimeoutMs = defaultTimeoutMs;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  async start(): Promise<void> {
    if (!this.unsubTransport) {
      this.unsubTransport = this.transport.subscribe((ev) => this.handleEvent(ev));
    }
    await this.transport.start();
  }

  async stop(): Promise<void> {
    await this.transport.stop();
    if (this.unsubTransport) {
      this.unsubTransport();
      this.unsubTransport = null;
    }
  }

  onEvent(event: string, handler: RPCEventHandler): () => void {
    let set = this.eventListeners.get(event);
    if (!set) {
      set = new Set();
      this.eventListeners.set(event, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
      if (set && set.size === 0) {
        this.eventListeners.delete(event);
      }
    };
  }

  onAnyEvent(handler: (event: string, data: unknown) => void): () => void {
    this.anyEventListeners.add(handler);
    return () => {
      this.anyEventListeners.delete(handler);
    };
  }

  onConnectionChange(listener: ConnectionListener): () => void {
    this.connectionListeners.add(listener);
    return () => {
      this.connectionListeners.delete(listener);
    };
  }

  call<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = this.defaultTimeoutMs,
  ): Promise<T> {
    if (!this.connected) {
      return Promise.reject(new RPCError("notConnected"));
    }

    const id = this.nextId++;
    const payload = JSON.stringify({ id, method, params });

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        this.timeoutCount += 1;
        reject(new RPCError("timeout"));
        if (this.connected && this.reconnectOnTimeout) {
          void this.transport.forceReconnect();
        }
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });

      this.transport.send(payload).catch(() => {
        const entry = this.pending.get(id);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pending.delete(id);
        entry.reject(new RPCError("notConnected"));
      });
    });
  }

  private handleEvent(ev: TransportEvent): void {
    if (ev.type === "connected") {
      this.connected = true;
      for (const listener of this.connectionListeners) {
        listener(true);
      }
      return;
    }

    if (ev.type === "disconnected") {
      const wasConnected = this.connected;
      this.connected = false;
      this.failAll(new RPCError("disconnected"));
      if (wasConnected || ev.reason.kind !== "closed") {
        for (const listener of this.connectionListeners) {
          listener(false, ev.reason);
        }
      }
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      const raw = JSON.parse(ev.data);
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
      parsed = raw as Record<string, unknown>;
    } catch {
      return;
    }

    if (typeof parsed.event === "string") {
      const name = parsed.event;
      const data = "data" in parsed ? parsed.data : null;
      const handlers = this.eventListeners.get(name);
      if (handlers) {
        for (const handler of handlers) {
          handler(data);
        }
      }
      for (const listener of this.anyEventListeners) {
        listener(name, data);
      }
      return;
    }

    if (typeof parsed.id === "number") {
      const entry = this.pending.get(parsed.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      this.pending.delete(parsed.id);
      if (parsed.error !== undefined && parsed.error !== null) {
        const err = parsed.error as Record<string, unknown> | string;
        const msg =
          typeof err === "string"
            ? err
            : typeof err.message === "string"
              ? err.message
              : "error";
        entry.reject(new RPCError("remote", msg));
      } else {
        entry.resolve("result" in parsed ? parsed.result : null);
      }
    }
  }

  private failAll(err: Error): void {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
  }
}
