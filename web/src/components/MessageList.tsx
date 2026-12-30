import * as React from "react";
import { ArrowRight, Sparkles } from "lucide-react";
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
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type {
  ChatMessage,
  HelperProposal,
  PalAdoptProposal,
} from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

interface MessageListProps {
  messages: ChatMessage[];
  streamingText?: string;
  compact?: boolean;
  palId?: string;
  emptyHint?: string;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function MessageList({
  messages,
  streamingText,
  compact = false,
  palId,
  emptyHint = "发条消息开始对话",
}: MessageListProps) {
  const approvals = useAppStore((s) => s.approvals);
  const questions = useAppStore((s) => s.questions);
  const pendingItems = useAppStore((s) => s.pendingItems);
  const bottomRef = React.useRef<HTMLDivElement>(null);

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

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, streamingText, pendingApprovalCount, pendingQuestionCount]);

  if (
    messages.length === 0 &&
    !streamingText &&
    palApprovals.length === 0 &&
    palQuestions.length === 0
  ) {
    return (
      <div className="flex h-full items-center justify-center text-[13px] text-[var(--ink-tertiary)]">
        {emptyHint}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "mx-auto flex w-full flex-col",
        compact ? "gap-3 px-4 pt-[52px] pb-[68px]" : "max-w-[740px] gap-4 px-6 pt-6 pb-20",
      )}
    >
      {messages.map((msg) => {
        if (msg.kind === "notice") {
          return (
            <div key={msg.id} className="flex justify-center">
              <Badge
                variant="secondary"
                className="px-3 py-1 font-normal text-[var(--ink-tertiary)]"
              >
                {msg.text}
              </Badge>
            </div>
          );
        }

        if (msg.kind === "helper" && msg.proposal) {
          return (
            <HelperProposalCard
              key={msg.id}
              proposal={msg.proposal as HelperProposal}
              text={msg.text}
              compact={compact}
            />
          );
        }

        if (msg.kind === "pal_adopt" && msg.proposal) {
          return (
            <PalAdoptCard
              key={msg.id}
              proposal={msg.proposal as PalAdoptProposal}
              compact={compact}
            />
          );
        }

        if (msg.kind === "pending" && msg.pendingId) {
          const item = pendingItems.find((i) => i.id === msg.pendingId);
          if (!item) return null;
          return <GenericPendingCard key={msg.id} item={item} compact={compact} />;
        }

        if (msg.kind === "approval" && msg.approvalId) {
          const apr = approvals.find((a) => a.id === msg.approvalId);
          if (!apr) return null;
          return <ApprovalCard key={msg.id} approval={apr} compact={compact} />;
        }

        if (msg.kind === "question" && msg.questionId) {
          const q = questions.find((x) => x.id === msg.questionId);
          if (!q) return null;
          return <QuestionCard key={msg.id} question={q} compact={compact} />;
        }

        if (msg.kind === "task" && msg.taskId) {
          return (
            <div key={msg.id} className="flex flex-col items-start gap-1.5">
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
              <span className="px-1 text-[11px] tabular-nums text-[var(--ink-tertiary)]">
                {formatTime(msg.ts)}
              </span>
            </div>
          );
        }

        if (msg.card) {
          return (
            <Card key={msg.id} className="gap-2 rounded-[18px] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent)]">
                  <Sparkles className="h-3.5 w-3.5" />
                  {msg.card.title}
                </span>
                <span className="text-[11px] tabular-nums text-[var(--ink-tertiary)]">
                  {formatTime(msg.ts)}
                </span>
              </div>
              <MarkdownContent text={msg.text} compact={compact} palId={palId} />
            </Card>
          );
        }

        const isUser = msg.role === "user" && !msg.from;
        const isPeer = Boolean(msg.from);

        if (isUser) {
          return (
            <div key={msg.id} className="flex flex-col items-end gap-1">
              <div
                className={cn(
                  "max-w-[82%] rounded-[var(--r-bubble)] bg-[var(--bg-bubble-user)] text-[var(--ink-primary)]",
                  compact ? "px-3 py-2" : "px-4 py-2.5",
                )}
              >
                <MarkdownContent text={msg.text} compact={compact} palId={palId} />
              </div>
              <span className="px-1 text-[11px] tabular-nums text-[var(--ink-tertiary)]">
                {formatTime(msg.ts)}
              </span>
            </div>
          );
        }

        return (
          <div key={msg.id} className="flex flex-col items-start gap-1">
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
            <span className="px-1 text-[11px] tabular-nums text-[var(--ink-tertiary)]">
              {formatTime(msg.ts)}
            </span>
          </div>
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
    </div>
  );
}
