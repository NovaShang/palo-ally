import { describe, expect, it } from "vitest";
import { highlightCode, normalizeHighlightLang } from "./shikiHighlighter";

describe("shikiHighlighter", () => {
  it("normalizes common language aliases and rejects unsupported ones", () => {
    expect(normalizeHighlightLang("ts")).toBe("typescript");
    expect(normalizeHighlightLang("TypeScript")).toBe("typescript");
    expect(normalizeHighlightLang("js")).toBe("javascript");
    expect(normalizeHighlightLang("sh")).toBe("bash");
    expect(normalizeHighlightLang("zsh")).toBe("bash");
    expect(normalizeHighlightLang("md")).toBe("markdown");
    expect(normalizeHighlightLang("py")).toBe("python");
    expect(normalizeHighlightLang("yml")).toBe("yaml");
    expect(normalizeHighlightLang("rs")).toBe("rust");
    expect(normalizeHighlightLang("go")).toBe("go");
    expect(normalizeHighlightLang("unknown-lang")).toBe("text");
    expect(normalizeHighlightLang("")).toBe("text");
  });

  it("returns null for unknown languages without throwing", async () => {
    const res = await highlightCode("hello", "unknown-lang", "light");
    expect(res).toBeNull();
  });

  it("highlights supported languages on demand and caches output", async () => {
    const tsHtml = await highlightCode("const x: number = 42;", "ts", "light");
    expect(tsHtml).toContain("shiki");
    expect(tsHtml).toContain("github-light");
    expect(tsHtml).toContain("42");

    const cachedTs = await highlightCode("const x: number = 42;", "typescript", "light");
    expect(cachedTs).toBe(tsHtml);

    const jsonHtml = await highlightCode('{"ok": true}', "json", "dark");
    expect(jsonHtml).toContain("github-dark-default");
    expect(jsonHtml).toContain("ok");

    const pyHtml = await highlightCode("def f(x):\n    return x + 1", "py", "light");
    expect(pyHtml).toContain("shiki");
    expect(pyHtml).toContain("return");
  });
});
