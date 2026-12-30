import { randomInt } from "node:crypto";
import type { AllyRelay } from "../allies.ts";
import type { Hub } from "../hub.ts";
import { hostAccept, parseHandshake, parseSshWirePubkey, b64, b64url, fingerprint, newIdentity, sign, unb64, type Identity, type Secure } from "../proto/e2e.ts";
import { serveRpc } from "../rpc.ts";
import { newId, readJson, writeJson } from "../util.ts";

// Frame layer of the bento relay (bento/docs/relay-protocol.md), daemon side.
export const FRAME_VERSION = 0x01;
export const T_OPEN = 0x01;
export const T_DATA = 0x02;
export const T_CLOSE = 0x03;
export const T_CONTROL = 0x10;

export function buildFrame(type: number, streamId: number, payload: Uint8Array = new Uint8Array(0)): Uint8Array {
  const buf = new Uint8Array(6 + payload.length);
  buf[0] = FRAME_VERSION;
  buf[1] = type;
  new DataView(buf.buffer).setUint32(2, streamId);
  buf.set(payload, 6);
  return buf;
}

export function parseFrame(buf: Uint8Array): { version: number; type: number; streamId: number; payload: Uint8Array } | null {
  if (buf.length < 6) return null;
  return {
    version: buf[0]!,
    type: buf[1]!,
    streamId: new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(2),
    payload: buf.slice(6),
  };
}

export interface HostIdentityFile {
  seed: string; // b64
  daemonId: string;
}

export interface Device {
  deviceId: string;
  pub: string; // b64 raw Ed25519
  label: string;
  pairedAt: number;
  lastSeen?: number;
}

export function loadHostIdentity(path: string): { id: Identity; daemonId: string } {
  let f = readJson<HostIdentityFile | null>(path, null);
  if (!f) {
    const id = newIdentity();
    f = { seed: b64(id.seed), daemonId: "pa-" + newId() + newId() };
    writeJson(path, f);
  }
  return { id: newIdentity(unb64(f.seed)), daemonId: f.daemonId };
}

interface Stream {
  id: number;
  secure: Secure | null;
  deviceId?: string;
  clientId?: string;
  // an Ally's host: its units go to the ally handler, never to the RPC
  ally?: { message(text: string): void; closed(): void };
  // A stream that isn't the relay's (a direct WebSocket, localTunnel.ts):
  // its units go straight to it. Without it, frames on the relay socket.
  sink?: DirectSink;
}

/** Where a direct stream's units go (localTunnel.ts). */
export interface DirectSink {
  tag: string; // in the hub client id, unique among direct streams ("l3")
  send(unit: Uint8Array): void;
  close(): void;
}

export type RelayState = "disconnected" | "connecting" | "connected";

/** One APNs push the relay sends on our behalf (bento relay `push` control). */
export interface RelayPushRequest {
  token: string;
  env: string; // "sandbox" | "production"
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface RelayPushResult {
  ok: boolean;
  status: number; // APNs HTTP status; 0 when APNs wasn't reached
  reason?: string;
}

// A relay that never answers `push` predates the feature. Remember that for a
// while (unsupportedMs), so each delivery doesn't sit through the timeout again.
export const relayPushTiming = { timeoutMs: 5_000, unsupportedMs: 10 * 60_000 };

// RelayChannel keeps the daemon socket to the relay alive, handles pairing,
// and terminates E2E per stream. Each stream of a paired device becomes one
// app client of the hub; a stream of an Ally's host goes to hub.allies and
// can only speak the ally.* messages.
export class RelayChannel implements AllyRelay {
  private ws: WebSocket | null = null;
  private streams = new Map<number, Stream>();
  private direct = new Set<Stream>();
  private backoff = 1000;
  /** How long a WebSocket may stay connecting before it is dropped and retried. */
  dialTimeoutMs = 20_000;
  private stopped = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastPong = 0;
  private pairWaiter: ((code: { code: string; ttl: number }) => void) | null = null;
  private lastWindowCode: string | null = null;
  private revokeWaiters = new Map<string, () => void>();
  private pushWaiters = new Map<string, (r: RelayPushResult) => void>();
  /** The relay has answered a push at least once (so a timeout is transient). */
  private pushAnswered = false;
  private pushUnsupportedUntil = 0;
  private pairOpenUntil = 0;
  private localPairCode: string | null = null;
  private localPairOpenUntil = 0;
  private localPairFails = 0;
  private localPairBlockedUntil = 0;
  state: RelayState = "disconnected";
  lastError = "";

  constructor(
    private hub: Hub,
    readonly relayUrl: string,
    readonly identity: Identity,
    readonly daemonId: string,
    private devicesPath: string,
    private log: (s: string) => void = (s) => console.log(`[relay] ${s}`),
  ) {}

  devices(): Device[] {
    return readJson<Device[]>(this.devicesPath, []);
  }

  hostName(): string {
    return this.hub.config.hostName;
  }

  // ---- direct pairing (skip relay) ----

  openLocalPairing(ttlSec = 180, directBaseUrl: string): { code: string; ttl: number; link: string } {
    const ttl = Math.max(15, Math.min(Math.floor(ttlSec) || 180, 900));
    const code = String(randomInt(100_000, 1_000_000));
    this.localPairCode = code;
    this.localPairOpenUntil = Date.now() + ttl * 1000;
    this.localPairFails = 0;
    this.localPairBlockedUntil = 0;
    const base = directBaseUrl.replace(/\/$/, "");
    const link = `paloally://pair?relay=${encodeURIComponent(base)}&daemon=${encodeURIComponent(this.daemonId)}&code=${code}&hostkey=${b64url(this.identity.pub)}&direct=1`;
    return { code, ttl, link };
  }

  acceptDirectPair(body: { code?: unknown; device_pubkey?: unknown; device_label?: unknown }): {
    status: number;
    body: Record<string, unknown>;
  } {
    const now = Date.now();
    if (now < this.localPairBlockedUntil) {
      return { status: 429, body: { status: "error", error: "too many attempts" } };
    }
    if (!this.localPairCode || now > this.localPairOpenUntil) {
      return { status: 400, body: { status: "error", error: "no pairing window" } };
    }
    const code = String(body?.code ?? "").replace(/\s+/g, "");
    if (!/^\d{6}$/.test(code) || code !== this.localPairCode) {
      this.localPairFails += 1;
      if (this.localPairFails >= 5) {
        this.localPairBlockedUntil = now + 60_000;
        this.localPairFails = 0;
      }
      return { status: 401, body: { status: "error", error: "bad code" } };
    }
    const pub = parseSshWirePubkey(String(body?.device_pubkey ?? ""));
    if (!pub) {
      return { status: 400, body: { status: "error", error: "bad device pubkey" } };
    }
    const device: Device = {
      deviceId: "dev-" + newId(),
      pub: b64(pub),
      label: String(body?.device_label ?? "").slice(0, 60) || "设备",
      pairedAt: now,
    };
    writeJson(this.devicesPath, [...this.devices(), device]);
    this.localPairCode = null;
    this.localPairOpenUntil = 0;
    this.localPairFails = 0;
    this.hub.audit.log("device.paired", { deviceId: device.deviceId, label: device.label, via: "direct" });
    return {
      status: 200,
      body: {
        status: "ok",
        device_id: device.deviceId,
        host_fingerprint: fingerprint(this.identity.pub),
        daemon_label: this.hub.config.hostName,
      },
    };
  }

  removeDevice(deviceId: string): boolean {
    const list = this.devices();
    const next = list.filter((d) => d.deviceId !== deviceId);
    writeJson(this.devicesPath, next);
    // Drop live streams of a revoked device, and have the relay forget it.
    for (const s of [...this.streams.values(), ...this.direct]) if (s.deviceId === deviceId) this.endStream(s);
    if (next.length !== list.length) void this.revokeDevice(deviceId);
    return next.length !== list.length;
  }

  async start(): Promise<void> {
    this.stopped = false;
    await this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.ws?.close();
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    this.state = "connecting";
    const base = this.relayUrl.replace(/\/$/, "");
    try {
      await fetch(`${base}/v1/daemon/register`, {
        method: "POST",
        headers: { "x-bento-daemon-id": this.daemonId },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      this.fail(`register failed: ${e}`);
      return;
    }
    const ts = Math.floor(Date.now() / 1000);
    const sig = sign(this.identity, `bento-daemon-register:${this.daemonId}:${ts}`);
    const wsUrl =
      base.replace(/^http/, "ws") +
      `/v1/daemon/socket?daemon_id=${encodeURIComponent(this.daemonId)}&ts=${ts}&pubkey=${b64url(this.identity.pub)}&sig=${b64url(sig)}&proto=1`;
    const ws = new WebSocket(wsUrl);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    // After bento's daemon (relay/client.go, liveness.go): a dial that never
    // opens is retried, backoff resets only once a session has proven stable,
    // any inbound frame counts as liveness, and a socket replaced by another
    // host with the same identity backs off instead of fighting it.
    // Bun never fires close or error on a socket closed while still
    // connecting, so the timeout drops it and retries itself.
    const dialTimer = setTimeout(() => {
      if (this.ws === ws && ws.readyState === WebSocket.CONNECTING) {
        this.ws = null;
        ws.close();
        this.fail("dial timeout");
      }
    }, this.dialTimeoutMs);
    let stableTimer: ReturnType<typeof setTimeout> | null = null;
    ws.onopen = () => {
      clearTimeout(dialTimer);
      this.state = "connected";
      this.lastError = "";
      this.lastPong = Date.now();
      this.log(`connected as ${this.daemonId}`);
      stableTimer = setTimeout(() => (this.backoff = 1000), 60_000);
      this.pingTimer = setInterval(() => this.ping(), 30_000);
      this.hub.allies.onRelayConnected();
    };
    ws.onmessage = (ev) => {
      this.lastPong = Date.now();
      this.onMessage(new Uint8Array(ev.data as ArrayBuffer));
    };
    ws.onclose = (ev) => {
      clearTimeout(dialTimer);
      if (stableTimer) clearTimeout(stableTimer);
      if (this.ws !== ws) return; // a stale socket
      if (this.pingTimer) clearInterval(this.pingTimer);
      for (const id of [...this.streams.keys()]) this.dropStream(id);
      if (ev.code === 4002) this.lastError = "relay 不支持当前协议版本，请更新 paloally";
      if (ev.code === 4000) {
        this.lastError = "另一个 paloally 用同一个身份连上了 relay（同一份 ~/.paloally 跑了两份？）";
        this.backoff = 60_000;
      }
      this.fail(`closed ${ev.code} ${ev.reason}`);
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  private fail(why: string): void {
    this.state = "disconnected";
    if (!this.lastError) this.lastError = why;
    if (this.stopped) return;
    // ±25% jitter so hosts don't reconnect in lockstep after a relay blip.
    const delay = Math.round(this.backoff * (0.75 + Math.random() * 0.5));
    this.backoff = Math.min(this.backoff * 2, 60_000);
    this.log(`${why}; retry in ${delay}ms`);
    setTimeout(() => void this.connect(), delay);
  }

  private ping(): void {
    if (Date.now() - this.lastPong > 75_000) {
      this.log("pong timeout; reconnecting");
      this.ws?.close();
      return;
    }
    this.sendControl({ type: "ping", nonce: newId() });
  }

  private send(frame: Uint8Array): void {
    try {
      this.ws?.send(frame);
    } catch {
      /* closed */
    }
  }

  private sendControl(obj: unknown): void {
    this.send(buildFrame(T_CONTROL, 0, new TextEncoder().encode(JSON.stringify(obj))));
  }

  private onMessage(buf: Uint8Array): void {
    const f = parseFrame(buf);
    if (!f || f.version !== FRAME_VERSION) return;
    if (f.type === T_CONTROL && f.streamId === 0) return this.onControl(JSON.parse(new TextDecoder().decode(f.payload)));
    if (f.type === T_OPEN) {
      this.streams.set(f.streamId, { id: f.streamId, secure: null });
      return;
    }
    if (f.type === T_CLOSE) return this.dropStream(f.streamId);
    if (f.type === T_DATA) {
      let s = this.streams.get(f.streamId);
      if (!s) {
        s = { id: f.streamId, secure: null };
        this.streams.set(f.streamId, s);
      }
      this.onStreamData(s, f.payload);
    }
  }

  // ---- pairing ----

  // openPairing asks the relay for a 6-digit code and returns the link the
  // app scans.
  async openPairing(ttlSec = 120): Promise<{ code: string; ttl: number; link: string }> {
    const { code, ttl } = await this.openWindow(ttlSec);
    this.pairOpenUntil = Date.now() + ttl * 1000;
    const link = `paloally://pair?relay=${encodeURIComponent(this.relayUrl)}&daemon=${encodeURIComponent(this.daemonId)}&code=${code}&hostkey=${b64url(this.identity.pub)}`;
    return { code, ttl, link };
  }

  // openAllyWindow opens (or renews, with the same code) the relay's pairing
  // slot for an Ally. The relay has one slot: a phone window open before is
  // gone, so phones are refused until the next openPairing.
  async openAllyWindow(code: string, ttlSec: number): Promise<{ code: string; ttl: number }> {
    const r = await this.openWindow(ttlSec, code);
    this.pairOpenUntil = 0;
    return r;
  }

  windowCode(): string | null {
    return this.lastWindowCode;
  }

  private openWindow(ttlSec: number, code?: string): Promise<{ code: string; ttl: number }> {
    if (this.state !== "connected") return Promise.reject(new Error("还没连上中转服务器"));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("中转服务器没回配对码")), 10_000);
      this.pairWaiter = (r) => {
        clearTimeout(t);
        this.lastWindowCode = r.code;
        resolve(r);
      };
      this.sendControl({ type: "pair.open", ttl_sec: ttlSec, ...(code ? { code } : {}) });
    });
  }

  // revokeDevice has the relay forget a device's pinned key for good (and
  // close its open tunnels). Resolves true once the relay confirmed; a relay
  // without the feature never does.
  revokeDevice(deviceId: string): Promise<boolean> {
    if (this.state !== "connected") return Promise.resolve(false);
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        this.revokeWaiters.delete(deviceId);
        resolve(false);
      }, 5_000);
      this.revokeWaiters.set(deviceId, () => {
        clearTimeout(t);
        resolve(true);
      });
      this.sendControl({ type: "device.revoke", device_id: deviceId });
    });
  }

  // ---- push ----

  // The relay holds the app's APNs key (it belongs to the developer, not to
  // any one user's host) and pushes for us. A relay without the feature
  // ignores the message: until it has ever answered, a timeout is read as
  // "unsupported" (remembered for a while) rather than a transient failure.
  pushViaRelay(req: RelayPushRequest): Promise<RelayPushResult> {
    if (this.state !== "connected") return Promise.reject(new Error("relay not connected"));
    if (Date.now() < this.pushUnsupportedUntil) return Promise.reject(new Error("relay push unsupported"));
    const nonce = newId();
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.pushWaiters.delete(nonce);
        if (this.pushAnswered) return reject(new Error("relay push timed out"));
        this.pushUnsupportedUntil = Date.now() + relayPushTiming.unsupportedMs;
        reject(new Error("relay push unsupported"));
      }, relayPushTiming.timeoutMs);
      this.pushWaiters.set(nonce, (r) => {
        clearTimeout(t);
        resolve(r);
      });
      this.sendControl({ type: "push", nonce, ...req });
    });
  }

  private onControl(msg: any): void {
    if (msg.type === "pong") {
      this.lastPong = Date.now();
    } else if (msg.type === "push_result") {
      this.pushAnswered = true;
      this.pushUnsupportedUntil = 0;
      const done = this.pushWaiters.get(String(msg.nonce ?? ""));
      if (!done) return;
      this.pushWaiters.delete(String(msg.nonce));
      done({ ok: !!msg.ok, status: Number(msg.status ?? 0), ...(msg.reason ? { reason: String(msg.reason) } : {}) });
    } else if (msg.type === "device.revoked") {
      const done = this.revokeWaiters.get(String(msg.device_id ?? ""));
      this.revokeWaiters.delete(String(msg.device_id ?? ""));
      done?.();
    } else if (msg.type === "pair.opened") {
      this.pairWaiter?.({ code: String(msg.code), ttl: Number(msg.ttl_sec ?? 60) });
      this.pairWaiter = null;
    } else if (msg.type === "pair.attach") {
      const reqId = msg.request_id;
      const kind = String(msg.device_kind ?? "");
      // Another host pairing as an Ally: hub.allies decides, and it never
      // goes into the device list (devices are the owner's own apps).
      if (kind === "ally") {
        const pub = parseSshWirePubkey(String(msg.device_pubkey ?? ""));
        const r = pub ? this.hub.allies.onPairAttach(pub) : { error: "bad device pubkey" };
        if ("error" in r) this.sendControl({ type: "pair.ack", request_id: reqId, status: "error", error: r.error });
        else this.sendControl({ type: "pair.ack", request_id: reqId, status: "ok", device_id: r.deviceId, host_fingerprint: fingerprint(this.identity.pub), daemon_label: r.label });
        return;
      }
      if (kind) {
        this.sendControl({ type: "pair.ack", request_id: reqId, status: "error", error: "unknown device kind" });
        return;
      }
      // Only accept attaches while a window we opened is live.
      if (Date.now() > this.pairOpenUntil) {
        this.sendControl({ type: "pair.ack", request_id: reqId, status: "error", error: "pairing not open" });
        return;
      }
      const pub = parseSshWirePubkey(String(msg.device_pubkey ?? ""));
      if (!pub) {
        this.sendControl({ type: "pair.ack", request_id: reqId, status: "error", error: "bad device pubkey" });
        return;
      }
      const device: Device = {
        deviceId: "dev-" + newId(),
        pub: b64(pub),
        label: String(msg.device_label ?? "").slice(0, 60) || "设备",
        pairedAt: Date.now(),
      };
      writeJson(this.devicesPath, [...this.devices(), device]);
      this.pairOpenUntil = 0; // one device per window
      this.hub.audit.log("device.paired", { deviceId: device.deviceId, label: device.label });
      this.sendControl({
        type: "pair.ack",
        request_id: reqId,
        status: "ok",
        device_id: device.deviceId,
        host_fingerprint: fingerprint(this.identity.pub),
        daemon_label: this.hub.config.hostName,
      });
    }
  }

  // ---- streams ----

  private onStreamData(s: Stream, unit: Uint8Array): void {
    if (!s.secure) {
      try {
        const hello = parseHandshake(unit);
        // An Ally's host is looked up first: if its id ever matched a phone's,
        // it lands in the narrower role. The role is the one whose key
        // verified the handshake.
        let isAlly = false;
        const r = hostAccept(hello, this.identity, (id) => {
          const allyKey = this.hub.allies.inboundKey(id);
          if (allyKey) {
            isAlly = true;
            return allyKey;
          }
          const d = this.devices().find((x) => x.deviceId === id);
          return d ? unb64(d.pub) : null;
        });
        s.secure = r.secure;
        s.deviceId = r.deviceId;
        if (isAlly) {
          const self = this;
          this.unitTo(s, r.reply);
          s.ally = this.hub.allies.attachInbound(r.deviceId, {
            send: (m) => this.sendSealed(s, m),
            close: () => this.endStream(s),
            get open() {
              return !!s.secure && self.isOpen(s);
            },
          });
          return;
        }
        s.clientId = `app_${s.sink?.tag ?? s.id}_${r.deviceId}`;
        this.unitTo(s, r.reply);
        this.hub.attach({ id: s.clientId, kind: "app", send: (m) => this.sendSealed(s, m) });
        this.touchDevice(r.deviceId);
      } catch (e) {
        const err = new TextEncoder().encode(JSON.stringify({ t: "error", error: String(e instanceof Error ? e.message : e) }));
        this.unitTo(s, new Uint8Array([0x01, ...err]));
        this.endStream(s);
      }
      return;
    }
    if (s.ally) {
      let text: string;
      try {
        text = s.secure.opener.open(unit);
      } catch {
        this.endStream(s);
        return;
      }
      s.ally.message(text);
      return;
    }
    let req: any;
    try {
      req = JSON.parse(s.secure.opener.open(unit));
    } catch {
      // Decryption failure means tampering or desync: drop the stream.
      this.endStream(s);
      return;
    }
    void serveRpc(this.hub, req, { clientId: s.clientId!, deviceId: s.deviceId, channel: "app", local: false }).then((res) => this.sendSealed(s, res));
  }

  private sendSealed(s: Stream, msg: unknown): void {
    if (!s.secure || !this.isOpen(s)) return;
    this.unitTo(s, s.secure.sealer.seal(JSON.stringify(msg)));
  }

  // A stream's units go to its own socket when it's direct, else in frames
  // on the relay socket.
  private unitTo(s: Stream, unit: Uint8Array): void {
    if (s.sink) s.sink.send(unit);
    else this.send(buildFrame(T_DATA, s.id, unit));
  }

  private endStream(s: Stream): void {
    if (s.sink) s.sink.close();
    else this.closeStream(s.id);
  }

  private isOpen(s: Stream): boolean {
    return s.sink ? this.direct.has(s) : this.streams.has(s.id);
  }

  /**
   * A stream that came straight from the app over the local network or
   * Tailscale (localTunnel.ts), handled as a relay stream is: the same E2E
   * handshake against the paired devices, then the RPC. `unit` takes each
   * unit it receives; `closed` when its socket is gone.
   */
  openDirectStream(sink: DirectSink): { unit(u: Uint8Array): void; closed(): void } {
    const s: Stream = { id: 0, secure: null, sink };
    this.direct.add(s);
    return {
      unit: (u) => {
        if (this.direct.has(s)) this.onStreamData(s, u);
      },
      closed: () => {
        if (!this.direct.delete(s)) return;
        if (s.clientId) this.hub.detach(s.clientId);
        s.ally?.closed();
      },
    };
  }

  private touchDevice(deviceId: string): void {
    const list = this.devices();
    const d = list.find((x) => x.deviceId === deviceId);
    if (d) {
      d.lastSeen = Date.now();
      writeJson(this.devicesPath, list);
    }
  }

  private closeStream(id: number): void {
    this.send(buildFrame(T_CLOSE, id));
    this.dropStream(id);
  }

  private dropStream(id: number): void {
    const s = this.streams.get(id);
    if (s?.clientId) this.hub.detach(s.clientId);
    this.streams.delete(id);
    s?.ally?.closed();
  }

  connectedStreams(): number {
    return [...this.streams.values(), ...this.direct].filter((s) => s.secure).length;
  }
}
