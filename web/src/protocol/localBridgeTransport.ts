import {
  TransportError,
  type HostTransport,
  type TransportEvent,
  type TransportEventListener,
  type TransportRoute,
} from "./transport";

/**
 * Checks whether the loopback Unix-socket bridge (`/__local_rpc/status`) sees a
 * running PaloAlly daemon on this machine.
 */
export async function checkLocalServerAvailable(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    const res = await fetch("/__local_rpc/status", { cache: "no-store" });
    if (!res.ok) return false;
    const body = (await res.json()) as { available?: boolean };
    return Boolean(body.available);
  } catch {
    return false;
  }
}

/**
 * Connects directly to the same-machine PaloAlly daemon through the loopback
 * `/__local_rpc` WebSocket bridge, bypassing both relay and pairing.
 */
export class LocalBridgeTransport implements HostTransport {
  private listeners = new Set<TransportEventListener>();
  private ws: WebSocket | null = null;
  private stopped = true;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private connected = false;

  get isConnected(): boolean {
    return this.connected;
  }

  currentRoute(): TransportRoute | null {
    return this.connected ? "local" : null;
  }

  subscribe(listener: TransportEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(ev: TransportEvent): void {
    for (const listener of this.listeners) {
      listener(ev);
    }
  }

  async start(): Promise<void> {
    if (!this.stopped) return;
    this.stopped = false;
    this.attempt = 0;
    this.connect();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    const prev = this.ws;
    const wasConnected = this.connected;
    this.ws = null;
    this.connected = false;
    prev?.close();
    if (wasConnected) {
      this.emit({ type: "disconnected", reason: { kind: "closed" } });
    }
  }

  async send(message: string): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new TransportError("notConnected");
    }
    this.ws.send(message);
  }

  async reconnectNow(): Promise<void> {
    if (this.stopped) {
      await this.start();
      return;
    }
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.attempt = 0;
    const prev = this.ws;
    this.ws = null;
    this.connected = false;
    prev?.close();
    this.connect();
  }

  async forceReconnect(): Promise<void> {
    await this.reconnectNow();
  }

  private connect(): void {
    if (this.stopped || typeof window === "undefined") return;
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${window.location.host}/__local_rpc`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws || this.stopped) {
        ws.close();
        return;
      }
      this.attempt = 0;
      this.connected = true;
      this.emit({ type: "connected" });
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws || this.stopped) return;
      if (typeof ev.data === "string") {
        this.emit({ type: "message", data: ev.data });
      }
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.connected = false;
      if (this.stopped) return;
      this.emit({
        type: "disconnected",
        reason: {
          kind: "network",
          message: ev.reason || "本机服务连接已断开",
        },
      });
      const delay = Math.min(10_000, 500 * Math.pow(2, Math.min(this.attempt, 6)));
      this.attempt += 1;
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        this.connect();
      }, delay);
    };

    ws.onerror = () => {
      // onclose follows
    };
  }
}
