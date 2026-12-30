import type { Highlighter } from "shiki";

const SUPPORTED_LANGS = [
  "ts",
  "tsx",
  "js",
  "jsx",
  "json",
  "bash",
  "sh",
  "diff",
  "css",
  "html",
  "markdown",
  "python",
  "swift",
  "sql",
  "yaml",
] as const;

const LANG_ALIASES: Record<string, string> = {
  typescript: "ts",
  javascript: "js",
  shell: "bash",
  zsh: "bash",
  md: "markdown",
  py: "python",
  yml: "yaml",
};

const SUPPORTED_SET = new Set<string>(SUPPORTED_LANGS);

let highlighterPromise: Promise<Highlighter> | null = null;
const htmlCache = new Map<string, string>();

function normalizeLang(lang: string): string {
  const clean = lang.trim().toLowerCase();
  const mapped = LANG_ALIASES[clean] ?? clean;
  return SUPPORTED_SET.has(mapped) ? mapped : "text";
}

async function getHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = import("shiki").then((shiki) =>
      shiki.createHighlighter({
        themes: ["github-light", "github-dark-default"],
        langs: [...SUPPORTED_LANGS],
      }),
    );
  }
  return highlighterPromise;
}

export async function highlightCode(
  code: string,
  lang: string,
  colorMode: "light" | "dark",
): Promise<string | null> {
  const normalized = normalizeLang(lang);
  if (normalized === "text") return null;

  const cacheKey = `${colorMode}:${normalized}:${code}`;
  const cached = htmlCache.get(cacheKey);
  if (cached) return cached;

  try {
    const highlighter = await getHighlighter();
    const theme = colorMode === "dark" ? "github-dark-default" : "github-light";
    const html = highlighter.codeToHtml(code, { lang: normalized, theme });
    if (htmlCache.size > 200) {
      const oldest = htmlCache.keys().next().value;
      if (oldest) htmlCache.delete(oldest);
    }
    htmlCache.set(cacheKey, html);
    return html;
  } catch {
    return null;
  }
}
