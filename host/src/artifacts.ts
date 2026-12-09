import { existsSync, lstatSync, openSync, readSync, closeSync, readdirSync, statSync } from "node:fs";
import { t } from "./i18n/index.ts";
import { createHash } from "node:crypto";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Bus } from "./bus.ts";
import type { Artifact } from "./types.ts";
import { ensureDir, readJson, writeJson } from "./util.ts";

const META = "meta.json";
export const CHUNK = 256 * 1024;
/**
 * A chunk of a file the app downloads to its disk (`stream`): bigger, so a
 * 27 MB file is 27 round trips over the relay, not 108. 1 MiB of bytes is
 * about 1.4 MB of base64, well under the relay's and the app's message caps
 * (32 MiB, 4 MB).
 */
export const STREAM_CHUNK = 1024 * 1024;

/** An older item's meta.json, read once to bring it into the list. */
interface Meta {
  title?: string;
  mainFile?: string;
  pinned?: boolean;
  updatedAt?: number;
  folder?: string;
  source?: string;
}

const MIME: Record<string, string> = {
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".txt": "text/plain",
  ".html": "text/html",
  ".htm": "text/html",
  ".json": "application/json",
  ".csv": "text/csv",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/** The name of the group an artifact is kept under (成果 → 按文件夹): one short line, no slashes. */
export function cleanFolder(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/[\\/\n\r\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 30) : "";
}

export function mimeOf(path: string): string {
  return MIME[extname(path).toLowerCase()] ?? "application/octet-stream";
}

// ArtifactLibrary is 成果: a list of what the assistant and agents published,
// each a file or folder on this computer by its path, with its title, group
// and pin (docs/artifacts-redesign.md). Nothing is copied: opening one reads
// the file where it is, so a report rewritten on a schedule is always its
// newest. The list lives in one JSON file in the host's state.
//
// Before, each one was a copy in its own folder of artifacts/ with a
// meta.json (PRD §6.7). The first start with this list makes one record per
// such folder (its one file, or the folder when it has several), with the
// folder's name as its id so cards in the conversation still open it; the
// folders and their meta.json are left as they were.
interface Item {
  id: string;
  path: string;
  title: string;
  folder?: string;
  pinned?: boolean;
  source?: string;
  publishedAt: number;
  /** A folder's file to open, as an older item said it (relative). */
  main?: string;
}

/** The kinds a folder opens straight to, when it has just one of them. */
const DOCS = /\.(html?|md|markdown|pdf|docx|pptx|xlsx|key|pages|numbers)$/i;
const IMAGES = /\.(png|jpe?g|gif|webp|heic|heif|svg|bmp|tiff?)$/i;

export class ArtifactLibrary {
  private records: Item[];

  constructor(private dir: string, private bus: Bus, private listPath = join(dir, ".palo-artifacts.json")) {
    ensureDir(dir);
    if (existsSync(listPath)) this.records = readJson<{ items?: Item[] }>(listPath, {}).items ?? [];
    else {
      this.records = this.fromFolders();
      this.save();
    }
  }

  list(): Artifact[] {
    return this.records.map((r) => this.shape(r)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  }

  get(id: string): Artifact | undefined {
    const r = this.records.find((x) => x.id === id);
    return r ? this.shape(r) : undefined;
  }

  /** Where an item is on the computer, for files.list and files.read (the folder of one that is a folder). */
  folderOf(id: string): string | undefined {
    const r = this.records.find((x) => x.id === id);
    if (!r) return undefined;
    return isDir(r.path) ? r.path : dirname(r.path);
  }

  /**
   * Adds a file or folder to 成果 by its path; the same path again is the
   * same item, its title and time brought up to date. A file inside one of
   * the older items' folders is that item again.
   */
  publishFile(filePath: string, opts: { title?: string; folder?: string; source?: string } = {}): Artifact {
    const full = resolve(filePath);
    if (!existsSync(full)) throw new Error(t("artifact.notFile", { path: filePath }));
    let r = this.records.find((x) => x.path === full) ?? this.olderFolder(full);
    if (!r) {
      const id = this.idFor(full);
      const taken = this.records.find((x) => x.id === id);
      // The same name and place as one the older library copied: that one, now read where it is.
      if (taken && this.insideLibrary(taken.path)) r = taken;
      else {
        r = { id: taken ? this.unique(id) : id, path: full, title: "", publishedAt: 0 };
        this.records.push(r);
      }
    }
    if (!(r.path !== full && isDir(r.path) && full.startsWith(r.path + sep))) {
      if (r.path !== full) delete r.main;
      r.path = full;
    }
    r.title = opts.title?.trim() || r.title || basename(full);
    r.publishedAt = Date.now();
    // Where it came from: "palo" or a session's id; the latest publisher wins.
    if (opts.source) r.source = opts.source;
    // Publishing again without a folder keeps the one it had; an empty one takes it out.
    if (opts.folder !== undefined) {
      const f = cleanFolder(opts.folder);
      if (f) r.folder = f;
      else delete r.folder;
    }
    this.save();
    const a = this.shape(r);
    this.bus.emit("artifact.updated", a);
    return a;
  }

  pin(id: string, pinned: boolean): Artifact {
    const r = this.records.find((x) => x.id === id);
    if (!r) throw new Error(t("artifact.none", { id }));
    r.pinned = pinned;
    this.save();
    const a = this.shape(r);
    this.bus.emit("artifact.updated", a);
    return a;
  }

  /** Takes an item out of 成果; its file stays where it is. */
  remove(id: string): void {
    const n = this.records.length;
    this.records = this.records.filter((x) => x.id !== id);
    if (this.records.length === n) throw new Error(t("artifact.none", { id }));
    this.save();
    this.bus.emit("artifact.removed", { id });
  }

  /** A chunk of one of its files (≤ 256 KiB; ≤ 1 MiB when `stream`): a file item's own file, a folder's by its path in it. */
  read(id: string, path?: string, offset = 0, length = CHUNK, stream = false): { data: string; size: number; mime: string; eof: boolean } {
    const r = this.records.find((x) => x.id === id);
    const a = r && this.shape(r);
    if (!r || !a || a.missing) throw new Error(t("artifact.none", { id }));
    const root = this.folderOf(id)!;
    const full = resolve(root, path ?? a.mainFile);
    if (!full.startsWith(root + sep)) throw new Error(t("artifact.fileOutside"));
    if (!isDir(r.path) && full !== r.path) throw new Error(t("artifact.fileOutside"));
    if (lstatSync(full).isSymbolicLink()) throw new Error(t("artifact.fileOutside"));
    const size = statSync(full).size;
    const len = Math.max(0, Math.min(Math.floor(Number(length) || CHUNK), stream ? STREAM_CHUNK : CHUNK, size - offset));
    const buf = Buffer.alloc(len);
    const fd = openSync(full, "r");
    try {
      readSync(fd, buf, 0, len, offset);
    } finally {
      closeSync(fd);
    }
    return { data: buf.toString("base64"), size, mime: mimeOf(full), eof: offset + len >= size };
  }

  // An item as the app gets it. `mainFile` and `files` are relative to its
  // folder (a file's own folder), as apps before paths read them.
  private shape(r: Item): Artifact {
    const base = { id: r.id, title: r.title || basename(r.path), pinned: !!r.pinned, folder: cleanFolder(r.folder), ...(r.source ? { source: r.source } : {}), path: r.path };
    let st;
    try {
      st = statSync(r.path);
    } catch {
      return { ...base, type: extname(r.path).slice(1) || "file", mainFile: basename(r.path), updatedAt: r.publishedAt, files: [], view: "file", missing: true };
    }
    if (!st.isDirectory()) {
      const name = basename(r.path);
      return { ...base, type: extname(name).slice(1) || "file", mainFile: name, updatedAt: Math.max(r.publishedAt, st.mtimeMs), files: [{ path: name, size: st.size }], view: "file" };
    }
    const files = walk(r.path).filter((f) => !(f.path === META && this.insideLibrary(r.path)));
    const newest = files.reduce((m, f) => Math.max(m, f.mtime), 0);
    const opens = (r.main && files.find((f) => f.path === r.main)?.path) ?? files.find((f) => f.path === "index.html")?.path ?? onlyOne(files.filter((f) => DOCS.test(f.path)))?.path;
    const images = files.filter((f) => IMAGES.test(f.path)).length;
    const view = opens ? "page" : images > 0 && images * 2 >= files.length ? "images" : "folder";
    const mainFile = opens ?? (files.find((f) => /\.(md|html)$/i.test(f.path)) ?? files[0])?.path ?? "";
    return {
      ...base,
      type: opens ? extname(opens).slice(1) || "file" : "folder",
      mainFile,
      updatedAt: Math.max(r.publishedAt, newest),
      files: files.map((f) => ({ path: f.path, size: f.size })),
      view,
    };
  }

  // A path in one of the older items' folders (artifacts/<id>/…): that item.
  private olderFolder(full: string): Item | undefined {
    const inside = relative(this.dir, full);
    if (!inside || inside.startsWith("..") || isAbsolute(inside)) return undefined;
    const id = inside.split(sep)[0]!;
    const r = this.records.find((x) => x.id === id);
    return r && this.insideLibrary(r.path) ? r : undefined;
  }

  private insideLibrary(path: string): boolean {
    return path.startsWith(this.dir + sep);
  }

  // A name from the file's (or folder's) own and a tag of where it is: what
  // the older library named the folder it copied the same file into.
  private idFor(full: string): string {
    const name = basename(full);
    const stem = isDir(full) ? name : name.slice(0, name.length - extname(name).length) || "file";
    const tag = createHash("sha1").update(dirname(full)).digest("hex").slice(0, 4);
    return `${stem.replace(/[^\w.\-一-龥]+/g, "-").replace(/^[-.]+/, "").slice(0, 50) || "file"}-${tag}`;
  }

  private unique(id: string): string {
    for (let i = 2; ; i++) if (!this.records.some((x) => x.id === `${id}-${i}`)) return `${id}-${i}`;
  }

  private save(): void {
    writeJson(this.listPath, { items: this.records });
  }

  // The older library's folders, one record each.
  private fromFolders(): Item[] {
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return [];
    }
    const out: Item[] = [];
    for (const id of names) {
      if (id.startsWith(".")) continue;
      const folder = join(this.dir, id);
      try {
        if (!lstatSync(folder).isDirectory()) continue;
      } catch {
        continue;
      }
      const meta = readJson<Meta>(join(folder, META), {});
      const files = walk(folder).filter((f) => f.path !== META);
      if (!files.length) continue;
      const one = files.length === 1;
      out.push({
        id,
        path: one ? join(folder, files[0]!.path) : folder,
        title: meta.title || id,
        ...(cleanFolder(meta.folder) ? { folder: cleanFolder(meta.folder) } : {}),
        ...(meta.pinned ? { pinned: true } : {}),
        ...(meta.source ? { source: meta.source } : {}),
        publishedAt: meta.updatedAt || files.reduce((m, f) => Math.max(m, f.mtime), 0),
        ...(!one && meta.mainFile && files.some((f) => f.path === meta.mainFile) ? { main: meta.mainFile } : {}),
      });
    }
    return out;
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function onlyOne<T>(xs: T[]): T | undefined {
  return xs.length === 1 ? xs[0] : undefined;
}

const MAX_FILES = 500;

// walk lists an artifact folder. Symlinks are skipped (a link to / or a
// dangling one must not break the library), and the listing is capped.
function walk(root: string, dir = root, depth = 0, out: { path: string; size: number; mtime: number }[] = []) {
  if (depth > 4 || out.length >= MAX_FILES) return out;
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of names) {
    if (name.startsWith(".") || name === "node_modules" || out.length >= MAX_FILES) continue;
    const full = join(dir, name);
    let st;
    try {
      st = lstatSync(full);
    } catch {
      continue;
    }
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) walk(root, full, depth + 1, out);
    else out.push({ path: relative(root, full), size: st.size, mtime: st.mtimeMs });
  }
  return out;
}
