import type { HighlighterCore, LanguageRegistration } from "shiki/core";

const LANG_LOADERS: Record<
  string,
  () => Promise<{ default: LanguageRegistration[] }>
> = {
  typescript: () => import("shiki/langs/typescript.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  bash: () => import("shiki/langs/bash.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
};

const LANG_ALIASES: Record<string, string> = {
  ts: "typescript",
  js: "javascript",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  md: "markdown",
  py: "python",
  yml: "yaml",
  rs: "rust",
};

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLangs = new Set<string>();
const loadingLangs = new Map<string, Promise<void>>();
const htmlCache = new Map<string, string>();

export function normalizeHighlightLang(lang: string): string {
  const clean = lang.trim().toLowerCase();
  const mapped = LANG_ALIASES[clean] ?? clean;
  return Object.prototype.hasOwnProperty.call(LANG_LOADERS, mapped)
    ? mapped
    : "text";
}

async function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = (async () => {
      const [
        { createHighlighterCore },
        { createJavaScriptRegexEngine },
        githubLight,
        githubDarkDefault,
      ] = await Promise.all([
        import("shiki/core"),
        import("shiki/engine/javascript"),
        import("shiki/themes/github-light.mjs"),
        import("shiki/themes/github-dark-default.mjs"),
      ]);
      return createHighlighterCore({
        themes: [githubLight.default, githubDarkDefault.default],
        langs: [],
        engine: createJavaScriptRegexEngine(),
      });
    })();
  }
  return highlighterPromise;
}

async function ensureLanguage(
  highlighter: HighlighterCore,
  lang: string,
): Promise<void> {
  if (loadedLangs.has(lang)) return;
  const inflight = loadingLangs.get(lang);
  if (inflight) return inflight;

  const loader = LANG_LOADERS[lang];
  if (!loader) return;

  const job = loader()
    .then((mod) => highlighter.loadLanguage(mod.default))
    .then(() => {
      loadedLangs.add(lang);
    })
    .finally(() => {
      loadingLangs.delete(lang);
    });

  loadingLangs.set(lang, job);
  return job;
}

export async function highlightCode(
  code: string,
  lang: string,
  colorMode: "light" | "dark",
): Promise<string | null> {
  const normalized = normalizeHighlightLang(lang);
  if (normalized === "text") return null;

  const cacheKey = `${colorMode}:${normalized}:${code}`;
  const cached = htmlCache.get(cacheKey);
  if (cached) return cached;

  try {
    const highlighter = await getHighlighter();
    await ensureLanguage(highlighter, normalized);
    const theme =
      colorMode === "dark" ? "github-dark-default" : "github-light";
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
