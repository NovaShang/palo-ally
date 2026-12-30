import type { ComponentProps } from "react";
import type ReactMarkdown from "react-markdown";

type RemarkPlugins = NonNullable<ComponentProps<typeof ReactMarkdown>["remarkPlugins"]>;
type RehypePlugins = NonNullable<ComponentProps<typeof ReactMarkdown>["rehypePlugins"]>;

export interface MathPlugins {
  remarkPlugins: RemarkPlugins;
  rehypePlugins: RehypePlugins;
}

const MATH_SYNTAX_RE =
  /\$\$[\s\S]+?\$\$|(?<!\\)\$(?!\s)[^$\n]+?(?<!\s)\$/;

let cachedPlugins: MathPlugins | null = null;
let loadingPromise: Promise<MathPlugins> | null = null;

export function hasMathSyntax(text: string): boolean {
  if (!text.includes("$")) return false;
  return MATH_SYNTAX_RE.test(text);
}

export function getCachedMathPlugins(): MathPlugins | null {
  return cachedPlugins;
}

export function loadMathPlugins(): Promise<MathPlugins> {
  if (cachedPlugins) return Promise.resolve(cachedPlugins);
  if (!loadingPromise) {
    loadingPromise = Promise.all([
      import("remark-math"),
      import("rehype-katex"),
      import("katex/dist/katex.min.css"),
    ])
      .then(([remarkMathMod, rehypeKatexMod]) => {
        const plugins: MathPlugins = {
          remarkPlugins: [remarkMathMod.default],
          rehypePlugins: [rehypeKatexMod.default],
        };
        cachedPlugins = plugins;
        return plugins;
      })
      .catch((err) => {
        loadingPromise = null;
        throw err;
      });
  }
  return loadingPromise;
}
