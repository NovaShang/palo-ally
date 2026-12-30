import * as React from "react";
import { Check, Clock, Sparkles, Terminal, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type {
  Approval,
  ChatMessage,
  HelperProposal,
  Question,
} from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

interface MessageListProps {
  messages: ChatMessage[];
  streamingText?: string;
  compact?: boolean;
  palId?: string;
  emptyHint?: string;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded-[5px] bg-[var(--bg-code)] px-1.5 py-0.5 font-mono text-[0.9em] text-[var(--ink-primary)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[var(--ink-primary)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function RichText({ text, compact }: { text: string; compact?: boolean }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className={cn("space-y-2", compact ? "text-[13px] leading-[19px]" : "text-[14px] leading-[22px]")}>
      {blocks.map((block, bIdx) => {
        const lines = block.split("\n");
        const isList = lines.every((l) => /^[-*]\s+/.test(l.trim()));
        if (isList) {
          return (
            <ul key={bIdx} className="space-y-1 pl-4">
              {lines.map((line, lIdx) => (
                <li key={lIdx} className="list-disc text-[var(--ink-primary)] marker:text-[var(--ink-tertiary)]">
                  {renderInlineMarkdown(line.trim().replace(/^[-*]\s+/, ""))}
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={bIdx} className="whitespace-pre-wrap break-words">
            {renderInlineMarkdown(block)}
          </p>
        );
      })}
    </div>
  );
}

function WaitingApprovalCard({ approval }: { approval: Approval }) {
  const answerApproval = useAppStore((s) => s.answerApproval);
  return (
    <Card className="gap-2.5 rounded-[18px] p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] bg-[var(--status-warning-bg)] text-[var(--status-waiting)]">
            <Terminal className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
              {approval.title}
            </p>
            {approval.source && (
              <p className="text-[11px] text-[var(--ink-tertiary)]">
                来自 {approval.source.name} · 等你放行
              </p>
            )}
          </div>
        </div>
        <Badge variant="warning">等待确认</Badge>
      </div>

      <pre className="whitespace-pre-wrap break-words rounded-[12px] bg-[var(--bg-code)] px-3 py-2 font-mono text-[12px] leading-[18px] text-[var(--ink-primary)]">
        {approval.detail}
      </pre>

      {approval.reason && (
        <p className="text-[12px] text-[var(--ink-secondary)]">{approval.reason}</p>
      )}

      <div className="flex items-center gap-2">
        <Button size="sm" onClick={() => void answerApproval(approval.id, true)}>
          <Check className="size-3.5" />
          允许执行
        </Button>
        <Button
          size="sm"
          variant="secondary"
          className="bg-[var(--bg-hover)] hover:bg-[var(--bg-active)]"
          onClick={() => void answerApproval(approval.id, false)}
        >
          <X className="size-3.5" />
          拒绝
        </Button>
      </div>
    </Card>
  );
}

function WaitingQuestionCard({ question }: { question: Question }) {
  const answerQuestion = useAppStore((s) => s.answerQuestion);
  const item = question.items[0];
  if (!item) return null;

  return (
    <Card className="gap-2 rounded-[18px] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <Badge variant="warning">{item.header || "等你选择"}</Badge>
        {question.source && (
          <span className="text-[11px] text-[var(--ink-tertiary)]">
            {question.source.name}
          </span>
        )}
      </div>
      <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
        {item.question}
      </p>
      <div className="flex flex-wrap gap-2">
        {item.options.map((opt) => (
          <Button
            key={opt.label}
            size="sm"
            variant="secondary"
            className="h-auto flex-col items-start gap-0.5 rounded-[14px] bg-[var(--bg-hover)] px-3.5 py-2 text-left hover:bg-[var(--bg-active)]"
            onClick={() =>
              void answerQuestion(question.id, { [item.question]: opt.label })
            }
          >
            <span className="text-[12px] font-medium text-[var(--ink-primary)]">
              {opt.label}
            </span>
            {opt.description && (
              <span className="text-[11px] font-normal whitespace-normal text-[var(--ink-tertiary)]">
                {opt.description}
              </span>
            )}
          </Button>
        ))}
      </div>
    </Card>
  );
}

function HelperProposalCard({ message }: { message: ChatMessage }) {
  const decideHelper = useAppStore((s) => s.decideHelper);
  const proposal = message.proposal as HelperProposal | undefined;
  if (!proposal) return null;

  const isPending = proposal.status === "pending";

  return (
    <Card className="rounded-[18px] p-3.5">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent)]">
          <Sparkles className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-[var(--ink-primary)]">
            {message.text}
          </p>
          <p className="mt-1 text-[12px] text-[var(--ink-secondary)]">
            <span className="font-medium text-[var(--ink-primary)]">{proposal.name}</span>
            {" · "}
            {proposal.duty}
          </p>
          <p className="mt-1 truncate font-mono text-[11px] text-[var(--ink-tertiary)]">
            {proposal.cwd}
          </p>

          {isPending ? (
            <div className="mt-3 flex items-center gap-2">
              <Button size="sm" onClick={() => void decideHelper(proposal.id, "create")}>
                开吧
              </Button>
              <Button
                size="sm"
                variant="secondary"
                className="bg-[var(--bg-hover)] hover:bg-[var(--bg-active)]"
                onClick={() => void decideHelper(proposal.id, "discard")}
              >
                不用
              </Button>
            </div>
          ) : (
            <Badge variant="secondary" className="mt-2">
              <Clock className="size-3" />
              {proposal.status === "created" ? "已创建 agent" : "已忽略"}
            </Badge>
          )}
        </div>
      </div>
    </Card>
  );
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
  const bottomRef = React.useRef<HTMLDivElement>(null);

  const waitingApprovals = React.useMemo(
    () =>
      approvals.filter(
        (a) =>
          a.status === "pending" &&
          (palId ? a.source?.id === palId : false),
      ),
    [approvals, palId],
  );

  const waitingQuestions = React.useMemo(
    () =>
      questions.filter(
        (q) =>
          q.status === "pending" &&
          (palId ? q.source?.id === palId : false),
      ),
    [questions, palId],
  );

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, streamingText, waitingApprovals.length, waitingQuestions.length]);

  if (
    messages.length === 0 &&
    !streamingText &&
    waitingApprovals.length === 0 &&
    waitingQuestions.length === 0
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
              <Badge variant="secondary" className="px-3 py-1 font-normal text-[var(--ink-tertiary)]">
                {msg.text}
              </Badge>
            </div>
          );
        }

        if (msg.kind === "helper") {
          return <HelperProposalCard key={msg.id} message={msg} />;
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
              <RichText text={msg.text} compact={compact} />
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
                <RichText text={msg.text} compact={compact} />
              </div>
              <span className="px-1 text-[11px] tabular-nums text-[var(--ink-tertiary)]">
                {formatTime(msg.ts)}
              </span>
            </div>
          );
        }

        return (
          <div key={msg.id} className="flex flex-col items-start gap-1">
            {isPeer && (
              <span className="px-1 text-[11px] font-medium text-[var(--accent)]">
                来自 {msg.from}
              </span>
            )}
            <div
              className={cn(
                "w-full max-w-[92%] text-[var(--ink-primary)]",
                isPeer &&
                  "rounded-[16px] bg-[var(--bg-subtle)] px-3.5 py-2.5",
              )}
            >
              <RichText text={msg.text} compact={compact} />
            </div>
            <span className="px-1 text-[11px] tabular-nums text-[var(--ink-tertiary)]">
              {formatTime(msg.ts)}
            </span>
          </div>
        );
      })}

      {waitingApprovals.map((a) => (
        <WaitingApprovalCard key={a.id} approval={a} />
      ))}

      {waitingQuestions.map((q) => (
        <WaitingQuestionCard key={q.id} question={q} />
      ))}

      {streamingText && (
        <div className="flex flex-col items-start gap-1">
          <div className="w-full max-w-[92%] text-[var(--ink-primary)]">
            <RichText text={streamingText} compact={compact} />
            <span className="ml-0.5 inline-block h-3.5 w-[2px] animate-pulse rounded-full bg-[var(--accent)] align-middle" />
          </div>
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  );
}
