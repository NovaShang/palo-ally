import * as React from "react";
import {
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
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type {
  Approval,
  ChatMessage,
  HelperProposal,
  PalAdoptProposal,
  PendingItem,
  Question,
} from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

interface MessageListProps {
  convKey: string;
  messages: ChatMessage[];
  streamingText?: string;
  compact?: boolean;
  palId?: string;
  emptyHint?: string;
  contentRef?: React.Ref<HTMLDivElement>;
  hasMoreHistory?: boolean;
  loadingHistory?: boolean;
  onLoadOlder?: () => void;
}

const GROUP_DIVIDER_GAP_MS = 15 * 60_000;
const SAME_ROLE_HIDE_TIME_MS = 3 * 60_000;
const INITIAL_VISIBLE = 60;
const VISIBLE_STEP = 60;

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

function formatDividerLabel(ts: number, lang: "zh" | "en"): string {
  const now = Date.now();
  const time = formatTime(ts);
  if (sameDay(ts, now)) return lang === "en" ? `Today ${time}` : `今天 ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (sameDay(ts, yesterday.getTime())) return lang === "en" ? `Yesterday ${time}` : `昨天 ${time}`;
  const d = new Date(ts);
  return lang === "en"
    ? `${d.getMonth() + 1}/${d.getDate()} ${time}`
    : `${d.getMonth() + 1}月${d.getDate()}日 ${time}`;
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

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node) {
    const style = window.getComputedStyle(node);
    if (
      style.overflowY === "auto" ||
      style.overflowY === "scroll" ||
      node.hasAttribute("data-stick-scroller")
    ) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

const MessageHoverActions = React.memo(function MessageHoverActions({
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
  const { t } = useI18n();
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
        aria-label={t("chat.copyMsg")}
        title={t("chat.copyMsg")}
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
        aria-label={t("chat.replyMsg")}
        title={t("chat.replyMsg")}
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
          aria-label={t("chat.rewindMsg")}
          title={t("chat.rewindMsg")}
          onClick={() => setRewindTarget(convKey, msg)}
          className="h-5 w-5 text-[var(--ink-tertiary)] hover:text-[var(--accent)]"
        >
          <RotateCcw className="size-3" />
        </Button>
      )}
    </div>
  );
});

interface MessageRowProps {
  msg: ChatMessage;
  convKey: string;
  compact: boolean;
  palId?: string;
  showDivider: boolean;
  hideCompactTime: boolean;
  isDimmed: boolean;
  isHighlighted: boolean;
  pendingItem?: PendingItem;
  approval?: Approval;
  question?: Question;
  onReplyJump: (messageId: string) => void;
}

const MessageRow = React.memo(function MessageRow({
  msg,
  convKey,
  compact,
  palId,
  showDivider,
  hideCompactTime,
  isDimmed,
  isHighlighted,
  pendingItem,
  approval,
  question,
  onReplyJump,
}: MessageRowProps) {
  const { lang, t } = useI18n();
  const divider = showDivider ? (
    <div className="flex justify-center py-1">
      <span className="rounded-full bg-[var(--bg-subtle)]/75 px-2.5 py-0.5 text-[11px]/[16px] tabular-nums text-[var(--ink-tertiary)]">
        {formatDividerLabel(msg.ts, lang)}
      </span>
    </div>
  ) : null;

  const wrapRow = (content: React.ReactNode) => (
    <>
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
    </>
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
    if (!pendingItem) return null;
    return wrapRow(<GenericPendingCard item={pendingItem} compact={compact} />);
  }

  if (msg.kind === "approval" && msg.approvalId) {
    if (!approval) return null;
    return wrapRow(<ApprovalCard approval={approval} compact={compact} />);
  }

  if (msg.kind === "question" && msg.questionId) {
    if (!question) return null;
    return wrapRow(<QuestionCard question={question} compact={compact} />);
  }

  if (msg.kind === "task" && msg.taskId) {
    return wrapRow(
      <div className="group/msg flex flex-col items-start gap-1.5">
        <div className="w-full max-w-[92%] space-y-1.5 text-[var(--ink-primary)]">
          {msg.text && (
            <MarkdownContent text={msg.text} compact={compact} palId={palId} />
          )}
          <ToolStepsBlock taskId={msg.taskId} />
        </div>
        <div className="flex items-center gap-2 px-1">
          <span className="text-[11px]/[16px] tabular-nums text-[var(--ink-tertiary)]">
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
          <span className="inline-flex items-center gap-1.5 text-[12px]/[18px] font-semibold text-[var(--accent)]">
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
            <span className="text-[11px]/[16px] tabular-nums text-[var(--ink-tertiary)]">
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
      onClick={() => onReplyJump(msg.replyTo!.messageId)}
      className="inline-flex max-w-[82%] cursor-pointer items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-[11px]/[16px] text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-secondary)]"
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
              "text-[11px]/[16px] tabular-nums text-[var(--ink-tertiary)] transition-opacity",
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
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px]/[16px] font-medium text-[var(--accent)]">
              <Sparkles className="size-3 shrink-0" />
              {msg.from.toLowerCase() === "palo"
                ? t("chat.fromPalo")
                : t("chat.fromPeer", { name: msg.from })}
            </span>
          )}
          {msg.forwardedTo && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px]/[16px] font-medium text-[var(--ink-secondary)]">
              <ArrowRight className="size-3 shrink-0 text-[var(--ink-tertiary)]" />
              {t("chat.forwardedTo", { name: msg.forwardedTo })}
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
          isPeer && "rounded-[16px] bg-[var(--bg-subtle)] px-3.5 py-2.5",
        )}
      >
        <MarkdownContent text={msg.text} compact={compact} palId={palId} />
      </div>
      <div className="flex items-center gap-2 px-1">
        <span
          className={cn(
            "text-[11px]/[16px] tabular-nums text-[var(--ink-tertiary)] transition-opacity",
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
});

export function MessageList({
  convKey,
  messages,
  streamingText,
  compact = false,
  palId,
  emptyHint = "发条消息开始对话",
  contentRef,
  hasMoreHistory = false,
  loadingHistory = false,
  onLoadOlder,
}: MessageListProps) {
  const { t } = useI18n();
  const approvals = useAppStore((s) => s.approvals);
  const questions = useAppStore((s) => s.questions);
  const pendingItems = useAppStore((s) => s.pendingItems);
  const rewindTarget = useAppStore((s) => s.rewindTargets[convKey] ?? null);
  const highlightedMessageId = useAppStore((s) => s.highlightedMessageId);
  const jumpToMessage = useAppStore((s) => s.jumpToMessage);

  const innerRef = React.useRef<HTMLDivElement>(null);
  const setCombinedRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      innerRef.current = node;
      if (typeof contentRef === "function") contentRef(node);
      else if (contentRef && "current" in contentRef) {
        (contentRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
      }
    },
    [contentRef],
  );

  // Progressive windowing per conversation to keep long threads snappy
  const [limitState, setLimitState] = React.useState<{
    convKey: string;
    limit: number;
  }>({ convKey, limit: INITIAL_VISIBLE });
  const visibleLimit =
    limitState.convKey === convKey ? limitState.limit : INITIAL_VISIBLE;

  const expandAnchorRef = React.useRef<{
    scroller: HTMLElement;
    prevScrollHeight: number;
  } | null>(null);

  React.useLayoutEffect(() => {
    const anchor = expandAnchorRef.current;
    if (!anchor) return;
    expandAnchorRef.current = null;
    const diff = anchor.scroller.scrollHeight - anchor.prevScrollHeight;
    if (diff > 0) {
      anchor.scroller.scrollTop += diff;
    }
  }, [visibleLimit]);

  // Ensure highlighted search target is always inside the rendered window
  React.useEffect(() => {
    if (!highlightedMessageId) return;
    const idx = messages.findIndex((m) => m.id === highlightedMessageId);
    if (idx === -1) return;
    const needed = messages.length - idx;
    if (needed > visibleLimit) {
      setLimitState({ convKey, limit: Math.max(needed, visibleLimit + VISIBLE_STEP) });
    }
  }, [convKey, highlightedMessageId, messages, visibleLimit]);

  const hiddenLocalCount = Math.max(0, messages.length - visibleLimit);
  const visibleMessages =
    hiddenLocalCount > 0 ? messages.slice(hiddenLocalCount) : messages;

  const handleExpandLocal = () => {
    const scroller = findScrollParent(innerRef.current);
    if (scroller) {
      expandAnchorRef.current = {
        scroller,
        prevScrollHeight: scroller.scrollHeight,
      };
    }
    setLimitState({ convKey, limit: visibleLimit + VISIBLE_STEP });
  };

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

  const approvalById = React.useMemo(() => {
    const map = new Map<string, Approval>();
    for (const a of approvals) map.set(a.id, a);
    return map;
  }, [approvals]);

  const questionById = React.useMemo(() => {
    const map = new Map<string, Question>();
    for (const q of questions) map.set(q.id, q);
    return map;
  }, [questions]);

  const pendingById = React.useMemo(() => {
    const map = new Map<string, PendingItem>();
    for (const p of pendingItems) map.set(p.id, p);
    return map;
  }, [pendingItems]);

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

  const messagesRef = React.useRef(messages);
  messagesRef.current = messages;
  const handleReplyJump = React.useCallback(
    (messageId: string) => {
      const found = messagesRef.current.find((m) => m.id === messageId);
      if (found) void jumpToMessage(found, palId);
    },
    [jumpToMessage, palId],
  );

  // Scroll to highlighted message (e.g. from search jump)
  React.useEffect(() => {
    if (!highlightedMessageId || !innerRef.current) return;
    const el = innerRef.current.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(highlightedMessageId)}"]`,
    );
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightedMessageId, visibleMessages.length]);

  if (
    messages.length === 0 &&
    !streamingText &&
    palApprovals.length === 0 &&
    palQuestions.length === 0
  ) {
    return (
      <div
        ref={setCombinedRef}
        className="flex h-full items-center justify-center text-[13px]/[20px] text-[var(--ink-tertiary)]"
      >
        {emptyHint}
      </div>
    );
  }

  return (
    <div
      ref={setCombinedRef}
      className={cn(
        "mx-auto flex w-full flex-col",
        compact
          ? "gap-3 px-4 pt-[52px] pb-[76px]"
          : "max-w-[740px] gap-4 px-6 pt-6 pb-28",
      )}
    >
      {/* Progressive local history expansion */}
      {hiddenLocalCount > 0 ? (
        <div className="flex justify-center pb-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-slot="expand-local-history-btn"
            onClick={handleExpandLocal}
            className="gap-1.5 bg-[var(--bg-subtle)]/80 px-3 text-[12px]/[16px] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]"
          >
            {t("chat.expandLocalHistory", { n: hiddenLocalCount })}
          </Button>
        </div>
      ) : (
        hasMoreHistory &&
        onLoadOlder && (
          <div className="flex justify-center pb-1">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-slot="load-older-btn"
              disabled={loadingHistory}
              onClick={onLoadOlder}
              className="gap-1.5 bg-[var(--bg-subtle)]/80 px-3 text-[12px]/[16px] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]"
            >
              {loadingHistory && <Loader2 className="size-3 animate-spin" />}
              {loadingHistory ? t("chat.loadingOlder") : t("chat.loadOlder")}
            </Button>
          </div>
        )
      )}

      {visibleMessages.map((msg, idx) => {
        const prev = idx > 0 ? visibleMessages[idx - 1] : undefined;
        const showDivider =
          !prev ||
          !sameDay(prev.ts, msg.ts) ||
          msg.ts - prev.ts > GROUP_DIVIDER_GAP_MS;
        const hideCompactTime = Boolean(
          !showDivider &&
            prev &&
            prev.role === msg.role &&
            !prev.card &&
            !msg.card &&
            msg.ts - prev.ts < SAME_ROLE_HIDE_TIME_MS,
        );
        const isDimmed = Boolean(rewindTarget && msg.seq >= rewindTarget.seq);
        const isHighlighted = highlightedMessageId === msg.id;

        return (
          <MessageRow
            key={msg.id}
            msg={msg}
            convKey={convKey}
            compact={compact}
            palId={palId}
            showDivider={showDivider}
            hideCompactTime={hideCompactTime}
            isDimmed={isDimmed}
            isHighlighted={isHighlighted}
            pendingItem={msg.pendingId ? pendingById.get(msg.pendingId) : undefined}
            approval={msg.approvalId ? approvalById.get(msg.approvalId) : undefined}
            question={msg.questionId ? questionById.get(msg.questionId) : undefined}
            onReplyJump={handleReplyJump}
          />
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
    </div>
  );
}
