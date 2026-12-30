import * as React from "react";
import {
  ArrowDown,
  ArrowRight,
  Check,
  Copy,
  CornerUpLeft,
  Loader2,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { MessageAttachments } from "@/components/chat/AttachmentViews";
import { MarkdownContent } from "@/components/chat/MarkdownContent";
import {
  ApprovalCard,
  GenericPendingCard,
  HelperProposalCard,
  PalAdoptCard,
  QuestionCard,
} from "@/components/chat/PendingCard";
import { ToolStepsBlock } from "@/components/chat/ToolStepsBlock";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type {
  ChatMessage,
  HelperProposal,
  PalAdoptProposal,
} from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

interface MessageListProps {
  convKey: string;
  messages: ChatMessage[];
  streamingText?: string;
  compact?: boolean;
  palId?: string;
  emptyHint?: string;
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
  hasMoreHistory?: boolean;
  loadingHistory?: boolean;
  onLoadOlder?: () => void;
  onShowScrollBottomChange?: (show: boolean) => void;
}

const GROUP_DIVIDER_GAP_MS = 15 * 60_000;
const SAME_ROLE_HIDE_TIME_MS = 3 * 60_000;

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function sameDay(a: number, b: number): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

function formatDividerLabel(ts: number): string {
  const now = Date.now();
  const time = formatTime(ts);
  if (sameDay(ts, now)) return `今天 ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (sameDay(ts, yesterday.getTime())) return `昨天 ${time}`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${time}`;
}

function canRewindMessage(msg: ChatMessage, palId?: string): boolean {
  if (msg.role !== "user" || msg.kind !== "text" || msg.seq <= 0) return false;
  if (!msg.text.trim()) return false;
  if (palId) {
    return !msg.from && msg.channel !== "system";
  }
  return !msg.pal && !msg.from;
}

function makeExcerpt(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 72 ? `${clean.slice(0, 72)}…` : clean;
}

function MessageHoverActions({
  msg,
  convKey,
  palId,
  align,
}: {
  msg: ChatMessage;
  convKey: string;
  palId?: string;
  align: "start" | "end";
}) {
  const setReplyDraft = useAppStore((s) => s.setReplyDraft);
  const setRewindTarget = useAppStore((s) => s.setRewindTarget);
  const [copied, setCopied] = React.useState(false);

  const rewindable = canRewindMessage(msg, palId);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(msg.text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  const handleReply = () => {
    setReplyDraft(convKey, {
      messageId: msg.id,
      excerpt: makeExcerpt(msg.text || "[附件]"),
    });
  };

  return (
    <div
      data-slot="message-actions"
      className={cn(
        "flex items-center gap-0.5 rounded-full bg-[var(--bg-sheet)] px-1 py-0.5 shadow-[var(--shadow-tab)] ring-1 ring-[var(--ring-subtle)] opacity-0 transition-opacity duration-150 group-hover/msg:opacity-100 focus-within:opacity-100",
        align === "end" ? "self-end" : "self-start",
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label="复制消息"
        title="复制"
        onClick={handleCopy}
        className="h-5 w-5 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
      >
        {copied ? (
          <Check className="size-3 text-[var(--status-done)]" />
        ) : (
          <Copy className="size-3" />
        )}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label="引用回复"
        title="引用回复"
        onClick={handleReply}
        className="h-5 w-5 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
      >
        <CornerUpLeft className="size-3" />
      </Button>
      {rewindable && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="回到这里重来"
          title="回到这里重来"
          onClick={() => setRewindTarget(convKey, msg)}
          className="h-5 w-5 text-[var(--ink-tertiary)] hover:text-[var(--accent)]"
        >
          <RotateCcw className="size-3" />
        </Button>
      )}
    </div>
  );
}

export function MessageList({
  convKey,
  messages,
  streamingText,
  compact = false,
  palId,
  emptyHint = "发条消息开始对话",
  scrollContainerRef,
  hasMoreHistory = false,
  loadingHistory = false,
  onLoadOlder,
  onShowScrollBottomChange,
}: MessageListProps) {
  const approvals = useAppStore((s) => s.approvals);
  const questions = useAppStore((s) => s.questions);
  const pendingItems = useAppStore((s) => s.pendingItems);
  const rewindTarget = useAppStore((s) => s.rewindTargets[convKey] ?? null);
  const highlightedMessageId = useAppStore((s) => s.highlightedMessageId);
  const jumpToMessage = useAppStore((s) => s.jumpToMessage);

  const rootRef = React.useRef<HTMLDivElement>(null);
  const bottomRef = React.useRef<HTMLDivElement>(null);
  const [showScrollBottom, setShowScrollBottom] = React.useState(false);

  // Preserve scroll position when prepending older history messages
  const prevScrollMetaRef = React.useRef<{
    firstId: string | null;
    lastId: string | null;
    scrollHeight: number;
    count: number;
  }>({ firstId: null, lastId: null, scrollHeight: 0, count: 0 });

  const inlineApprovalIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const m of messages) {
      if (m.kind === "approval" && m.approvalId) ids.add(m.approvalId);
    }
    return ids;
  }, [messages]);

  const inlineQuestionIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const m of messages) {
      if (m.kind === "question" && m.questionId) ids.add(m.questionId);
    }
    return ids;
  }, [messages]);

  const palApprovals = React.useMemo(
    () =>
      approvals.filter((a) => {
        if (inlineApprovalIds.has(a.id)) return false;
        return palId
          ? a.source?.id === palId
          : !a.source || a.source.kind === "session";
      }),
    [approvals, inlineApprovalIds, palId],
  );

  const palQuestions = React.useMemo(
    () =>
      questions.filter((q) => {
        if (inlineQuestionIds.has(q.id)) return false;
        return palId
          ? q.source?.id === palId
          : !q.source || q.source.kind === "session";
      }),
    [questions, inlineQuestionIds, palId],
  );

  const pendingApprovalCount = React.useMemo(
    () => palApprovals.filter((a) => a.status === "pending").length,
    [palApprovals],
  );

  const pendingQuestionCount = React.useMemo(
    () => palQuestions.filter((q) => q.status === "pending").length,
    [palQuestions],
  );

  const getScroller = React.useCallback((): HTMLElement | null => {
    if (scrollContainerRef?.current) return scrollContainerRef.current;
    return rootRef.current?.parentElement ?? null;
  }, [scrollContainerRef]);

  // Preserve viewport when older messages prepend; auto-scroll when new message appends
  React.useLayoutEffect(() => {
    const scroller = getScroller();
    const firstId = messages[0]?.id ?? null;
    const lastId = messages[messages.length - 1]?.id ?? null;
    const prev = prevScrollMetaRef.current;

    if (scroller && prev.count > 0 && messages.length > prev.count) {
      const prepended = firstId !== prev.firstId && lastId === prev.lastId;
      if (prepended) {
        const delta = scroller.scrollHeight - prev.scrollHeight;
        if (delta > 0) scroller.scrollTop += delta;
      } else if (!highlightedMessageId) {
        bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      }
    }

    prevScrollMetaRef.current = {
      firstId,
      lastId,
      scrollHeight: scroller?.scrollHeight ?? 0,
      count: messages.length,
    };
  }, [getScroller, highlightedMessageId, messages]);

  React.useEffect(() => {
    if (streamingText || pendingApprovalCount > 0 || pendingQuestionCount > 0) {
      if (!showScrollBottom && !highlightedMessageId) {
        bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      }
    }
  }, [
    highlightedMessageId,
    pendingApprovalCount,
    pendingQuestionCount,
    showScrollBottom,
    streamingText,
  ]);

  // Scroll to highlighted message (e.g. from search jump)
  React.useEffect(() => {
    if (!highlightedMessageId || !rootRef.current) return;
    const el = rootRef.current.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(highlightedMessageId)}"]`,
    );
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightedMessageId, messages.length]);

  // Track scroll distance from bottom & auto-load older history near top
  React.useEffect(() => {
    const scroller = getScroller();
    if (!scroller) return;
    let lastShow: boolean | null = null;
    const onScroll = () => {
      const dist = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      const nextShow = dist > 140;
      if (nextShow !== lastShow) {
        lastShow = nextShow;
        setShowScrollBottom(nextShow);
        onShowScrollBottomChange?.(nextShow);
      }
      if (
        scroller.scrollTop < 48 &&
        hasMoreHistory &&
        !loadingHistory &&
        onLoadOlder
      ) {
        onLoadOlder();
      }
    };
    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      onShowScrollBottomChange?.(false);
    };
  }, [
    getScroller,
    hasMoreHistory,
    loadingHistory,
    onLoadOlder,
    onShowScrollBottomChange,
  ]);

  const scrollToBottom = () => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  };

  if (
    messages.length === 0 &&
    !streamingText &&
    palApprovals.length === 0 &&
    palQuestions.length === 0
  ) {
    return (
      <div
        ref={rootRef}
        className="flex h-full items-center justify-center text-[13px] text-[var(--ink-tertiary)]"
      >
        {emptyHint}
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className={cn(
        "mx-auto flex w-full flex-col",
        compact
          ? "gap-3 px-4 pt-[52px] pb-[76px]"
          : "max-w-[740px] gap-4 px-6 pt-6 pb-28",
      )}
    >
      {/* Older history trigger */}
      {hasMoreHistory && onLoadOlder && (
        <div className="flex justify-center pb-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-slot="load-older-btn"
            disabled={loadingHistory}
            onClick={onLoadOlder}
            className="gap-1.5 bg-[var(--bg-subtle)]/80 px-3 text-[11.5px] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]"
          >
            {loadingHistory && <Loader2 className="size-3 animate-spin" />}
            {loadingHistory ? "正在加载…" : "加载更早的消息"}
          </Button>
        </div>
      )}

      {messages.map((msg, idx) => {
        const prev = idx > 0 ? messages[idx - 1] : undefined;
        const showDivider =
          !prev ||
          !sameDay(prev.ts, msg.ts) ||
          msg.ts - prev.ts > GROUP_DIVIDER_GAP_MS;
        const hideCompactTime =
          !showDivider &&
          prev &&
          prev.role === msg.role &&
          !prev.card &&
          !msg.card &&
          msg.ts - prev.ts < SAME_ROLE_HIDE_TIME_MS;

        const isDimmed = Boolean(rewindTarget && msg.seq >= rewindTarget.seq);
        const isHighlighted = highlightedMessageId === msg.id;

        const divider = showDivider ? (
          <div className="flex justify-center py-1">
            <span className="rounded-full bg-[var(--bg-subtle)]/75 px-2.5 py-0.5 text-[10.5px] tabular-nums text-[var(--ink-tertiary)]">
              {formatDividerLabel(msg.ts)}
            </span>
          </div>
        ) : null;

        const wrapRow = (content: React.ReactNode) => (
          <React.Fragment key={msg.id}>
            {divider}
            <div
              data-message-id={msg.id}
              className={cn(
                "rounded-[18px] transition-[opacity,box-shadow,background-color] duration-200",
                isDimmed && "opacity-35",
                isHighlighted &&
                  "bg-[var(--accent-soft)]/55 ring-2 ring-[var(--accent)]/45 p-1.5 -m-1.5",
              )}
            >
              {content}
            </div>
          </React.Fragment>
        );

        if (msg.kind === "notice") {
          return wrapRow(
            <div className="flex justify-center">
              <Badge
                variant="secondary"
                className="px-3 py-1 font-normal text-[var(--ink-tertiary)]"
              >
                {msg.text}
              </Badge>
            </div>,
          );
        }

        if (msg.kind === "helper" && msg.proposal) {
          return wrapRow(
            <HelperProposalCard
              proposal={msg.proposal as HelperProposal}
              text={msg.text}
              compact={compact}
            />,
          );
        }

        if (msg.kind === "pal_adopt" && msg.proposal) {
          return wrapRow(
            <PalAdoptCard
              proposal={msg.proposal as PalAdoptProposal}
              compact={compact}
            />,
          );
        }

        if (msg.kind === "pending" && msg.pendingId) {
          const item = pendingItems.find((i) => i.id === msg.pendingId);
          if (!item) return null;
          return wrapRow(<GenericPendingCard item={item} compact={compact} />);
        }

        if (msg.kind === "approval" && msg.approvalId) {
          const apr = approvals.find((a) => a.id === msg.approvalId);
          if (!apr) return null;
          return wrapRow(<ApprovalCard approval={apr} compact={compact} />);
        }

        if (msg.kind === "question" && msg.questionId) {
          const q = questions.find((x) => x.id === msg.questionId);
          if (!q) return null;
          return wrapRow(<QuestionCard question={q} compact={compact} />);
        }

        if (msg.kind === "task" && msg.taskId) {
          return wrapRow(
            <div className="group/msg flex flex-col items-start gap-1.5">
              <div className="w-full max-w-[92%] space-y-1.5 text-[var(--ink-primary)]">
                {msg.text && (
                  <MarkdownContent
                    text={msg.text}
                    compact={compact}
                    palId={palId}
                  />
                )}
                <ToolStepsBlock taskId={msg.taskId} />
              </div>
              <div className="flex items-center gap-2 px-1">
                <span className="text-[11px] tabular-nums text-[var(--ink-tertiary)]">
                  {formatTime(msg.ts)}
                </span>
                <MessageHoverActions
                  msg={msg}
                  convKey={convKey}
                  palId={palId}
                  align="start"
                />
              </div>
            </div>,
          );
        }

        if (msg.card) {
          return wrapRow(
            <Card className="group/msg gap-2 rounded-[18px] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent)]">
                  <Sparkles className="h-3.5 w-3.5" />
                  {msg.card.title}
                </span>
                <div className="flex items-center gap-2">
                  <MessageHoverActions
                    msg={msg}
                    convKey={convKey}
                    palId={palId}
                    align="end"
                  />
                  <span className="text-[11px] tabular-nums text-[var(--ink-tertiary)]">
                    {formatTime(msg.ts)}
                  </span>
                </div>
              </div>
              <MarkdownContent text={msg.text} compact={compact} palId={palId} />
            </Card>,
          );
        }

        const isUser = msg.role === "user" && !msg.from;
        const isPeer = Boolean(msg.from);

        const replyQuote = msg.replyTo ? (
          <button
            type="button"
            onClick={() => {
              const found = messages.find((m) => m.id === msg.replyTo?.messageId);
              if (found) void jumpToMessage(found, palId);
            }}
            className="inline-flex max-w-[82%] cursor-pointer items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px] text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-secondary)]"
          >
            <CornerUpLeft className="size-3 shrink-0" />
            <span className="truncate">{msg.replyTo.excerpt}</span>
          </button>
        ) : null;

        if (isUser) {
          return wrapRow(
            <div className="group/msg flex flex-col items-end gap-1">
              {replyQuote}
              {msg.attachments && msg.attachments.length > 0 && (
                <MessageAttachments attachments={msg.attachments} align="end" />
              )}
              {msg.text && (
                <div
                  className={cn(
                    "max-w-[82%] rounded-[var(--r-bubble)] bg-[var(--bg-bubble-user)] text-[var(--ink-primary)]",
                    compact ? "px-3 py-2" : "px-4 py-2.5",
                  )}
                >
                  <MarkdownContent text={msg.text} compact={compact} palId={palId} />
                </div>
              )}
              <div className="flex items-center gap-2 px-1">
                <MessageHoverActions
                  msg={msg}
                  convKey={convKey}
                  palId={palId}
                  align="end"
                />
                <span
                  className={cn(
                    "text-[11px] tabular-nums text-[var(--ink-tertiary)] transition-opacity",
                    hideCompactTime && "opacity-0 group-hover/msg:opacity-100",
                  )}
                >
                  {formatTime(msg.ts)}
                </span>
              </div>
            </div>,
          );
        }

        return wrapRow(
          <div className="group/msg flex flex-col items-start gap-1">
            {(msg.from || msg.forwardedTo) && (
              <div className="flex flex-wrap items-center gap-1.5 px-1">
                {msg.from && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                    <Sparkles className="size-3 shrink-0" />
                    {msg.from.toLowerCase() === "palo"
                      ? "Palo 转来的"
                      : `来自 ${msg.from}`}
                  </span>
                )}
                {msg.forwardedTo && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                    <ArrowRight className="size-3 shrink-0 text-[var(--ink-tertiary)]" />
                    发给了 {msg.forwardedTo}
                  </span>
                )}
              </div>
            )}
            {replyQuote}
            {msg.attachments && msg.attachments.length > 0 && (
              <MessageAttachments attachments={msg.attachments} align="start" />
            )}
            {msg.toolSteps && msg.toolSteps.length > 0 && (
              <div className="w-full max-w-[92%]">
                <ToolStepsBlock steps={msg.toolSteps} />
              </div>
            )}
            <div
              className={cn(
                "w-full max-w-[92%] text-[var(--ink-primary)]",
                isPeer &&
                  "rounded-[16px] bg-[var(--bg-subtle)] px-3.5 py-2.5",
              )}
            >
              <MarkdownContent text={msg.text} compact={compact} palId={palId} />
            </div>
            <div className="flex items-center gap-2 px-1">
              <span
                className={cn(
                  "text-[11px] tabular-nums text-[var(--ink-tertiary)] transition-opacity",
                  hideCompactTime && "opacity-0 group-hover/msg:opacity-100",
                )}
              >
                {formatTime(msg.ts)}
              </span>
              <MessageHoverActions
                msg={msg}
                convKey={convKey}
                palId={palId}
                align="start"
              />
            </div>
          </div>,
        );
      })}

      {palApprovals.map((a) => (
        <ApprovalCard key={a.id} approval={a} compact={compact} />
      ))}

      {palQuestions.map((q) => (
        <QuestionCard key={q.id} question={q} compact={compact} />
      ))}

      {streamingText && (
        <div className="flex flex-col items-start gap-1">
          <div className="w-full max-w-[92%] text-[var(--ink-primary)]">
            <MarkdownContent text={streamingText} compact={compact} palId={palId} />
            <span className="ml-0.5 inline-block h-3.5 w-[2px] animate-pulse rounded-full bg-[var(--accent)] align-middle" />
          </div>
        </div>
      )}

      <div ref={bottomRef} />

      {/* Floating scroll-to-bottom capsule (fallback when parent doesn't manage bottom stack) */}
      {showScrollBottom && !onShowScrollBottomChange && (
        <div className="pointer-events-none absolute right-0 bottom-16 left-0 z-20 flex justify-center">
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-slot="scroll-to-bottom"
            onClick={scrollToBottom}
            className="pointer-events-auto gap-1 bg-[var(--bg-composer)] px-3 text-[11.5px] text-[var(--ink-primary)] shadow-[var(--shadow-popover)] ring-1 ring-[var(--ring-subtle)] hover:bg-[var(--bg-hover)]"
          >
            <ArrowDown className="size-3" />
            回到底部
          </Button>
        </div>
      )}
    </div>
  );
}
