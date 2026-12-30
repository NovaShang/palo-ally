import {
  clientHello,
  parseHandshake,
  unb64,
  UNIT_HANDSHAKE,
  UNIT_SEALED,
  type Identity,
  type Secure,
} from "./e2e";
import {
  buildDirectTunnelUrl,
  buildRelayTunnelUrl,
  sortDirectCandidates,
} from "./pairing";
import {
  loadDirectEndpoints,
  saveDirectEndpoints,
  type PairedHost,
} from "./storage";
import {
  TransportError,
  type DisconnectReason,
  type HostTransport,
  type TransportEvent,
  type TransportEventListener,
  type TransportRoute,
} from "./transport";
import type { DirectEndpoints } from "./types";

// Mirrors ios/PaloAllyKit/Sources/PaloAllyKit/Relay/RelayTransport.swift:
// - Direct-first racing (local < lan < tailscale), relay fallback
// - Exact Ed25519 + X25519 + ChaCha20-Poly1305 E2E tunnel
// - Exponential backoff reconnect with ±20% jitter
// - Instant relay fallback when a direct link drops
// - Quiet-window background probing to upgrade relay → direct

export interface UnitLink {
  send(unit: Uint8Array): void;
  close(): void;
  onMessage: ((unit: Uint8Array) => void) | null;
  onClose: ((ev: { code?: number; reason?: string }) => void) | null;
  onError: ((err: Error) => void) | null;
}

export type UnitLinkFactory = (url: string, timeoutMs: number) => Promise<UnitLink>;

export const browserWebSocketLinkFactory: UnitLinkFactory = (url, timeoutMs) =>
  new Promise<UnitLink>((resolve, reject) => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      // Catches synchronous SecurityError on mixed-content ws:// from https:// pages
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    ws.binaryType = "arraybuffer";

    let settled = false;
    const link: UnitLink = {
      send: (unit) => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(unit);
        }
      },
      close: () => {
        try {
          ws.close();
        } catch {
          // ignore close errors
        }
      },
      onMessage: null,
      onClose: null,
      onError: null,
    };

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        link.close();
        reject(new Error("connect timeout"));
      }
    }, timeoutMs);

    ws.onopen = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(link);
    };

    ws.onerror = () => {
      const err = new Error("websocket error");
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      } else {
        link.onError?.(err);
      }
    };

    ws.onclose = (ev) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(ev.reason || `closed ${ev.code}`));
      } else {
        link.onClose?.({ code: ev.code, reason: ev.reason });
      }
    };

    ws.onmessage = (ev) => {
      const data = ev.data;
      if (data instanceof ArrayBuffer) {
        link.onMessage?.(new Uint8Array(data));
      } else if (data instanceof Blob) {
        void data.arrayBuffer().then((buf) => {
          link.onMessage?.(new Uint8Array(buf));
        });
      }
    };
  });

interface OpenedLink {
  link: UnitLink;
  secure: Secure;
  route: TransportRoute;
  queuedUnits: Uint8Array[];
}

export interface RelayTransportOptions {
  linkFactory?: UnitLinkFactory;
  directTimeoutMs?: number;
  handshakeTimeoutMs?: number;
  probeTimeoutMs?: number;
  probeIntervalMs?: number;
  quietBeforeSwitchMs?: number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  backoffJitter?: number;
  directRetryCooldownMs?: number;
  persistEndpoints?: boolean;
}

function sameEndpoints(a: DirectEndpoints | null, b: DirectEndpoints | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.port !== b.port || a.addrs.length !== b.addrs.length) return false;
  return a.addrs.every((addr, i) => addr === b.addrs[i]);
}

function waitForFirstUnit(
  link: UnitLink,
  timeoutMs: number,
  extraQueue: Uint8Array[],
): Promise<Uint8Array> {
  return new Promise<Uint8Array>((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      reject(new Error("handshake timeout"));
    }, timeoutMs);

    link.onMessage = (unit) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        // Capture any subsequent units that arrive before pump attaches
        link.onMessage = (next) => extraQueue.push(next);
        resolve(unit);
      } else {
        extraQueue.push(unit);
      }
    };
    link.onClose = (ev) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        reject(new Error(ev.reason || `closed ${ev.code ?? 0}`));
      }
    };
    link.onError = (err) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        reject(err);
      }
    };
  });
}

export class RelayTransport implements HostTransport {
  readonly host: PairedHost;
  private readonly identity: Identity;
  private readonly hostPub: Uint8Array;
  private readonly linkFactory: UnitLinkFactory;
  private readonly directTimeoutMs: number;
  private readonly handshakeTimeoutMs: number;
  private readonly probeTimeoutMs: number;
  private readonly probeIntervalMs: number;
  private readonly quietBeforeSwitchMs: number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private readonly backoffJitter: number;
  private readonly directRetryCooldownMs: number;
  private readonly persistEndpoints: boolean;

  private listeners = new Set<TransportEventListener>();
  private stopped = true;
  private running = false;
  private attempt = 0;
  private skipNextBackoff = false;
  private skipDirectOnce = false;
  private direct: DirectEndpoints | null = null;
  private directFailedAt: number | null = null;
  private pendingDirect: OpenedLink | null = null;
  private activeLink: UnitLink | null = null;
  private activeSecure: Secure | null = null;
  private route: TransportRoute | null = null;
  private lastTrafficAt = 0;
  private linkGen = 0;

  private sleepTimer: ReturnType<typeof setTimeout> | null = null;
  private sleepResolve: (() => void) | null = null;
  private probeTimer: ReturnType<typeof setTimeout> | null = null;
  private onOnlineBound: (() => void) | null = null;
  private onOfflineBound: (() => void) | null = null;

  constructor(
    host: PairedHost,
    identity: Identity,
    opts: RelayTransportOptions = {},
  ) {
    this.host = host;
    this.identity = identity;
    this.hostPub = unb64(host.hostKey);
    this.linkFactory = opts.linkFactory ?? browserWebSocketLinkFactory;
    this.directTimeoutMs = opts.directTimeoutMs ?? 800;
    this.handshakeTimeoutMs = opts.handshakeTimeoutMs ?? 15_000;
    this.probeTimeoutMs = opts.probeTimeoutMs ?? 3_000;
    this.probeIntervalMs = opts.probeIntervalMs ?? 60_000;
    this.quietBeforeSwitchMs = opts.quietBeforeSwitchMs ?? 1_500;
    this.backoffBaseMs = opts.backoffBaseMs ?? 500;
    this.backoffMaxMs = opts.backoffMaxMs ?? 30_000;
    this.backoffJitter = opts.backoffJitter ?? 0.2;
    this.directRetryCooldownMs = opts.directRetryCooldownMs ?? 30_000;
    this.persistEndpoints = opts.persistEndpoints ?? true;
    if (this.persistEndpoints) {
      this.direct = loadDirectEndpoints(host.daemonId);
    }
    if (host.skipRelay && !this.direct) {
      this.direct = deriveDirectFromRelayUrl(host.relay);
    }
  }

  get isConnected(): boolean {
    return this.activeSecure !== null;
  }

  currentRoute(): TransportRoute | null {
    return this.activeSecure ? this.route : null;
  }

  subscribe(listener: TransportEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  directEndpointsAdvertised(endpoints: DirectEndpoints | null): void {
    if (!endpoints || sameEndpoints(endpoints, this.direct)) return;
    this.direct = endpoints;
    this.directFailedAt = null;
    if (this.persistEndpoints) {
      saveDirectEndpoints(this.host.daemonId, endpoints);
    }
    this.scheduleProbe(300);
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.stopped = false;
    this.running = true;
    this.attempt = 0;

    if (typeof window !== "undefined") {
      this.onOnlineBound = () => {
        this.directFailedAt = null;
        void this.reconnectNow();
      };
      this.onOfflineBound = () => {
        // Keep current pump until it fails naturally; wake prober on return
      };
      window.addEventListener("online", this.onOnlineBound);
      window.addEventListener("offline", this.onOfflineBound);
    }

    this.scheduleProbe(this.probeIntervalMs);
    void this.runLoop();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.running = false;
    this.linkGen += 1;
    this.clearSleep();
    this.clearProbe();
    if (typeof window !== "undefined") {
      if (this.onOnlineBound) window.removeEventListener("online", this.onOnlineBound);
      if (this.onOfflineBound) window.removeEventListener("offline", this.onOfflineBound);
    }
    this.onOnlineBound = null;
    this.onOfflineBound = null;
    this.pendingDirect?.link.close();
    this.pendingDirect = null;
    const prevLink = this.activeLink;
    const wasConnected = this.activeSecure !== null;
    this.activeLink = null;
    this.activeSecure = null;
    this.route = null;
    prevLink?.close();
    if (wasConnected) {
      this.emit({ type: "disconnected", reason: { kind: "closed" } });
    }
  }

  async send(message: string): Promise<void> {
    if (!this.activeSecure || !this.activeLink) {
      throw new TransportError("notConnected");
    }
    const sealed = this.activeSecure.sealer.seal(message);
    this.lastTrafficAt = Date.now();
    this.activeLink.send(sealed);
  }

  async reconnectNow(): Promise<void> {
    if (this.stopped) {
      await this.start();
      return;
    }
    this.attempt = 0;
    this.skipNextBackoff = true;
    if (!this.running) {
      this.running = true;
      void this.runLoop();
      return;
    }
    this.clearSleep();
  }

  async forceReconnect(): Promise<void> {
    if (this.stopped) return;
    this.attempt = 0;
    this.skipNextBackoff = true;
    this.activeLink?.close();
    if (!this.running) {
      this.running = true;
      void this.runLoop();
      return;
    }
    this.clearSleep();
  }

  private emit(ev: TransportEvent): void {
    for (const listener of this.listeners) {
      listener(ev);
    }
  }

  private backoffDelayMs(): number {
    const raw = Math.min(
      this.backoffMaxMs,
      this.backoffBaseMs * Math.pow(2, Math.min(this.attempt, 20)),
    );
    if (this.backoffJitter <= 0) return Math.round(raw);
    const factor = 1 - this.backoffJitter + Math.random() * 2 * this.backoffJitter;
    return Math.round(raw * factor);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.sleepResolve = resolve;
      this.sleepTimer = setTimeout(() => {
        this.sleepTimer = null;
        this.sleepResolve = null;
        resolve();
      }, ms);
    });
  }

  private clearSleep(): void {
    if (this.sleepTimer) {
      clearTimeout(this.sleepTimer);
      this.sleepTimer = null;
    }
    if (this.sleepResolve) {
      const r = this.sleepResolve;
      this.sleepResolve = null;
      r();
    }
  }

  private scheduleProbe(delayMs: number): void {
    this.clearProbe();
    if (this.stopped) return;
    this.probeTimer = setTimeout(() => {
      this.probeTimer = null;
      void this.probeOnce();
    }, delayMs);
  }

  private clearProbe(): void {
    if (this.probeTimer) {
      clearTimeout(this.probeTimer);
      this.probeTimer = null;
    }
  }

  private shouldTryDirect(): boolean {
    if (this.host.skipRelay) return this.effectiveDirect() !== null;
    if (this.skipDirectOnce) return false;
    const candidates = sortDirectCandidates(this.effectiveDirect());
    if (candidates.length === 0) return false;
    if (
      this.directFailedAt !== null &&
      Date.now() - this.directFailedAt < this.directRetryCooldownMs
    ) {
      return false;
    }
    return true;
  }

  private effectiveDirect(): DirectEndpoints | null {
    if (this.direct && sortDirectCandidates(this.direct).length > 0) {
      return this.direct;
    }
    if (this.host.skipRelay) {
      return deriveDirectFromRelayUrl(this.host.relay);
    }
    return null;
  }

  private async openSingleLink(
    url: string,
    route: TransportRoute,
    timeoutMs: number,
  ): Promise<OpenedLink> {
    const link = await this.linkFactory(url, timeoutMs);
    const queuedUnits: Uint8Array[] = [];
    try {
      const hs = clientHello(this.identity, this.host.deviceId);
      const unitPromise = waitForFirstUnit(link, timeoutMs, queuedUnits);
      link.send(hs.unit);
      const welcomeUnit = await unitPromise;
      const welcome = parseHandshake(welcomeUnit);
      const secure = hs.finish(welcome, this.hostPub);
      return { link, secure, route, queuedUnits };
    } catch (err) {
      link.close();
      throw err;
    }
  }

  private async dialDirect(timeoutMs: number): Promise<OpenedLink | null> {
    const endpoints = this.effectiveDirect();
    const candidates = sortDirectCandidates(endpoints);
    if (!endpoints || candidates.length === 0) return null;
    const port = endpoints.port;

    return new Promise<OpenedLink | null>((resolve) => {
      const remaining = candidates.map((c) => c.rank);
      let best: OpenedLink | null = null;
      let settled = false;

      const maybeFinish = () => {
        if (settled) return;
        const done = best
          ? !remaining.some((r) => r < routeRankValue(best!.route))
          : remaining.length === 0;
        if (done) {
          settled = true;
          resolve(best);
        }
      };

      for (const c of candidates) {
        const url = buildDirectTunnelUrl(
          c.addr,
          port,
          this.identity,
          this.host.daemonId,
          this.host.deviceId,
        );
        this.openSingleLink(url, c.route, timeoutMs)
          .then((opened) => {
            const idx = remaining.indexOf(c.rank);
            if (idx >= 0) remaining.splice(idx, 1);
            if (settled) {
              opened.link.close();
              return;
            }
            if (best && routeRankValue(best.route) <= c.rank) {
              opened.link.close();
            } else {
              best?.link.close();
              best = opened;
            }
            maybeFinish();
          })
          .catch(() => {
            const idx = remaining.indexOf(c.rank);
            if (idx >= 0) remaining.splice(idx, 1);
            maybeFinish();
          });
      }
    });
  }

  private async runLoop(): Promise<void> {
    while (!this.stopped) {
      this.skipNextBackoff = false;
      const reason = await this.connectAndPump();
      const wasDirect = this.route !== null && this.route !== "relay";
      const replacingWithDirect = this.pendingDirect !== null;
      this.activeSecure = null;
      this.activeLink?.close();
      this.activeLink = null;
      this.route = null;

      if (this.stopped) break;

      if (reason.kind === "rejected") {
        // Do not tight-loop on revoked/unpaired device errors; wait for user action
        this.running = false;
        this.emit({ type: "disconnected", reason });
        return;
      }

      if (wasDirect && !replacingWithDirect && !this.host.skipRelay) {
        this.skipDirectOnce = true;
        this.skipNextBackoff = true;
      }

      this.emit({ type: "disconnected", reason });

      if (this.skipNextBackoff) {
        this.skipNextBackoff = false;
        continue;
      }

      const delay = this.backoffDelayMs();
      this.attempt += 1;
      await this.sleep(delay);
    }
    this.running = false;
  }

  private async connectAndPump(): Promise<DisconnectReason> {
    if (this.hostPub.length !== 32) {
      return { kind: "rejected", message: "主机公钥无效" };
    }

    let opened: OpenedLink | null = null;
    if (this.pendingDirect) {
      opened = this.pendingDirect;
      this.pendingDirect = null;
    } else if (this.shouldTryDirect()) {
      opened = await this.dialDirect(this.directTimeoutMs);
      if (!opened) {
        this.directFailedAt = Date.now();
      }
    }
    this.skipDirectOnce = false;

    if (this.stopped) {
      opened?.link.close();
      return { kind: "closed" };
    }

    if (!opened) {
      if (this.host.skipRelay) {
        return { kind: "network", message: "直连主机不可达，正在重试…" };
      }
      try {
        const relayUrl = buildRelayTunnelUrl(
          this.host.relay,
          this.identity,
          this.host.daemonId,
          this.host.deviceId,
        );
        opened = await this.openSingleLink(
          relayUrl,
          "relay",
          this.handshakeTimeoutMs,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes("unknown device") ||
          msg.includes("bad device") ||
          msg.includes("bad host signature")
        ) {
          return { kind: "rejected", message: msg };
        }
        return { kind: "network", message: msg };
      }
    }

    if (this.stopped) {
      opened.link.close();
      return { kind: "closed" };
    }

    const gen = ++this.linkGen;
    const link = opened.link;
    this.activeLink = link;
    this.activeSecure = opened.secure;
    this.route = opened.route;
    this.lastTrafficAt = Date.now();
    this.attempt = 0;
    this.emit({ type: "connected" });

    return new Promise<DisconnectReason>((resolve) => {
      let finished = false;
      const done = (reason: DisconnectReason) => {
        if (finished) return;
        finished = true;
        resolve(reason);
      };

      const handleUnit = (unit: Uint8Array) => {
        if (this.linkGen !== gen || finished) return;
        this.lastTrafficAt = Date.now();
        if (unit.length === 0) return;
        const type = unit[0];
        if (type === UNIT_SEALED) {
          try {
            const pt = this.activeSecure!.opener.open(unit);
            this.emit({ type: "message", data: pt });
          } catch (err) {
            done({
              kind: "network",
              message: err instanceof Error ? err.message : "decrypt failed",
            });
            link.close();
          }
        } else if (type === UNIT_HANDSHAKE) {
          try {
            const msg = parseHandshake(unit);
            if (msg.t === "error") {
              done({
                kind: "rejected",
                message: String(msg.error ?? "handshake rejected"),
              });
              link.close();
            }
          } catch {
            // ignore malformed handshake frame
          }
        }
      };

      link.onMessage = handleUnit;
      link.onClose = (ev) => {
        done(
          this.stopped
            ? { kind: "closed" }
            : { kind: "network", message: ev.reason || `closed ${ev.code ?? 0}` },
        );
      };
      link.onError = (err) => {
        done(this.stopped ? { kind: "closed" } : { kind: "network", message: err.message });
      };

      // Drain any sealed units that arrived immediately after welcome
      for (const queued of opened.queuedUnits) {
        handleUnit(queued);
      }
    });
  }

  private async probeOnce(): Promise<void> {
    if (this.stopped) return;
    if (this.route === "relay" && this.activeSecure && sortDirectCandidates(this.direct).length > 0) {
      const waitStart = Date.now();
      while (Date.now() - this.lastTrafficAt < this.quietBeforeSwitchMs) {
        if (this.stopped || this.route !== "relay" || Date.now() - waitStart > 20_000) {
          this.scheduleProbe(this.probeIntervalMs);
          return;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      const opened = await this.dialDirect(this.probeTimeoutMs);
      if (opened) {
        if (!this.stopped && this.route === "relay" && !this.pendingDirect) {
          this.pendingDirect = opened;
          this.attempt = 0;
          this.skipNextBackoff = true;
          this.activeLink?.close();
        } else {
          opened.link.close();
        }
      } else {
        this.directFailedAt = Date.now();
      }
    }
    this.scheduleProbe(this.probeIntervalMs);
  }
}

function deriveDirectFromRelayUrl(relay: string): DirectEndpoints | null {
  try {
    const u = new URL(relay);
    const port = Number(u.port || (u.protocol === "https:" || u.protocol === "wss:" ? 443 : 47820));
    if (!u.hostname || !Number.isFinite(port) || port < 1 || port > 65535) return null;
    return { port, addrs: [u.hostname] };
  } catch {
    return null;
  }
}

function routeRankValue(route: TransportRoute): number {
  switch (route) {
    case "local":
      return 0;
    case "lan":
      return 1;
    case "tailscale":
      return 2;
    case "relay":
      return 3;
  }
}
