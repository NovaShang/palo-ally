// Mirrors ios/PaloAllyKit/Sources/PaloAllyKit/Transport/HostTransport.swift
import type { DirectEndpoints } from "./types";

export type DisconnectReason =
  | { kind: "closed" }
  | { kind: "network"; message: string }
  | { kind: "rejected"; message: string };

export type TransportEvent =
  | { type: "connected" }
  | { type: "disconnected"; reason: DisconnectReason }
  | { type: "message"; data: string };

export type TransportRoute = "local" | "lan" | "tailscale" | "relay";

export class TransportError extends Error {
  readonly code: "notConnected" | "timeout";

  constructor(code: "notConnected" | "timeout") {
    super(code === "notConnected" ? "还没连上" : "等太久了");
    this.name = "TransportError";
    this.code = code;
  }
}

export type TransportEventListener = (event: TransportEvent) => void;

export interface HostTransport {
  readonly isConnected: boolean;
  subscribe(listener: TransportEventListener): () => void;
  start(): Promise<void>;
  stop(): Promise<void>;
  send(message: string): Promise<void>;
  reconnectNow(): Promise<void>;
  forceReconnect(): Promise<void>;
  currentRoute(): TransportRoute | null;
  directEndpointsAdvertised?(endpoints: DirectEndpoints | null): void;
}

/**
 * In-process transport for demo mode and unit tests.
 * Host side listens via `onSend` and replies via `deliver()`.
 */
export class InMemoryTransport implements HostTransport {
  autoConnect: boolean;
  unreachable = false;
  onSend?: (message: string) => void | Promise<void>;
  onConnect?: () => void | Promise<void>;

  readonly sent: string[] = [];
  forcedReconnects = 0;

  private connected = false;
  private listeners = new Set<TransportEventListener>();

  constructor(autoConnect = true) {
    this.autoConnect = autoConnect;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  currentRoute(): TransportRoute | null {
    return null;
  }

  directEndpointsAdvertised(_endpoints: DirectEndpoints | null): void {
    // no-op for in-memory transport
  }

  subscribe(listener: TransportEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async start(): Promise<void> {
    if (this.autoConnect) {
      await this.simulateConnect();
    }
  }

  async stop(): Promise<void> {
    if (!this.connected) return;
    this.connected = false;
    this.emit({ type: "disconnected", reason: { kind: "closed" } });
  }

  async reconnectNow(): Promise<void> {
    if (!this.connected) {
      await this.simulateConnect();
    }
  }

  async forceReconnect(): Promise<void> {
    this.forcedReconnects += 1;
    if (this.connected) {
      this.simulateDisconnect({ kind: "network", message: "timeout" });
    }
    if (this.autoConnect) {
      await this.simulateConnect();
    }
  }

  async send(message: string): Promise<void> {
    if (!this.connected) {
      throw new TransportError("notConnected");
    }
    this.sent.push(message);
    if (this.onSend) {
      await this.onSend(message);
    }
  }

  deliver(message: string): void {
    this.emit({ type: "message", data: message });
  }

  deliverJson(value: unknown): void {
    this.deliver(JSON.stringify(value));
  }

  async simulateConnect(): Promise<void> {
    if (this.unreachable) return;
    this.connected = true;
    if (this.onConnect) {
      await this.onConnect();
    }
    this.emit({ type: "connected" });
  }

  simulateDisconnect(
    reason: DisconnectReason = { kind: "network", message: "simulated" },
  ): void {
    this.connected = false;
    this.emit({ type: "disconnected", reason });
  }

  private emit(event: TransportEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
