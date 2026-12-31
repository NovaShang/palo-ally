import * as React from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";
import type { ChatMessage } from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

interface ChatSearchBarProps {
  palId?: string;
}

/**
 * Floating Soft Minimal capsule search bar for in-conversation search (⌘F).
 */
export function ChatSearchBar({ palId }: ChatSearchBarProps) {
  const searchConversation = useAppStore((s) => s.searchConversation);
  const jumpToMessage = useAppStore((s) => s.jumpToMessage);
  const setChatSearchOpen = useAppStore((s) => s.setChatSearchOpen);
  const { t } = useI18n();

  const [query, setQuery] = React.useState("");
  const [matches, setMatches] = React.useState<ChatMessage[]>([]);
  const [activeIdx, setActiveIdx] = React.useState(0);
  const [searching, setSearching] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    inputRef.current?.focus();
  }, []);

  React.useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setMatches([]);
      setActiveIdx(0);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      setSearching(true);
      void searchConversation(trimmed, palId)
        .then((res) => {
          if (!alive) return;
          setMatches(res);
          setActiveIdx(0);
          if (res.length > 0) {
            void jumpToMessage(res[0], palId);
          }
        })
        .finally(() => {
          if (alive) setSearching(false);
        });
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [jumpToMessage, palId, query, searchConversation]);

  const move = (delta: number) => {
    if (matches.length === 0) return;
    const next = (activeIdx + delta + matches.length) % matches.length;
    setActiveIdx(next);
    void jumpToMessage(matches[next], palId);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setChatSearchOpen(false);
    } else if (e.key === "Enter") {
      e.preventDefault();
      move(e.shiftKey ? -1 : 1);
    }
  };

  return (
    <div
      data-slot="chat-search-bar"
      className="pointer-events-auto flex w-full max-w-[380px] items-center gap-1.5 rounded-full bg-[var(--bg-composer)] py-1 pr-1.5 pl-3 shadow-[var(--shadow-popover)] ring-1 ring-[var(--ring-subtle)] animate-in fade-in-0 slide-in-from-top-1 duration-150"
    >
      <Search className="size-3.5 shrink-0 text-[var(--ink-tertiary)]" />
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={t("chat.searchPlaceholder")}
        className="h-7 min-w-0 flex-1 border-0 bg-transparent text-[13px]/[20px] text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] outline-none"
      />
      {query.trim() && (
        <span className="shrink-0 px-1 text-[11px]/[16px] tabular-nums text-[var(--ink-tertiary)]">
          {searching
            ? "…"
            : matches.length > 0
              ? `${activeIdx + 1} / ${matches.length}`
              : t("chat.searchNoResult")}
        </span>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={t("chat.searchPrev")}
        disabled={matches.length === 0}
        onClick={() => move(-1)}
        className="h-6 w-6 text-[var(--ink-secondary)]"
      >
        <ChevronUp className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={t("chat.searchNext")}
        disabled={matches.length === 0}
        onClick={() => move(1)}
        className="h-6 w-6 text-[var(--ink-secondary)]"
      >
        <ChevronDown className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={t("chat.searchClose")}
        onClick={() => setChatSearchOpen(false)}
        className="h-6 w-6 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
      >
        <X className="size-3.5" />
      </Button>
    </div>
  );
}
