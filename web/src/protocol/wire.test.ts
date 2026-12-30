import { describe, expect, it } from "vitest";
import {
  applyHarnessEvent,
  applyPendingEvent,
  bytesToBase64,
  mergeWorkbenchTabs,
  normalizeBacklogEvent,
  normalizeSearchHits,
  normalizeUsageEvent,
  readArtifactFromClient,
  readFileFromClient,
  sanitizeTabsForHost,
  type RpcCaller,
} from "./wire";
import type { HarnessInfo, PendingItem, TabsState } from "./types";

function makeCaller(
  handler: (method: string, params?: Record<string, unknown>) => unknown,
): RpcCaller {
  return {
    async call<T>(method: string, params?: Record<string, unknown>): Promise<T> {
      return handler(method, params) as T;
    },
  };
}

describe("wire protocol helpers", () => {
  it("reads chunked base64 text files from real host", async () => {
    const full = "你好，PaloAlly!\nLine 2.";
    const bytes = new TextEncoder().encode(full);
    const mid = 7;
    const calls: Array<Record<string, unknown> | undefined> = [];
    const client = makeCaller((_method, params) => {
      calls.push(params);
      const offset = Number(params?.offset ?? 0);
      if (offset === 0) {
        return {
          data: bytesToBase64(bytes.slice(0, mid)),
          size: bytes.length,
          mime: "text/markdown",
          eof: false,
          version: "100:25",
        };
      }
      return {
        data: bytesToBase64(bytes.slice(offset)),
        size: bytes.length,
        mime: "text/markdown",
        eof: true,
        version: "100:25",
      };
    });

    const res = await readFileFromClient(client, { kind: "palo" }, "notes.md");
    expect(calls).toHaveLength(2);
    expect(calls[1]?.offset).toBe(mid);
    expect(res.content).toBe(full);
    expect(res.path).toBe("notes.md");
    expect(res.mediaType).toBe("text/markdown");
    expect(res.version).toBe("100:25");
    expect(res.binary).toBeUndefined();
  });

  it("treats application/octet-stream source files as text unless containing NUL", async () => {
    const code = "export const hello = 'world';\n";
    const textClient = makeCaller(() => ({
      data: bytesToBase64(new TextEncoder().encode(code)),
      size: code.length,
      mime: "application/octet-stream",
      eof: true,
      version: "1:30",
    }));
    const textRes = await readFileFromClient(textClient, { kind: "palo" }, "sample.ts");
    expect(textRes.content).toBe(code);
    expect(textRes.binary).toBeUndefined();

    const binClient = makeCaller(() => ({
      data: bytesToBase64(new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x00, 0x01])),
      size: 6,
      mime: "application/octet-stream",
      eof: true,
      version: "1:6",
    }));
    const binRes = await readFileFromClient(binClient, { kind: "palo" }, "bin.dat");
    expect(binRes.content).toBe("");
    expect(binRes.binary).toBe(true);
  });

  it("decodes raster images to data URLs and keeps SVG as UTF-8 text", async () => {
    const pngBytes = new Uint8Array([137, 80, 78, 71]);
    const imgClient = makeCaller(() => ({
      data: bytesToBase64(pngBytes),
      size: pngBytes.length,
      mime: "image/png",
      eof: true,
      version: "2:4",
    }));
    const imgRes = await readFileFromClient(imgClient, { kind: "palo" }, "pic.png");
    expect(imgRes.content).toBe(`data:image/png;base64,${bytesToBase64(pngBytes)}`);
    expect(imgRes.binary).toBe(true);

    const svgText = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
    const svgClient = makeCaller(() => ({
      data: bytesToBase64(new TextEncoder().encode(svgText)),
      size: svgText.length,
      mime: "image/svg+xml",
      eof: true,
      version: "3:45",
    }));
    const svgRes = await readFileFromClient(svgClient, { kind: "palo" }, "icon.svg");
    expect(svgRes.content).toBe(svgText);
    expect(svgRes.binary).toBeUndefined();
  });

  it("handles tooLarge files and DemoHost content shape", async () => {
    const largeClient = makeCaller(() => ({
      data: "",
      size: 9_000_000,
      mime: "text/plain",
      eof: true,
      tooLarge: true,
      version: "9:9000000",
    }));
    const largeRes = await readFileFromClient(largeClient, { kind: "palo" }, "huge.log");
    expect(largeRes.truncated).toBe(true);
    expect(largeRes.content).toBe("");
    expect(largeRes.size).toBe(9_000_000);

    const demoClient = makeCaller(() => ({
      content: "demo text",
      path: "demo.md",
      size: 9,
      mediaType: "text/markdown",
      version: "v1",
    }));
    const demoRes = await readFileFromClient(demoClient, { kind: "palo" }, "demo.md");
    expect(demoRes.content).toBe("demo text");
    expect(demoRes.mediaType).toBe("text/markdown");
  });

  it("reads artifacts in chunks from real host", async () => {
    const full = "Artifact body content";
    const bytes = new TextEncoder().encode(full);
    const client = makeCaller((_method, params) => {
      const offset = Number(params?.offset ?? 0);
      if (offset === 0) {
        return {
          data: bytesToBase64(bytes.slice(0, 8)),
          size: bytes.length,
          mime: "text/plain",
          eof: false,
        };
      }
      return {
        data: bytesToBase64(bytes.slice(offset)),
        size: bytes.length,
        mime: "text/plain",
        eof: true,
      };
    });
    const res = await readArtifactFromClient(client, "art-1", "/tmp/report.txt");
    expect(res.content).toBe(full);
    expect(res.path).toBe("/tmp/report.txt");
    expect(res.mediaType).toBe("text/plain");
  });

  it("normalizes files.search matches and hits", () => {
    expect(
      normalizeSearchHits({ matches: [{ path: "src/index.ts", kind: "file" }] }),
    ).toEqual([
      { path: "src/index.ts", name: "index.ts", kind: "file", size: 0, mtime: 0 },
    ]);
    expect(
      normalizeSearchHits({
        hits: [{ path: "README.md", name: "README.md", kind: "file", size: 42, mtime: 9 }],
      }),
    ).toEqual([
      { path: "README.md", name: "README.md", kind: "file", size: 42, mtime: 9 },
    ]);
  });

  it("sanitizes blank web tabs for host and merges metadata back on echo", () => {
    const state: TabsState = {
      open: true,
      active: 5,
      updatedAt: 10,
      tabs: [
        { kind: "pending" },
        { kind: "library" },
        { kind: "backlog" },
        { kind: "files" },
        { kind: "web", id: "w1", url: "", title: "新网页" },
        { kind: "preview", path: "notes.md", title: "notes.md", scope: { kind: "palo" } },
      ],
    };
    const sanitized = sanitizeTabsForHost(state);
    expect(sanitized.tabs).toHaveLength(5);
    expect(sanitized.active).toBe(4);

    // Host strips scope/title from preview tab
    const hostEcho: TabsState = {
      open: true,
      active: 4,
      updatedAt: 11,
      tabs: [
        { kind: "pending" },
        { kind: "library" },
        { kind: "backlog" },
        { kind: "files" },
        { kind: "preview", path: "notes.md" },
      ],
    };
    const merged = mergeWorkbenchTabs(hostEcho, state);
    expect(merged.tabs[4]).toEqual({
      kind: "preview",
      path: "notes.md",
      scope: { kind: "palo" },
      title: "notes.md",
    });
    expect(merged.tabs[5]).toEqual({
      kind: "web",
      id: "w1",
      url: "",
      title: "新网页",
    });
  });

  it("normalizes backlog, pending, usage, and harness events for real host and demo", () => {
    const backlogDirect = { folder: "/tmp/a", name: "a", items: [] };
    expect(normalizeBacklogEvent(backlogDirect)).toEqual(backlogDirect);
    expect(normalizeBacklogEvent({ backlog: backlogDirect })).toEqual(backlogDirect);

    const p1: PendingItem = {
      id: "p1",
      source: { kind: "palo", name: "Palo" },
      title: "old",
      createdAt: 1,
      blocking: false,
      status: "open",
    };
    const p1Updated: PendingItem = { ...p1, title: "new", status: "done" };
    expect(applyPendingEvent([p1], p1Updated)).toEqual([p1Updated]);
    expect(applyPendingEvent([p1], { items: [p1Updated] })).toEqual([p1Updated]);

    expect(normalizeUsageEvent({ usage: { state: "limits", limits: [] } })).toEqual({
      state: "limits",
      limits: [],
    });
    expect(normalizeUsageEvent({ state: "none", limits: [] })).toEqual({
      state: "none",
      limits: [],
    });

    const caps = { id: "claude-code", name: "Claude Code" } as HarnessInfo;
    expect(applyHarnessEvent({}, { id: "claude-code", capabilities: caps })).toEqual({
      "claude-code": caps,
    });
    expect(applyHarnessEvent({}, { harnesses: { "claude-code": caps } })).toEqual({
      "claude-code": caps,
    });
  });
});
