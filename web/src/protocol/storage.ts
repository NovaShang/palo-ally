import { b64, newIdentity, unb64, type Identity } from "./e2e";
import type { DirectEndpoints } from "./types";

const IDENTITY_KEY = "palo.deviceIdentity.v1";
const HOSTS_KEY = "palo.pairedHosts.v1";
const ACTIVE_MODE_KEY = "palo.activeMode.v1";
const DIRECT_PREFIX = "palo.directEndpoints.v1.";

const memoryFallback = new Map<string, string>();

function readRaw(key: string): string | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // ignore storage restrictions
  }
  return memoryFallback.get(key) ?? null;
}

function writeRaw(key: string, value: string): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(key, value);
      return;
    }
  } catch {
    // ignore storage restrictions
  }
  memoryFallback.set(key, value);
}

function removeRaw(key: string): void {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.removeItem(key);
      return;
    }
  } catch {
    // ignore storage restrictions
  }
  memoryFallback.delete(key);
}

export interface PairedHost {
  relay: string;
  daemonId: string;
  deviceId: string;
  hostKey: string; // base64 raw 32-byte Ed25519 public key
  hostLabel: string;
  hostFingerprint: string;
  pairedAt: number;
  skipRelay?: boolean;
}

export type ActiveConnectionMode =
  | { mode: "demo" }
  | { mode: "local" }
  | { mode: "paired"; daemonId: string };

export function loadOrCreateDeviceIdentity(): Identity {
  const saved = readRaw(IDENTITY_KEY);
  if (saved) {
    try {
      const seed = unb64(saved);
      if (seed.length === 32) {
        return newIdentity(seed);
      }
    } catch {
      // regenerate corrupted seed
    }
  }
  const id = newIdentity();
  writeRaw(IDENTITY_KEY, b64(id.seed));
  return id;
}

export function loadPairedHosts(): PairedHost[] {
  const raw = readRaw(HOSTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (h): h is PairedHost =>
        Boolean(h) &&
        typeof h.relay === "string" &&
        typeof h.daemonId === "string" &&
        typeof h.deviceId === "string" &&
        typeof h.hostKey === "string",
    );
  } catch {
    return [];
  }
}

export function savePairedHost(host: PairedHost): PairedHost[] {
  const existing = loadPairedHosts().filter((h) => h.daemonId !== host.daemonId);
  const next = [host, ...existing];
  writeRaw(HOSTS_KEY, JSON.stringify(next));
  return next;
}

export function removePairedHost(daemonId: string): PairedHost[] {
  const next = loadPairedHosts().filter((h) => h.daemonId !== daemonId);
  writeRaw(HOSTS_KEY, JSON.stringify(next));
  removeRaw(DIRECT_PREFIX + daemonId);
  return next;
}

export function renamePairedHost(daemonId: string, label: string): PairedHost[] {
  const next = loadPairedHosts().map((h) =>
    h.daemonId === daemonId ? { ...h, hostLabel: label.trim() } : h,
  );
  writeRaw(HOSTS_KEY, JSON.stringify(next));
  return next;
}

export function loadDirectEndpoints(daemonId: string): DirectEndpoints | null {
  const raw = readRaw(DIRECT_PREFIX + daemonId);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as DirectEndpoints;
    if (
      parsed &&
      typeof parsed.port === "number" &&
      parsed.port >= 1 &&
      parsed.port <= 65535 &&
      Array.isArray(parsed.addrs)
    ) {
      return parsed;
    }
  } catch {
    // ignore corrupt entry
  }
  return null;
}

export function saveDirectEndpoints(
  daemonId: string,
  endpoints: DirectEndpoints | null,
): void {
  if (!endpoints) {
    removeRaw(DIRECT_PREFIX + daemonId);
    return;
  }
  writeRaw(DIRECT_PREFIX + daemonId, JSON.stringify(endpoints));
}

export function loadActiveConnectionMode(): ActiveConnectionMode {
  const raw = readRaw(ACTIVE_MODE_KEY);
  if (!raw) return { mode: "demo" };
  try {
    const parsed = JSON.parse(raw) as ActiveConnectionMode;
    if (parsed?.mode === "local") {
      return { mode: "local" };
    }
    if (parsed?.mode === "paired" && typeof parsed.daemonId === "string" && parsed.daemonId) {
      return parsed;
    }
  } catch {
    // fall back to demo
  }
  return { mode: "demo" };
}

export function saveActiveConnectionMode(mode: ActiveConnectionMode): void {
  writeRaw(ACTIVE_MODE_KEY, JSON.stringify(mode));
}

export function defaultDeviceLabel(): string {
  if (typeof navigator === "undefined") return "Palo Web";
  const ua = navigator.userAgent;
  const browser = ua.includes("Edg/")
    ? "Edge"
    : ua.includes("Chrome/")
      ? "Chrome"
      : ua.includes("Firefox/")
        ? "Firefox"
        : ua.includes("Safari/")
          ? "Safari"
          : "浏览器";
  const os = ua.includes("Mac")
    ? "Mac"
    : ua.includes("Windows")
      ? "Windows"
      : ua.includes("Linux")
        ? "Linux"
        : "";
  return os ? `${browser} (${os})` : `${browser} 网页版`;
}
