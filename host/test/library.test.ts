import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ArtifactLibrary, CHUNK, STREAM_CHUNK } from "../src/artifacts.ts";
import { Bus } from "../src/bus.ts";
import { AGENT_CORE_FILES, agentMemoryDir, autoMemoryDir, memoryProjectRoot } from "../src/harness/claude/memory.ts";
import { MemoryView } from "../src/memory.ts";
import { cleanup, tmpPaths } from "./helpers.ts";

describe("ArtifactLibrary", () => {
  test("the older library's folders become the list once: one file, or the folder; their meta.json read, nothing moved", () => {
    const paths = tmpPaths();
    const dir = paths.artifacts;
    mkdirSync(join(dir, "brief-1a2b"));
    writeFileSync(join(dir, "brief-1a2b", "brief.md"), "# 晨报");
    writeFileSync(join(dir, "brief-1a2b", "meta.json"), JSON.stringify({ title: "每日晨报", mainFile: "brief.md", pinned: true, folder: "日常", source: "palo", updatedAt: 1_000 }));
    mkdirSync(join(dir, "board", "img"), { recursive: true });
    writeFileSync(join(dir, "board", "page.html"), "<img src=img/a.png>");
    writeFileSync(join(dir, "board", "notes.md"), "x");
    writeFileSync(join(dir, "board", "img", "a.png"), "x");
    writeFileSync(join(dir, "board", "meta.json"), JSON.stringify({ title: "看板", mainFile: "page.html" }));
    mkdirSync(join(dir, "loose"));
    writeFileSync(join(dir, "loose", "notes.md"), "# hi");
    mkdirSync(join(dir, "empty"));
    const listPath = join(paths.state, "artifacts.json");
    const lib = new ArtifactLibrary(dir, new Bus(), listPath);
    const byId = Object.fromEntries(lib.list().map((a) => [a.id, a]));
    expect(Object.keys(byId).sort()).toEqual(["board", "brief-1a2b", "loose"]);
    expect(byId["brief-1a2b"]).toMatchObject({ title: "每日晨报", pinned: true, folder: "日常", source: "palo", path: join(dir, "brief-1a2b", "brief.md"), view: "file", mainFile: "brief.md" });
    // several files: the folder, opening the page it opened before
    expect(byId.board).toMatchObject({ title: "看板", path: join(dir, "board"), view: "page", mainFile: "page.html" });
    expect(byId.board!.files.map((f) => f.path).sort()).toEqual(["img/a.png", "notes.md", "page.html"]);
    // no meta.json: the folder's name
    expect(byId.loose).toMatchObject({ title: "loose", path: join(dir, "loose", "notes.md"), pinned: false, folder: "" });
    expect(existsSync(join(dir, "board", "meta.json"))).toBe(true);
    // done once: a folder gone after is an item that's no longer there
    rmSync(join(dir, "loose"), { recursive: true });
    mkdirSync(join(dir, "later"));
    writeFileSync(join(dir, "later", "x.md"), "x");
    const again = new ArtifactLibrary(dir, new Bus(), listPath);
    expect(again.list().map((a) => a.id).sort()).toEqual(["board", "brief-1a2b", "loose"]);
    expect(again.get("loose")).toMatchObject({ missing: true, files: [] });
    cleanup(paths);
  });

  test("published by path, nothing copied: the same path is the same item; its group kept, cleaned, removable; pin; remove", () => {
    const paths = tmpPaths();
    const events: any[] = [];
    const bus = new Bus();
    bus.on((e, d) => events.push([e, d]));
    const lib = new ArtifactLibrary(paths.artifacts, bus, join(paths.state, "artifacts.json"));
    const file = join(paths.root, "plan.md");
    writeFileSync(file, "# 计划");
    const a = lib.publishFile(file, { title: "计划", folder: "  旅行/家里\n ", source: "palo" });
    expect(a).toMatchObject({ title: "计划", folder: "旅行 家里", path: file, view: "file", mainFile: "plan.md", files: [{ path: "plan.md", size: 8 }] });
    expect(readdirSync(paths.artifacts)).toEqual([]);
    expect(events.some(([e, d]) => e === "artifact.updated" && d.id === a.id)).toBe(true);
    // again: same one, title and group kept unless given
    expect(lib.publishFile(file)).toMatchObject({ id: a.id, title: "计划", folder: "旅行 家里" });
    expect(lib.publishFile(file, { folder: "x".repeat(80) }).folder).toHaveLength(30);
    expect(lib.publishFile(file, { folder: "" }).folder).toBe("");
    expect(lib.list()).toHaveLength(1);
    // another file of the same name elsewhere: its own item
    mkdirSync(join(paths.root, "b"));
    writeFileSync(join(paths.root, "b", "plan.md"), "y");
    expect(lib.publishFile(join(paths.root, "b", "plan.md")).id).not.toBe(a.id);
    expect(lib.pin(a.id, true).pinned).toBe(true);
    expect(lib.list()[0]!.id).toBe(a.id);
    expect(() => lib.publishFile(join(paths.root, "nope.md"))).toThrow();
    lib.remove(a.id);
    expect(existsSync(file)).toBe(true);
    expect(events.at(-1)).toEqual(["artifact.removed", { id: a.id }]);
    expect(lib.list()).toHaveLength(1);
    // the list is kept
    expect(new ArtifactLibrary(paths.artifacts, new Bus(), join(paths.state, "artifacts.json")).list()).toHaveLength(1);
    cleanup(paths);
  });

  test("a folder opens as its page, its one document, its pictures, or its files", () => {
    const paths = tmpPaths();
    const lib = new ArtifactLibrary(paths.artifacts, new Bus(), join(paths.state, "artifacts.json"));
    const folder = (name: string, files: string[]) => {
      for (const f of files) {
        mkdirSync(join(paths.root, name, f, ".."), { recursive: true });
        writeFileSync(join(paths.root, name, f), "x");
      }
      return lib.publishFile(join(paths.root, name));
    };
    expect(folder("site", ["index.html", "about.html", "a.png"])).toMatchObject({ view: "page", mainFile: "index.html", type: "html" });
    expect(folder("report", ["report.md", "data.csv", "a.png"])).toMatchObject({ view: "page", mainFile: "report.md" });
    expect(folder("shots", ["1.png", "2.jpg", "3.webp", "list.txt"])).toMatchObject({ view: "images", type: "folder" });
    expect(folder("code", ["a.ts", "b.ts", "c.md", "d.md"])).toMatchObject({ view: "folder", type: "folder" });
    cleanup(paths);
  });

  test("the older copies: publishing the file again (from where it was) or one in its folder is that item", () => {
    const paths = tmpPaths();
    const dir = paths.artifacts;
    const src = join(paths.root, "work");
    mkdirSync(src);
    writeFileSync(join(src, "report.html"), "new");
    const tag = createHash("sha1").update(src).digest("hex").slice(0, 4);
    mkdirSync(join(dir, `report-${tag}`));
    writeFileSync(join(dir, `report-${tag}`, "report.html"), "old");
    mkdirSync(join(dir, "daily"));
    writeFileSync(join(dir, "daily", "a.md"), "x");
    writeFileSync(join(dir, "daily", "b.md"), "y");
    const lib = new ArtifactLibrary(dir, new Bus(), join(paths.state, "artifacts.json"));
    expect(lib.publishFile(join(src, "report.html"))).toMatchObject({ id: `report-${tag}`, path: join(src, "report.html") });
    // a file in an older item's folder: that item, still the folder
    expect(lib.publishFile(join(dir, "daily", "b.md"), { title: "日报" })).toMatchObject({ id: "daily", title: "日报", path: join(dir, "daily") });
    expect(lib.list()).toHaveLength(2);
    cleanup(paths);
  });

  test("chunked reads of its own files only", () => {
    const paths = tmpPaths();
    const lib = new ArtifactLibrary(paths.artifacts, new Bus(), join(paths.state, "artifacts.json"));
    mkdirSync(join(paths.root, "big"));
    writeFileSync(join(paths.root, "big", "blob.pdf"), Buffer.alloc(CHUNK + 100, 7));
    writeFileSync(join(paths.root, "big", "large.pdf"), Buffer.alloc(STREAM_CHUNK + 5, 3));
    const folder = lib.publishFile(join(paths.root, "big"));
    const a = lib.read(folder.id, "blob.pdf");
    expect([a.mime, a.eof, Buffer.from(a.data, "base64").length]).toEqual(["application/pdf", false, CHUNK]);
    const b = lib.read(folder.id, "blob.pdf", CHUNK);
    expect([b.eof, Buffer.from(b.data, "base64").length]).toEqual([true, 100]);
    // Downloaded to the app's disk (`stream`): up to 1 MiB a chunk.
    expect(Buffer.from(lib.read(folder.id, "large.pdf", 0, STREAM_CHUNK, true).data, "base64").length).toBe(STREAM_CHUNK);
    expect(Buffer.from(lib.read(folder.id, "large.pdf", 0, STREAM_CHUNK).data, "base64").length).toBe(CHUNK);
    expect(() => lib.read(folder.id, "../../config.json")).toThrow("不在成果文件夹里");
    // a file item: that file, not its neighbours
    const one = lib.publishFile(join(paths.root, "big", "blob.pdf"));
    expect(lib.read(one.id).size).toBe(CHUNK + 100);
    expect(() => lib.read(one.id, "large.pdf")).toThrow();
    expect(() => lib.read("nope")).toThrow();
    cleanup(paths);
  });
});

describe("MemoryView", () => {
  test("core + native auto memory, editable, sandboxed", () => {
    const paths = tmpPaths();
    const auto = join(paths.root, "fake-claude", "memory");
    const mem = new MemoryView(paths.home, auto);
    expect(mem.list().map((f) => f.path)).toEqual(["user.md", "soul.md"]);
    mem.write("memory/coffee.md", "喜欢燕麦拿铁");
    expect(mem.read("memory/coffee.md")).toBe("喜欢燕麦拿铁");
    expect(mem.list().find((f) => f.path === "memory/coffee.md")!.scope).toBe("auto");
    expect(() => mem.read("../config.json")).toThrow();
    expect(() => mem.write("memory/../../x.md", "")).toThrow();
    expect(() => mem.write("CLAUDE.md", "")).toThrow();
    expect(mem.coreSize()).toBeGreaterThan(0);
    cleanup(paths);
  });

  test("auto memory dir matches Claude Code's project encoding", () => {
    expect(autoMemoryDir("/Users/alice/.paloally/home", "/c")).toBe("/c/projects/-Users-alice--paloally-home/memory");
    expect(autoMemoryDir("/Users/alice/code/palo-ally", "/c")).toBe("/c/projects/-Users-alice-code-palo-ally/memory");
  });

  test("an agent's project memory is keyed as Claude Code keys it: the git repository's root (a worktree's main checkout), else the folder", () => {
    const paths = tmpPaths();
    const root = realpathSync(paths.root);
    const repo = join(root, "repo");
    mkdirSync(join(repo, ".git", "worktrees", "wt"), { recursive: true });
    mkdirSync(join(repo, "app", "src"), { recursive: true });
    writeFileSync(join(repo, ".git", "worktrees", "wt", "commondir"), "../..\n");
    const wt = join(root, "wt");
    mkdirSync(join(wt, "pkg"), { recursive: true });
    writeFileSync(join(wt, ".git"), `gitdir: ${join(repo, ".git", "worktrees", "wt")}\n`);
    const plain = join(root, "plain");
    mkdirSync(plain);
    expect(memoryProjectRoot(repo)).toBe(repo);
    expect(memoryProjectRoot(join(repo, "app", "src"))).toBe(repo);
    expect(memoryProjectRoot(join(wt, "pkg"))).toBe(repo);
    expect(memoryProjectRoot(plain)).toBe(plain);
    expect(agentMemoryDir(join(wt, "pkg"), "/c")).toBe(autoMemoryDir(repo, "/c"));
    cleanup(paths);
  });

  test("an agent's view: its CLAUDE.md files (CLAUDE.md listed while missing) and project memory, nothing else", () => {
    const paths = tmpPaths();
    const folder = join(paths.root, "proj");
    mkdirSync(join(folder, ".claude"), { recursive: true });
    const mem = MemoryView.forAgent(folder, { autoMemoryDir, agentMemoryDir: (c) => agentMemoryDir(c, join(paths.root, "fake-claude")), projectFiles: AGENT_CORE_FILES });
    expect(mem.list()).toEqual([{ path: "CLAUDE.md", scope: "core", size: 0, updatedAt: 0, missing: true }]);
    writeFileSync(join(folder, ".claude", "CLAUDE.md"), "x");
    mem.write("CLAUDE.md", "y", 0);
    expect(mem.list().map((f) => [f.path, f.missing ?? false])).toEqual([["CLAUDE.md", false], [".claude/CLAUDE.md", false]]);
    mem.write("memory/a.md", "z");
    expect(mem.list().at(-1)).toMatchObject({ path: "memory/a.md", scope: "auto" });
    expect(mem.coreSize()).toBe(2);
    expect(() => mem.read("user.md")).toThrow();
    expect(() => mem.write("../CLAUDE.md", "")).toThrow();
    cleanup(paths);
  });
});

describe("ArtifactLibrary robustness", () => {
  test("dangling and escaping symlinks don't break listing or reads", async () => {
    const { symlinkSync } = await import("node:fs");
    const paths = tmpPaths();
    const lib = new ArtifactLibrary(paths.artifacts, new Bus(), join(paths.state, "artifacts.json"));
    const a = join(paths.root, "a");
    mkdirSync(a);
    writeFileSync(join(a, "ok.md"), "# ok");
    symlinkSync("/nonexistent/x", join(a, "dangling"));
    symlinkSync("/", join(a, "root"));
    symlinkSync(paths.config, join(a, "secret.json"));
    const item = lib.publishFile(a);
    expect(item.files.map((f) => f.path)).toEqual(["ok.md"]);
    expect(() => lib.read(item.id, "secret.json")).toThrow();
    cleanup(paths);
  });
});
