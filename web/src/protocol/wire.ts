import type {
  ArtifactReadResult,
  Backlog,
  FileReadResult,
  FileScope,
  FileSearchHit,
  HarnessInfo,
  PaneTab,
  PendingItem,
  TabsState,
  UsageStatus,
} from "./types";

const TEXT_MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const CHUNK_BYTES = 256 * 1024;

export interface RpcCaller {
  call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
}

interface RawChunkRead {
  // Real host/src/files.ts & host/src/artifacts.ts wire shape
  data?: string;
  size?: number;
  mime?: string;
  eof?: boolean;
  tooLarge?: boolean;
  version?: string;
  // DemoHost legacy convenience shape
  content?: string;
  mediaType?: string;
  path?: string;
  offset?: number;
  binary?: boolean;
  truncated?: boolean;
}

const KNOWN_BINARY_PREFIXES = ["audio/", "video/", "font/"];
const KNOWN_BINARY_MIMES = new Set([
  "application/pdf",
  "application/zip",
  "application/gzip",
  "application/x-tar",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

function isSvgMimeOrPath(mime: string, path: string): boolean {
  const lower = path.toLowerCase();
  return mime === "image/svg+xml" || lower.endsWith(".svg");
}

function isRasterImageMime(mime: string, path: string): boolean {
  return mime.startsWith("image/") && !isSvgMimeOrPath(mime, path);
}

function isKnownBinaryMime(mime: string): boolean {
  if (KNOWN_BINARY_MIMES.has(mime)) return true;
  return KNOWN_BINARY_PREFIXES.some((p) => mime.startsWith(p));
}

function hasNullByte(bytes: Uint8Array, sampleLen = 8192): boolean {
  const limit = Math.min(bytes.length, sampleLen);
  for (let i = 0; i < limit; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

export function base64ToBytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0];
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function decodeChunks(
  chunks: Uint8Array[],
  mime: string,
  path: string,
  truncated: boolean,
): { content: string; binary: boolean; truncated: boolean } {
  if (isRasterImageMime(mime, path)) {
    const bytes = concatBytes(chunks);
    return {
      content: `data:${mime};base64,${bytesToBase64(bytes)}`,
      binary: true,
      truncated,
    };
  }
  const bytes = concatBytes(chunks);
  if (isKnownBinaryMime(mime) || hasNullByte(bytes)) {
    return { content: "", binary: true, truncated };
  }
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  return { content: text, binary: false, truncated };
}

/**
 * Reads a file from either the real PaloAlly host (chunked base64 `data` + `mime`)
 * or DemoHost (`content` + `mediaType`).
 */
export async function readFileFromClient(
  client: RpcCaller,
  scope: FileScope,
  path: string,
): Promise<FileReadResult> {
  const first = await client.call<RawChunkRead>("files.read", {
    scope,
    path,
    offset: 0,
    length: CHUNK_BYTES,
  });

  // DemoHost convenience format
  if (typeof first.content === "string" && typeof first.data !== "string") {
    return {
      content: first.content,
      path: first.path ?? path,
      size: first.size ?? first.content.length,
      mediaType: first.mediaType ?? first.mime ?? "text/plain",
      version: first.version,
      truncated: first.truncated,
      binary: first.binary,
    };
  }

  const mime = first.mime ?? first.mediaType ?? "application/octet-stream";
  const resolvedPath = first.path ?? path;
  const totalSize = first.size ?? 0;

  if (first.tooLarge) {
    return {
      content: "",
      path: resolvedPath,
      size: totalSize,
      mediaType: mime,
      version: first.version,
      truncated: true,
      binary: isKnownBinaryMime(mime) || isRasterImageMime(mime, resolvedPath),
    };
  }

  const isImg = isRasterImageMime(mime, resolvedPath);
  const maxBytes = isImg ? IMAGE_MAX_BYTES : TEXT_MAX_BYTES;
  const chunks: Uint8Array[] = [];
  let firstBytes = base64ToBytes(first.data ?? "");
  chunks.push(firstBytes);
  let loaded = firstBytes.length;
  let eof = first.eof !== false;
  let truncated = false;
  let version = first.version;

  while (!eof) {
    if (loaded >= maxBytes) {
      truncated = true;
      break;
    }
    const next = await client.call<RawChunkRead>("files.read", {
      scope,
      path,
      offset: loaded,
      length: Math.min(CHUNK_BYTES, maxBytes - loaded),
    });
    if (next.version) version = next.version;
    const bytes = base64ToBytes(next.data ?? "");
    if (bytes.length === 0) {
      eof = true;
      break;
    }
    chunks.push(bytes);
    loaded += bytes.length;
    eof = next.eof !== false;
  }

  const decoded = decodeChunks(chunks, mime, resolvedPath, truncated);
  return {
    content: decoded.content,
    path: resolvedPath,
    size: totalSize || loaded,
    mediaType: mime,
    version,
    truncated: decoded.truncated || undefined,
    binary: decoded.binary || undefined,
  };
}

/**
 * Reads an artifact from either the real PaloAlly host (chunked base64 `data` + `mime`)
 * or DemoHost (`content` + `mediaType`).
 */
export async function readArtifactFromClient(
  client: RpcCaller,
  id: string,
  fallbackPath?: string,
): Promise<ArtifactReadResult> {
  const first = await client.call<RawChunkRead>("artifact.read", {
    id,
    offset: 0,
    length: CHUNK_BYTES,
  });

  if (typeof first.content === "string" && typeof first.data !== "string") {
    return {
      content: first.content,
      mediaType: first.mediaType ?? first.mime ?? "text/plain",
      size: first.size ?? first.content.length,
      offset: first.offset ?? 0,
      eof: first.eof !== false,
      path: first.path ?? fallbackPath ?? id,
    };
  }

  const mime = first.mime ?? first.mediaType ?? "application/octet-stream";
  const resolvedPath = first.path ?? fallbackPath ?? id;
  const isImg = isRasterImageMime(mime, resolvedPath);
  const maxBytes = isImg ? IMAGE_MAX_BYTES : TEXT_MAX_BYTES;
  const chunks: Uint8Array[] = [];
  const firstBytes = base64ToBytes(first.data ?? "");
  chunks.push(firstBytes);
  let loaded = firstBytes.length;
  let eof = first.eof !== false;

  while (!eof && loaded < maxBytes) {
    const next = await client.call<RawChunkRead>("artifact.read", {
      id,
      offset: loaded,
      length: Math.min(CHUNK_BYTES, maxBytes - loaded),
    });
    const bytes = base64ToBytes(next.data ?? "");
    if (bytes.length === 0) {
      eof = true;
      break;
    }
    chunks.push(bytes);
    loaded += bytes.length;
    eof = next.eof !== false;
  }

  const decoded = decodeChunks(chunks, mime, resolvedPath, !eof);
  return {
    content: decoded.content,
    mediaType: mime,
    size: first.size ?? loaded,
    offset: 0,
    eof,
    path: resolvedPath,
  };
}

/**
 * Normalizes `files.search` responses from both real host (`{ matches }`)
 * and DemoHost (`{ hits }`).
 */
export function normalizeSearchHits(raw: unknown): FileSearchHit[] {
  const obj = raw as {
    hits?: Array<Partial<FileSearchHit> & { path: string; kind: "file" | "dir" }>;
    matches?: Array<{ path: string; kind: "file" | "dir"; name?: string; size?: number; mtime?: number }>;
  } | null;
  const list = obj?.hits ?? obj?.matches ?? [];
  return list.map((item) => ({
    path: item.path,
    name: item.name ?? item.path.split("/").pop() ?? item.path,
    kind: item.kind,
    size: item.size ?? 0,
    mtime: item.mtime ?? 0,
  }));
}

export function isHttpUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Prepares a `TabsState` payload for `host/src/workbench.ts` `workbench.tabs.set`,
 * stripping unsaved `web` tabs that do not yet have an `http(s)://` URL.
 */
export function sanitizeTabsForHost(state: TabsState): {
  open: boolean;
  tabs: PaneTab[];
  active: number;
} {
  const tabs: PaneTab[] = [];
  let active = 0;
  state.tabs.forEach((tab, idx) => {
    const drop = tab.kind === "web" && !isHttpUrl(tab.url);
    if (drop) return;
    if (idx === state.active) active = tabs.length;
    tabs.push(tab);
  });
  return {
    open: state.open,
    tabs,
    active: Math.max(0, Math.min(active, Math.max(0, tabs.length - 1))),
  };
}

/**
 * Merges an incoming `workbench.updated` tab list from the real host (which
 * strips `scope`, `title`, and `id` from dynamic tabs) with existing local tab
 * metadata and any local unsaved blank web tabs.
 */
export function mergeWorkbenchTabs(
  incoming: TabsState,
  prev: TabsState | undefined,
): TabsState {
  if (!prev) return incoming;
  const merged = incoming.tabs.map((tab) => {
    if (tab.kind === "preview" && typeof tab.path === "string") {
      const match = prev.tabs.find(
        (t): t is Extract<PaneTab, { kind: "preview" }> =>
          t.kind === "preview" && t.path === tab.path,
      );
      if (match) {
        return {
          ...tab,
          ...(tab.scope === undefined && match.scope !== undefined
            ? { scope: match.scope }
            : {}),
          ...(tab.title === undefined && match.title !== undefined
            ? { title: match.title }
            : {}),
        };
      }
    } else if (tab.kind === "artifact" && typeof tab.path === "string") {
      const match = prev.tabs.find(
        (t): t is Extract<PaneTab, { kind: "artifact" }> =>
          t.kind === "artifact" && t.path === tab.path,
      );
      if (match && tab.title === undefined && match.title !== undefined) {
        return { ...tab, title: match.title };
      }
    } else if (tab.kind === "web" && typeof tab.url === "string") {
      const match = prev.tabs.find(
        (t): t is Extract<PaneTab, { kind: "web" }> =>
          t.kind === "web" && t.url === tab.url,
      );
      if (match) {
        return {
          ...tab,
          ...(tab.id === undefined && match.id !== undefined ? { id: match.id } : {}),
          ...(tab.title === undefined && match.title !== undefined
            ? { title: match.title }
            : {}),
        };
      }
    }
    return tab;
  });

  // Retain local unsaved blank web tabs that were filtered before sending to host
  const unsavedWebTabs = prev.tabs.filter(
    (t) => t.kind === "web" && !isHttpUrl(t.url),
  );
  const nextTabs = [...merged, ...unsavedWebTabs];
  const active = Math.max(0, Math.min(incoming.active, nextTabs.length - 1));
  return { ...incoming, tabs: nextTabs, active };
}

export function normalizeBacklogEvent(raw: unknown): Backlog | null {
  const obj = raw as { backlog?: Backlog } & Partial<Backlog> | null;
  const candidate = obj?.backlog ?? obj;
  if (
    candidate &&
    typeof candidate.folder === "string" &&
    Array.isArray(candidate.items)
  ) {
    return candidate as Backlog;
  }
  return null;
}

export function applyPendingEvent(
  current: PendingItem[],
  raw: unknown,
): PendingItem[] | null {
  const obj = raw as { items?: PendingItem[] } & Partial<PendingItem> | null;
  if (Array.isArray(obj?.items)) {
    return obj.items;
  }
  if (obj && typeof obj.id === "string" && obj.id) {
    const item = obj as PendingItem;
    return current.some((x) => x.id === item.id)
      ? current.map((x) => (x.id === item.id ? item : x))
      : [item, ...current];
  }
  return null;
}

export function normalizeUsageEvent(raw: unknown): UsageStatus | null {
  const obj = raw as { usage?: UsageStatus } & Partial<UsageStatus> | null;
  const candidate = obj?.usage ?? obj;
  if (candidate && typeof candidate.state === "string") {
    return candidate as UsageStatus;
  }
  return null;
}

export function applyHarnessEvent(
  current: Record<string, HarnessInfo>,
  raw: unknown,
): Record<string, HarnessInfo> | null {
  const obj = raw as {
    harnesses?: Record<string, HarnessInfo>;
    id?: string;
    capabilities?: HarnessInfo;
  } | null;
  if (obj?.harnesses) {
    return obj.harnesses;
  }
  if (obj?.id && obj.capabilities) {
    return { ...current, [obj.id]: obj.capabilities };
  }
  return null;
}
