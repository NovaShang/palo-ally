import * as React from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useI18n } from "@/i18n";

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^(https?:\/\/|about:)/i.test(trimmed)) return trimmed;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  return `https://${trimmed}`;
}

function hostLabel(url: string): string {
  if (!url) return "新网页";
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

export function WebTabPane({
  url,
  tabIndex,
  onNavigate,
}: {
  url: string;
  tabIndex: number;
  onNavigate: (index: number, patch: { url: string; title: string }) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = React.useState(url);
  const [reloadTick, setReloadTick] = React.useState(0);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    setDraft(url);
  }, [url]);

  const commitUrl = (raw: string) => {
    const normalized = normalizeUrl(raw);
    setDraft(normalized);
    onNavigate(tabIndex, {
      url: normalized,
      title: normalized ? hostLabel(normalized) : t("web.newTitle"),
    });
  };

  const handleCopy = async () => {
    if (!url || !navigator.clipboard) return;
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div data-slot="web-tab-pane" className="flex h-full min-h-0 flex-col gap-2 p-3">
      {/* Compact single-row browser bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          commitUrl(draft);
        }}
        className="flex shrink-0 items-center gap-1.5"
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("web.refresh")}
              disabled={!url}
              onClick={() => setReloadTick((t) => t + 1)}
            >
              <RefreshCw className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("web.refresh")}</TooltipContent>
        </Tooltip>

        <div className="relative min-w-0 flex-1">
          <Globe className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--ink-tertiary)]" />
          <Input
            type="text"
            data-slot="web-tab-address"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("web.placeholder")}
            className="h-8 pl-8 text-[12px]/[18px]"
          />
        </div>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("web.copyUrl")}
              disabled={!url}
              onClick={() => void handleCopy()}
            >
              {copied ? (
                <Check className="size-3.5 text-[var(--status-done)]" />
              ) : (
                <Copy className="size-3.5" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{copied ? t("web.copied") : t("web.copyUrl")}</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={t("web.openExternal")}
              disabled={!url}
              onClick={() => url && window.open(url, "_blank", "noopener,noreferrer")}
            >
              <ExternalLink className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("web.openExternal")}</TooltipContent>
        </Tooltip>
      </form>

      {/* Content */}
      {url ? (
        <iframe
          key={reloadTick}
          data-slot="web-tab-iframe"
          src={url}
          title={hostLabel(url)}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          className="min-h-0 flex-1 rounded-[16px] border border-[var(--ring-subtle)] bg-white"
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-[18px] bg-[var(--bg-subtle)]/60 p-6 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-sheet)] shadow-[var(--shadow-tab)]">
            <Globe className="size-5 text-[var(--accent)]" />
          </div>
          <div className="space-y-1">
            <p className="text-[13px]/[20px] font-semibold text-[var(--ink-primary)]">
              {t("web.emptyTitle")}
            </p>
            <p className="text-[12px]/[16px] text-[var(--ink-tertiary)]">
              {t("web.emptyDesc")}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => commitUrl("http://localhost:5173")}
              className="cursor-pointer rounded-full bg-[var(--bg-sheet)] px-3 py-1 text-[12px]/[16px] font-medium text-[var(--ink-primary)] shadow-[var(--shadow-tab)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              localhost:5173
            </button>
            <button
              type="button"
              onClick={() => commitUrl("https://example.com")}
              className="cursor-pointer rounded-full bg-[var(--bg-sheet)] px-3 py-1 text-[12px]/[16px] font-medium text-[var(--ink-primary)] shadow-[var(--shadow-tab)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              example.com
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
