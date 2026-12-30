import {
  b64,
  b64url,
  fingerprint,
  sign,
  sshWirePubkey,
  unb64url,
  type Identity,
} from "./e2e";
import type { PairedHost } from "./storage";
import type { TransportRoute } from "./transport";
import type { DirectEndpoints } from "./types";

// Mirrors ios/PaloAllyKit/Sources/PaloAllyKit/Relay/Pairing.swift,
// DeviceIdentity.swift, and DirectRoute.swift byte-for-byte.

export const DEFAULT_RELAY_URL = "https://relay.bentoai.dev";

export interface PairingLink {
  relay: string;
  daemonId: string;
  code: string;
  hostKey: Uint8Array; // raw 32-byte Ed25519 public key
  direct?: boolean;
}

export interface DirectHostInfo {
  baseUrl: string;
  addr: string;
  port: number;
  addrs: string[];
  daemonId: string;
  hostName: string;
  hostKey: Uint8Array;
  hostFingerprint: string;
}

export interface DirectCandidate {
  addr: string;
  route: TransportRoute;
  rank: number;
}

export class PairingError extends Error {
  readonly code:
    | "notAPairingLink"
    | "missingDaemon"
    | "badHostKey"
    | "badRelay"
    | "badCode"
    | "wrongHost"
    | "network"
    | "rejected"
    | "malformedResponse";
  readonly status?: number;

  constructor(code: PairingError["code"], message: string, status?: number) {
    super(message);
    this.name = "PairingError";
    this.code = code;
    this.status = status;
  }
}

export function isValidPairingCode(code: string): boolean {
  return /^\d{6}$/.test(code);
}

/**
 * Extracts and parses a `paloally://pair?...` link from raw text (supports
 * links pasted inside a larger chat message).
 */
export function parsePairingLink(
  text: string,
  opts: { requireCode?: boolean } = {},
): PairingLink {
  const trimmed = text.trim();
  const match = /paloally:\/\/[^\s"<>]+/i.exec(trimmed);
  const candidate = match ? match[0] : trimmed;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new PairingError("notAPairingLink", "这不是配对链接");
  }

  const scheme = url.protocol.replace(/:$/, "").toLowerCase();
  const host = url.hostname.toLowerCase();
  const path = url.pathname.toLowerCase();
  if (scheme !== "paloally" || (host !== "pair" && !path.endsWith("pair"))) {
    throw new PairingError("notAPairingLink", "这不是配对链接");
  }

  const params = new Map<string, string>();
  url.searchParams.forEach((value, key) => {
    params.set(key.toLowerCase(), value);
  });

  const relayRaw = (params.get("relay") ?? "").trim() || DEFAULT_RELAY_URL;
  let relayUrl: URL;
  try {
    relayUrl = new URL(relayRaw);
  } catch {
    throw new PairingError("badRelay", "配对链接不完整，请重新复制一次");
  }
  const relayScheme = relayUrl.protocol.replace(/:$/, "").toLowerCase();
  if (!["https", "http", "wss", "ws"].includes(relayScheme) || !relayUrl.hostname) {
    throw new PairingError("badRelay", "配对链接不完整，请重新复制一次");
  }

  const daemonId = (params.get("daemon") ?? "").trim();
  if (!daemonId) {
    throw new PairingError("missingDaemon", "配对链接不完整，请重新复制一次");
  }

  const hk = (params.get("hostkey") ?? "").trim();
  let hostKey: Uint8Array;
  try {
    hostKey = unb64url(hk);
  } catch {
    throw new PairingError("badHostKey", "配对链接不完整，请重新复制一次");
  }
  if (hostKey.length !== 32) {
    throw new PairingError("badHostKey", "配对链接不完整，请重新复制一次");
  }

  const code = (params.get("code") ?? "").replace(/\s+/g, "");
  if (code.length > 0 || opts.requireCode) {
    if (!isValidPairingCode(code)) {
      throw new PairingError("badCode", "配对码应该是 6 位数字");
    }
  }

  // Strip trailing slash for consistent URL joining
  const cleanRelay = relayUrl.toString().replace(/\/$/, "");
  const directFlag = (params.get("direct") ?? "").toLowerCase();
  const direct = directFlag === "1" || directFlag === "true";
  return { relay: cleanRelay, daemonId, code, hostKey, ...(direct ? { direct: true } : {}) };
}

export function normalizeDirectBaseUrl(address: string): string {
  const trimmed = address.trim().replace(/\/$/, "");
  if (!trimmed) {
    throw new PairingError("badRelay", "请输入主机地址，例如 127.0.0.1:47820");
  }
  const withScheme = /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    throw new PairingError("badRelay", "主机地址格式不正确");
  }
  if (!["http:", "https:", "ws:", "wss:"].includes(u.protocol) || !u.hostname) {
    throw new PairingError("badRelay", "主机地址格式不正确");
  }
  if (u.protocol === "ws:") u.protocol = "http:";
  if (u.protocol === "wss:") u.protocol = "https:";
  const port = u.port || (u.protocol === "https:" ? "443" : "47820");
  return `${u.protocol}//${u.hostname}:${port}`;
}

export async function probeDirectHost(
  address: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DirectHostInfo> {
  const baseUrl = normalizeDirectBaseUrl(address);
  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl}/v1/direct/info`, { method: "GET" });
  } catch (err) {
    throw new PairingError(
      "network",
      err instanceof Error ? `连不上直连主机：${err.message}` : "连不上直连主机",
    );
  }
  if (!res.ok) {
    throw new PairingError(
      "rejected",
      res.status === 404
        ? "这台主机版本不支持直连配对，请升级主机或改用本机服务直连"
        : `探测失败（HTTP ${res.status}）`,
      res.status,
    );
  }
  const data = (await res.json().catch(() => null)) as {
    ok?: boolean;
    daemonId?: string;
    hostName?: string;
    hostKey?: string;
    hostFingerprint?: string;
    port?: number;
    addrs?: string[];
  } | null;
  if (!data?.daemonId || !data?.hostKey) {
    throw new PairingError("malformedResponse", "主机返回的直连信息不完整");
  }
  let hostKey: Uint8Array;
  try {
    hostKey = unb64url(data.hostKey);
  } catch {
    throw new PairingError("badHostKey", "主机公钥格式无效");
  }
  if (hostKey.length !== 32) {
    throw new PairingError("badHostKey", "主机公钥长度无效");
  }
  const u = new URL(baseUrl);
  const port =
    typeof data.port === "number" && data.port > 0
      ? data.port
      : Number(u.port || 47820);
  const addrs = Array.isArray(data.addrs)
    ? data.addrs.filter((a): a is string => typeof a === "string" && a.length > 0)
    : [];
  return {
    baseUrl,
    addr: u.hostname,
    port,
    addrs,
    daemonId: data.daemonId,
    hostName: data.hostName || data.daemonId,
    hostKey,
    hostFingerprint: data.hostFingerprint || fingerprint(hostKey),
  };
}

export function buildPairingLink(
  relay: string,
  daemonId: string,
  code: string,
  hostKey: Uint8Array,
): string {
  const params = new URLSearchParams({
    relay,
    daemon: daemonId,
    code,
    hostkey: b64url(hostKey),
  });
  return `paloally://pair?${params.toString()}`;
}

export function attachChallenge(
  daemonId: string,
  deviceId: string,
  tsSec: number,
): string {
  return `bento-device-attach:${daemonId}:${deviceId}:${tsSec}`;
}

export function buildTunnelQuery(
  identity: Identity,
  daemonId: string,
  deviceId: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): URLSearchParams {
  const sig = sign(identity, attachChallenge(daemonId, deviceId, nowSec));
  return new URLSearchParams({
    daemon_id: daemonId,
    device_id: deviceId,
    ts: String(nowSec),
    pubkey: b64url(identity.pub),
    sig: b64url(sig),
  });
}

export function buildRelayTunnelUrl(
  relay: string,
  identity: Identity,
  daemonId: string,
  deviceId: string,
  nowSec?: number,
): string {
  const u = new URL(relay);
  if (u.protocol === "https:") u.protocol = "wss:";
  else if (u.protocol === "http:") u.protocol = "ws:";
  const basePath = u.pathname.endsWith("/") ? u.pathname.slice(0, -1) : u.pathname;
  u.pathname = `${basePath}/v1/tunnel`;
  u.search = buildTunnelQuery(identity, daemonId, deviceId, nowSec).toString();
  return u.toString();
}

export function buildDirectTunnelUrl(
  addr: string,
  port: number,
  identity: Identity,
  daemonId: string,
  deviceId: string,
  nowSec?: number,
): string {
  const query = buildTunnelQuery(identity, daemonId, deviceId, nowSec).toString();
  return `ws://${addr}:${port}/v1/tunnel?${query}`;
}

export function buildPairUrl(relay: string, daemonId: string): string {
  const u = new URL(relay);
  if (u.protocol === "wss:") u.protocol = "https:";
  else if (u.protocol === "ws:") u.protocol = "http:";
  const basePath = u.pathname.endsWith("/") ? u.pathname.slice(0, -1) : u.pathname;
  u.pathname = `${basePath}/v1/pair`;
  u.search = new URLSearchParams({ daemon_id: daemonId }).toString();
  return u.toString();
}

function isIPv4(addr: string): boolean {
  const parts = addr.split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    if (!/^\d{1,3}$/.test(p)) return false;
    const n = Number(p);
    return n >= 0 && n <= 255;
  });
}

export function classifyDirectRoute(addr: string): TransportRoute {
  if (addr.startsWith("127.")) return "local";
  const parts = addr.split(".").map(Number);
  if (parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) {
    return "tailscale";
  }
  return "lan";
}

function routeRank(route: TransportRoute): number {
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

export function sortDirectCandidates(
  endpoints: DirectEndpoints | null | undefined,
): DirectCandidate[] {
  if (!endpoints || endpoints.port < 1 || endpoints.port > 65535) return [];
  const seen = new Set<string>();
  const out: Array<DirectCandidate & { idx: number }> = [];
  endpoints.addrs.forEach((addr, idx) => {
    if (!isIPv4(addr) || seen.has(addr)) return;
    seen.add(addr);
    const route = classifyDirectRoute(addr);
    out.push({ addr, route, rank: routeRank(route), idx });
  });
  out.sort((a, b) => a.rank - b.rank || a.idx - b.idx);
  return out.map(({ addr, route, rank }) => ({ addr, route, rank }));
}

export function routeLabel(route: TransportRoute | null): string {
  switch (route) {
    case "local":
      return "本机直连";
    case "lan":
      return "局域网直连";
    case "tailscale":
      return "Tailscale 直连";
    case "relay":
      return "经云端中转";
    default:
      return "在线";
  }
}

interface PairAck {
  status?: string;
  device_id?: string;
  host_fingerprint?: string;
  daemon_label?: string;
  error?: string;
}

export async function pairWithHost(
  link: PairingLink,
  identity: Identity,
  deviceLabel: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PairedHost> {
  if (!isValidPairingCode(link.code)) {
    throw new PairingError("badCode", "配对码应该是 6 位数字");
  }

  let response: Response;
  try {
    response = await fetchImpl(buildPairUrl(link.relay, link.daemonId), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: link.code,
        device_pubkey: sshWirePubkey(identity.pub),
        device_label: deviceLabel.trim().slice(0, 60) || "Palo Web",
      }),
    });
  } catch (err) {
    throw new PairingError(
      "network",
      err instanceof Error ? `网络好像不太通：${err.message}` : "网络好像不太通，稍后再试试",
    );
  }

  let ack: PairAck = {};
  try {
    ack = (await response.json()) as PairAck;
  } catch {
    // keep empty ack so status check gives clear message
  }

  if (response.status !== 200 || ack.status !== "ok") {
    const rawMsg = ack.error || ack.status || `HTTP ${response.status}`;
    if (response.status === 401) {
      throw new PairingError("rejected", "配对码不对，再核对一下", 401);
    }
    if (response.status === 429) {
      throw new PairingError("rejected", "试错太多次了，等一分钟再来", 429);
    }
    if (response.status === 503) {
      throw new PairingError("rejected", "主机那边好像没开着，先打开它再试", 503);
    }
    if (response.status === 400 && rawMsg.includes("no pairing window")) {
      throw new PairingError(
        "rejected",
        "配对码过期了，在主机上重新生成一个",
        400,
      );
    }
    throw new PairingError("rejected", `没能连上（${rawMsg}）`, response.status);
  }

  if (!ack.device_id || typeof ack.device_id !== "string") {
    throw new PairingError(
      "malformedResponse",
      "主机那边的回复看不懂，可能需要更新一下",
    );
  }

  const expectedFp = fingerprint(link.hostKey);
  if (ack.host_fingerprint && ack.host_fingerprint !== expectedFp) {
    throw new PairingError(
      "wrongHost",
      "回应的主机和二维码上的对不上，在主机上重新生成一个再扫",
    );
  }

  return {
    relay: link.relay,
    daemonId: link.daemonId,
    deviceId: ack.device_id,
    hostKey: b64(link.hostKey),
    hostLabel: ack.daemon_label || "",
    hostFingerprint: ack.host_fingerprint || expectedFp,
    pairedAt: Date.now(),
    ...(link.direct ? { skipRelay: true } : {}),
  };
}
