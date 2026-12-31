import * as React from "react";
import { Check, Copy, FileCode2 } from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  getCachedMathPlugins,
  hasMathSyntax,
  loadMathPlugins,
  type MathPlugins,
} from "@/components/chat/mathPlugins";
import { Button } from "@/components/ui/button";
import { highlightCode } from "@/lib/shikiHighlighter";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";

const FILE_EXT_RE =
  /^[^\s<>:"|?*]+\.(?:tsx?|jsx?|mjs|cjs|css|scss|json|md|py|swift|html|yml|yaml|sh|sql|svg|txt|toml)$/i;

function isFilePath(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 160 || trimmed.includes(" ")) return false;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return false;
  return FILE_EXT_RE.test(trimmed);
}

export function UnifiedDiffLines({ diff }: { diff: string }) {
  const lines = diff.replace(/\n$/, "").split("\n");
  return (
    <div className="soft-scroll overflow-x-auto font-mono text-[12px]/[18px]">
      {lines.map((line, i) => {
        const isAdd = line.startsWith("+") && !line.startsWith("+++");
        const isDel = line.startsWith("-") && !line.startsWith("---");
        const isHunk = line.startsWith("@@");
        return (
          <div
            key={i}
            className={cn(
              "whitespace-pre px-3 py-[1px]",
              isAdd && "diff-add bg-[var(--status-done-bg)] text-[var(--status-done)]",
              isDel && "diff-del bg-[var(--status-danger-bg)] text-[var(--status-danger)]",
              isHunk && "bg-[var(--bg-subtle)] text-[var(--accent)]",
              !isAdd && !isDel && !isHunk && "text-[var(--ink-secondary)]",
            )}
          >
            {line || " "}
          </div>
        );
      })}
    </div>
  );
}

function CodeBlock({
  code,
  lang,
}: {
  code: string;
  lang: string;
}) {
  const colorMode = useAppStore((s) => s.colorMode);
  const [html, setHtml] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const trimmed = code.replace(/\n$/, "");

  React.useEffect(() => {
    if (!lang || lang === "diff") {
      setHtml(null);
      return;
    }
    let alive = true;
    void highlightCode(trimmed, lang, colorMode).then((res) => {
      if (alive) setHtml(res);
    });
    return () => {
      alive = false;
    };
  }, [colorMode, lang, trimmed]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(trimmed);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="my-2 overflow-hidden rounded-[14px] bg-[var(--bg-code)] ring-1 ring-[var(--ring-subtle)]">
      <div className="flex items-center justify-between gap-2 bg-[var(--bg-subtle)]/70 px-3 py-1.5">
        <span className="font-mono text-[11px]/[16px] font-medium uppercase tracking-wide text-[var(--ink-tertiary)]">
          {lang || "code"}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-label="复制代码"
          onClick={handleCopy}
          className="h-5 gap-1 px-2 text-[11px]/[16px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
        >
          {copied ? (
            <>
              <Check className="size-3 text-[var(--status-done)]" />
              已复制
            </>
          ) : (
            <>
              <Copy className="size-3" />
              复制
            </>
          )}
        </Button>
      </div>

      {lang === "diff" ? (
        <div className="py-1.5">
          <UnifiedDiffLines diff={trimmed} />
        </div>
      ) : html ? (
        <div
          className="soft-scroll overflow-x-auto px-3.5 py-2.5"
          // Shiki generates safe escaped HTML tokens for code blocks
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <pre className="soft-scroll overflow-x-auto px-3.5 py-2.5 font-mono text-[12px]/[18px] text-[var(--ink-primary)]">
          <code>{trimmed}</code>
        </pre>
      )}
    </div>
  );
}

interface MarkdownContentProps {
  text: string;
  compact?: boolean;
  palId?: string;
}

/**
 * Full Markdown renderer: GFM tables/task lists, lazy Shiki syntax highlighting
 * with copy button, diff coloring, KaTeX math formulas, and clickable inline file links.
 */
export const MarkdownContent = React.memo(function MarkdownContent({
  text,
  compact = false,
  palId,
}: MarkdownContentProps) {
  const openFileLink = useAppStore((s) => s.openFileLink);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const needsMath = hasMathSyntax(text);
  const [mathPlugins, setMathPlugins] = React.useState<MathPlugins | null>(() =>
    needsMath ? getCachedMathPlugins() : null,
  );

  React.useLayoutEffect(() => {
    if (!needsMath || !mathPlugins || !rootRef.current) return;
    const blocks = rootRef.current.querySelectorAll<HTMLElement>(
      ".katex-display, p:has(.katex)",
    );
    blocks.forEach((el) => {
      el.style.minHeight = "";
      const h = el.getBoundingClientRect().height;
      if (h > 0) {
        el.style.minHeight = `${Math.ceil(h / 2) * 2}px`;
      }
    });
  }, [compact, mathPlugins, needsMath, text]);

  React.useEffect(() => {
    if (!needsMath || mathPlugins) return;
    let alive = true;
    void loadMathPlugins()
      .then((plugins) => {
        if (alive) setMathPlugins(plugins);
      })
      .catch(() => {
        // Gracefully keep plain markdown if math chunk fails to load
      });
    return () => {
      alive = false;
    };
  }, [mathPlugins, needsMath]);

  const remarkPlugins = React.useMemo<MathPlugins["remarkPlugins"]>(
    () =>
      needsMath && mathPlugins
        ? [remarkGfm, ...mathPlugins.remarkPlugins]
        : [remarkGfm],
    [mathPlugins, needsMath],
  );
  const rehypePlugins = React.useMemo<MathPlugins["rehypePlugins"]>(
    () => (needsMath && mathPlugins ? mathPlugins.rehypePlugins : []),
    [mathPlugins, needsMath],
  );

  return (
    <div
      ref={rootRef}
      className={cn(
        "min-w-0 break-words text-[var(--ink-primary)]",
        compact
          ? "text-[13px]/[20px]"
          : "text-[length:var(--chat-font-size)] leading-[var(--chat-line-height)]",
      )}
    >
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={{
          p: ({ children }) => (
            <p className="my-1.5 whitespace-pre-wrap first:mt-0 last:mb-0">{children}</p>
          ),
          h1: ({ children }) => (
            <h1 className="mt-3 mb-1.5 text-[17px]/[24px] font-semibold tracking-tight first:mt-0">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mt-3 mb-1 text-[15px]/[22px] font-semibold tracking-tight first:mt-0">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mt-2.5 mb-1 text-[14px]/[20px] font-semibold first:mt-0">{children}</h3>
          ),
          strong: ({ children }) => (
            <strong className="font-semibold text-[var(--ink-primary)]">{children}</strong>
          ),
          em: ({ children }) => <em className="italic">{children}</em>,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="text-[var(--accent)] underline decoration-[var(--accent)]/40 underline-offset-2 transition-colors hover:decoration-[var(--accent)]"
            >
              {children}
            </a>
          ),
          ul: ({ children, className }) => {
            const isTaskList = className?.includes("contains-task-list");
            return (
              <ul
                className={cn(
                  "my-1.5 space-y-1",
                  isTaskList ? "list-none pl-1" : "list-disc pl-5 marker:text-[var(--ink-tertiary)]",
                )}
              >
                {children}
              </ul>
            );
          },
          ol: ({ children }) => (
            <ol className="my-1.5 list-decimal space-y-1 pl-5 marker:text-[var(--ink-tertiary)]">
              {children}
            </ol>
          ),
          li: ({ children, className }) => {
            const isTask = className?.includes("task-list-item");
            return (
              <li className={cn(isTask && "flex items-start gap-2")}>{children}</li>
            );
          },
          input: ({ type, checked }) => {
            if (type !== "checkbox") return null;
            return (
              <span
                aria-hidden="true"
                className={cn(
                  "mt-[3px] inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[5px] transition-colors",
                  checked
                    ? "bg-[var(--accent)] text-[var(--ink-on-accent)]"
                    : "border border-[var(--ink-tertiary)]/55 bg-[var(--bg-sheet)]",
                )}
              >
                {checked && <Check className="size-2.5 stroke-[3]" />}
              </span>
            );
          },
          blockquote: ({ children }) => (
            <blockquote className="my-2 rounded-r-[10px] border-l-2 border-[var(--accent)]/50 bg-[var(--bg-subtle)]/70 py-1.5 pr-3 pl-3 text-[var(--ink-secondary)]">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="my-3 border-0 border-t border-[var(--divider-soft)]" />,
          table: ({ children }) => (
            <div className="soft-scroll my-2 overflow-x-auto rounded-[12px] ring-1 ring-[var(--ring-subtle)]">
              <table className="w-full border-collapse text-left text-[12px]/[18px]">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-[var(--bg-subtle)]/90 text-[12px]/[16px] font-semibold text-[var(--ink-secondary)]">
              {children}
            </thead>
          ),
          tbody: ({ children }) => (
            <tbody className="divide-y divide-[var(--divider-soft)]">{children}</tbody>
          ),
          th: ({ children }) => <th className="px-3 py-1.5 whitespace-nowrap">{children}</th>,
          td: ({ children }) => {
            const isShort =
              typeof children === "string" && children.trim().length <= 6;
            return (
              <td className={cn("px-3 py-1.5", isShort && "whitespace-nowrap")}>
                {children}
              </td>
            );
          },
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }) => {
            const raw = String(children ?? "");
            const match = /language-([\w-]+)/.exec(className || "");
            const isBlock = Boolean(match) || raw.includes("\n");
            if (isBlock) {
              return <CodeBlock code={raw} lang={match?.[1] ?? ""} />;
            }
            if (isFilePath(raw)) {
              return (
                <button
                  type="button"
                  data-slot="inline-file-link"
                  onClick={() => void openFileLink(raw.trim(), palId)}
                  title={`在右侧栏预览 ${raw.trim()}`}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--bg-code)] px-1.5 py-0.5 align-baseline font-mono text-[12px]/[18px] text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                >
                  <FileCode2 className="size-3 shrink-0" />
                  <span>{raw.trim()}</span>
                </button>
              );
            }
            return (
              <code className="rounded-[6px] bg-[var(--bg-code)] px-1.5 py-0.5 font-mono text-[12px]/[18px] text-[var(--ink-primary)]">
                {children}
              </code>
            );
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
