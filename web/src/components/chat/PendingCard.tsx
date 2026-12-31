import * as React from "react";
import {
  ArrowUp,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Circle,
  MessageSquarePlus,
  ShieldAlert,
  Square,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import type {
  Approval,
  HelperProposal,
  PalAdoptProposal,
  PendingItem,
  Question,
  QuestionItem,
} from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

function relativeAge(
  ts: number,
  t: (k: MessageKey, p?: Record<string, string | number>) => string,
): string {
  if (!ts) return "";
  const diff = Math.max(0, Date.now() - ts);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return t("pending.justNow");
  if (min < 60) return t("pending.minsAgo", { n: min });
  const hr = Math.floor(min / 60);
  if (hr < 24) return t("pending.hoursAgo", { n: hr });
  return t("pending.daysAgo", { n: Math.floor(hr / 24) });
}

function shortCwd(cwd: string): string {
  return cwd.replace(/^\/Users\/[^/]+/, "~");
}

interface PendingCardShellProps {
  who: string;
  blocking?: boolean;
  createdAt?: number;
  title: string;
  background?: string;
  compact?: boolean;
  error?: string | null;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}

/**
 * Shared Soft Minimal card shell mirroring native PendingCard.swift:
 * who · blocking · relative time, title, expandable background, content, capsule actions.
 */
export function PendingCardShell({
  who,
  blocking = false,
  createdAt,
  title,
  background,
  compact = false,
  error,
  children,
  actions,
}: PendingCardShellProps) {
  const { t } = useI18n();
  const [bgExpanded, setBgExpanded] = React.useState(false);
  const age = createdAt ? relativeAge(createdAt, t) : "";
  const headerParts = [who || "Palo"];
  if (blocking) headerParts.push(t("pending.blocking"));
  if (age) headerParts.push(age);

  const isLongBg = Boolean(background && background.length > 90);

  return (
    <div
      data-slot="pending-card"
      className={cn(
        "flex w-full flex-col rounded-[18px] bg-[var(--bg-subtle)]/90 ring-1 ring-[var(--ring-subtle)]",
        compact ? "gap-1.5 rounded-[16px] p-3" : "gap-2 p-3.5",
      )}
    >
      <div className="flex items-center gap-1.5 text-[12px]/[16px] text-[var(--ink-tertiary)]">
        <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-[var(--status-waiting)]" />
        <span className="truncate">{headerParts.join(" · ")}</span>
      </div>

      {title && (
        <p
          className={cn(
            "font-semibold text-[var(--ink-primary)]",
            compact ? "text-[13px] leading-[18px]" : "text-[14px] leading-[20px]",
          )}
        >
          {title}
        </p>
      )}

      {background && (
        <div className="text-[12px] leading-[18px] text-[var(--ink-secondary)]">
          <p className={cn(!bgExpanded && isLongBg && "line-clamp-3", "whitespace-pre-wrap")}>
            {background}
          </p>
          {isLongBg && (
            <button
              type="button"
              onClick={() => setBgExpanded((v) => !v)}
              className="mt-0.5 inline-flex cursor-pointer items-center gap-0.5 text-[11px]/[16px] text-[var(--ink-tertiary)] hover:text-[var(--ink-secondary)]"
            >
              {bgExpanded ? (
                <>
                  {t("pending.collapse")} <ChevronUp className="size-3" />
                </>
              ) : (
                <>
                  {t("pending.expand")} <ChevronDown className="size-3" />
                </>
              )}
            </button>
          )}
        </div>
      )}

      {children}

      {actions && <div className="mt-1 flex flex-col gap-1.5">{actions}</div>}

      {error && (
        <p className="text-[12px]/[16px] text-[var(--status-danger)]">{error}</p>
      )}
    </div>
  );
}

interface PendingFoldedLineProps {
  text: string;
  done?: boolean;
  action?: { label: string; onClick: () => void };
  detail?: React.ReactNode;
}

/**
 * Folded single-line summary once a pending/approval/question/proposal card is settled.
 */
export function PendingFoldedLine({
  text,
  done = true,
  action,
  detail,
}: PendingFoldedLineProps) {
  const [expanded, setExpanded] = React.useState(false);

  return (
    <div
      data-slot="pending-folded-line"
      className="flex flex-col gap-1.5 py-0.5 text-[12px]/[18px] text-[var(--ink-tertiary)]"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => detail && setExpanded((v) => !v)}
          className={cn(
            "inline-flex min-w-0 items-center gap-1.5 text-left",
            detail && "cursor-pointer hover:text-[var(--ink-secondary)]",
          )}
        >
          {done ? (
            <Check className="size-3.5 shrink-0 text-[var(--status-done)]" />
          ) : (
            <Undo2 className="size-3 shrink-0 text-[var(--ink-tertiary)]" />
          )}
          <span className={cn(!expanded && "truncate")}>{text}</span>
          {detail &&
            (expanded ? (
              <ChevronUp className="size-3 shrink-0 opacity-70" />
            ) : (
              <ChevronDown className="size-3 shrink-0 opacity-70" />
            ))}
        </button>
        {action && (
          <>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={action.onClick}
              className="shrink-0 cursor-pointer underline underline-offset-2 transition-colors hover:text-[var(--accent)]"
            >
              {action.label}
            </button>
          </>
        )}
      </div>

      {expanded && detail && (
        <div className="rounded-[12px] bg-[var(--bg-subtle)]/70 px-3 py-2 text-[12px]/[16px] text-[var(--ink-secondary)] ring-1 ring-[var(--ring-subtle)]">
          {detail}
        </div>
      )}
    </div>
  );
}

export function ApprovalCard({
  approval,
  compact = false,
}: {
  approval: Approval;
  compact?: boolean;
}) {
  const answerApproval = useAppStore((s) => s.answerApproval);
  const [noteOpen, setNoteOpen] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [cmdExpanded, setCmdExpanded] = React.useState(false);
  const { t } = useI18n();
  const [working, setWorking] = React.useState(false);

  const isLongCmd = approval.detail.split("\n").length > 6 || approval.detail.length > 260;

  if (approval.status !== "pending") {
    const label =
      approval.status === "allowed"
        ? approval.remembered
          ? t("pending.approvedAlways")
          : t("pending.approved")
        : approval.status === "denied"
          ? t("pending.denied")
          : t("pending.expired");
    const summary = approval.note
      ? `${label}：${approval.title} · ${approval.note}`
      : `${label}：${approval.title}`;
    return (
      <PendingFoldedLine
        text={summary}
        done={approval.status === "allowed"}
        detail={
          approval.detail ? (
            <pre className="whitespace-pre-wrap break-words font-mono text-[12px]/[16px]">
              {approval.detail}
            </pre>
          ) : undefined
        }
      />
    );
  }

  const decide = async (allow: boolean, remember = false) => {
    setWorking(true);
    try {
      await answerApproval(approval.id, allow, {
        remember,
        note: note.trim() || undefined,
      });
    } finally {
      setWorking(false);
    }
  };

  return (
    <PendingCardShell
      who={approval.source?.name ?? "Palo"}
      blocking
      createdAt={approval.createdAt}
      title={approval.title || t("pending.approvalDefaultTitle")}
      background={approval.reason}
      compact={compact}
      actions={
        <div className="flex flex-col gap-1.5">
          {noteOpen && (
            <Input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("pending.notePlaceholder")}
              className="h-8 text-[12px]/[18px]"
            />
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size={compact ? "xs" : "sm"}
              disabled={working}
              onClick={() => void decide(true, false)}
            >
              <Check className="size-3.5" />
              {t("pending.allow")}
            </Button>
            <Button
              size={compact ? "xs" : "sm"}
              variant="secondary"
              disabled={working}
              className="bg-[var(--bg-hover)] hover:bg-[var(--bg-active)]"
              onClick={() => void decide(false, false)}
            >
              <X className="size-3.5" />
              {t("pending.deny")}
            </Button>
            {approval.suggestedScope && (
              <Button
                size={compact ? "xs" : "sm"}
                variant="ghost"
                disabled={working}
                onClick={() => void decide(true, true)}
                className="text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
              >
                {t("pending.allowAlways")}
              </Button>
            )}
            <Button
              size="icon-xs"
              variant={noteOpen ? "soft" : "ghost"}
              aria-label={t("pending.addNote")}
              title={t("pending.addNote")}
              onClick={() => setNoteOpen((v) => !v)}
              className="ml-auto text-[var(--ink-tertiary)]"
            >
              <MessageSquarePlus className="size-3.5" />
            </Button>
          </div>
          {approval.suggestedScope && (
            <p className="truncate font-mono text-[11px]/[16px] text-[var(--ink-tertiary)]">
              {t("pending.scopePrefix")}{approval.suggestedScope}
            </p>
          )}
        </div>
      }
    >
      {approval.detail && (
        <div>
          <pre
            className={cn(
              "whitespace-pre-wrap break-words rounded-[12px] bg-[var(--bg-code)] px-3 py-2 font-mono text-[12px] leading-[18px] text-[var(--ink-primary)] ring-1 ring-[var(--ring-subtle)]",
              !cmdExpanded && isLongCmd && "line-clamp-6",
            )}
          >
            {approval.detail}
          </pre>
          {isLongCmd && (
            <button
              type="button"
              onClick={() => setCmdExpanded((v) => !v)}
              className="mt-1 cursor-pointer text-[11px]/[16px] text-[var(--ink-tertiary)] hover:text-[var(--ink-secondary)]"
            >
              {cmdExpanded ? t("pending.collapse") : t("pending.expandAll")}
            </button>
          )}
        </div>
      )}
      {approval.careful && (
        <div className="inline-flex items-center gap-1.5 text-[12px]/[16px] text-[var(--status-waiting)]">
          <ShieldAlert className="size-3.5 shrink-0" />
          <span>{t("pending.dangerHint")}</span>
        </div>
      )}
    </PendingCardShell>
  );
}

export function QuestionCard({
  question,
  compact = false,
}: {
  question: Question;
  compact?: boolean;
}) {
  const answerQuestion = useAppStore((s) => s.answerQuestion);
  const { t } = useI18n();
  const [picked, setPicked] = React.useState<Record<number, string[]>>({});
  const [otherOn, setOtherOn] = React.useState<Record<number, boolean>>({});
  const [otherText, setOtherText] = React.useState<Record<number, string>>({});
  const [working, setWorking] = React.useState(false);

  const single = question.items.length === 1;
  const title = single
    ? question.items[0]?.question ?? ""
    : t("pending.questionTitle", { n: question.items.length });

  if (question.status !== "pending") {
    const answers = question.items
      .map((item) => question.answers?.[item.question])
      .filter((v): v is string => Boolean(v && v.trim()));
    const summaryText =
      question.status !== "answered"
        ? `没等到回答：${title}`
        : answers.length === 0
          ? `跳过了：${title}`
          : `已回答：${answers.join("；")}`;
    return (
      <PendingFoldedLine
        text={summaryText}
        done={question.status === "answered" && answers.length > 0}
        detail={
          <div className="space-y-1.5">
            {question.items.map((item) => {
              const a = question.answers?.[item.question];
              return (
                <div key={item.question}>
                  <p className="text-[11px]/[16px] text-[var(--ink-tertiary)]">
                    {item.question}
                  </p>
                  <p className="text-[12px]/[18px] text-[var(--ink-primary)]">
                    {a && a.trim() ? a : "已跳过"}
                  </p>
                </div>
              );
            })}
          </div>
        }
      />
    );
  }

  const toggleOption = (idx: number, item: QuestionItem, label: string) => {
    setPicked((prev) => {
      const cur = prev[idx] ?? [];
      if (item.multiSelect) {
        return {
          ...prev,
          [idx]: cur.includes(label)
            ? cur.filter((x) => x !== label)
            : [...cur, label],
        };
      }
      setOtherOn((o) => ({ ...o, [idx]: false }));
      return { ...prev, [idx]: cur.includes(label) ? [] : [label] };
    });
  };

  const toggleOther = (idx: number, item: QuestionItem) => {
    setOtherOn((prev) => {
      const next = !prev[idx];
      if (next && !item.multiSelect) {
        setPicked((p) => ({ ...p, [idx]: [] }));
      }
      return { ...prev, [idx]: next };
    });
  };

  const computeAnswers = () => {
    const answers: Record<string, string> = {};
    const skipped: string[] = [];
    question.items.forEach((item, idx) => {
      const chosen = [...(picked[idx] ?? [])];
      const custom = (otherOn[idx] ? otherText[idx] ?? "" : "").trim();
      if (custom) chosen.push(custom);
      if (chosen.length > 0) {
        answers[item.question] = chosen.join(", ");
      } else {
        skipped.push(item.question);
      }
    });
    return { answers, skipped };
  };

  const { answers: draftAnswers } = computeAnswers();
  const answeredCount = Object.keys(draftAnswers).length;

  const submit = async (skipAll = false) => {
    setWorking(true);
    try {
      if (skipAll) {
        await answerQuestion(
          question.id,
          {},
          question.items.map((it) => it.question),
        );
      } else {
        const { answers, skipped } = computeAnswers();
        await answerQuestion(question.id, answers, skipped);
      }
    } finally {
      setWorking(false);
    }
  };

  const singleItem = single ? question.items[0] : undefined;
  const singleBg = singleItem
    ? singleItem.multiSelect
      ? singleItem.header
        ? `${singleItem.header} · ${t("pending.multiSelect")}`
        : t("pending.multiSelect")
      : singleItem.header
    : undefined;

  return (
    <PendingCardShell
      who={question.source?.name ?? "Palo"}
      blocking
      createdAt={question.createdAt}
      title={title}
      background={singleBg}
      compact={compact}
      actions={
        <div className="flex items-center gap-1.5">
          <Button
            size={compact ? "xs" : "sm"}
            disabled={working || answeredCount === 0}
            onClick={() => void submit(false)}
          >
            {t("pending.send")}{!single && answeredCount > 0 ? ` (${answeredCount}/${question.items.length})` : ""}
          </Button>
          <Button
            size={compact ? "xs" : "sm"}
            variant="secondary"
            disabled={working}
            className="bg-[var(--bg-hover)] hover:bg-[var(--bg-active)]"
            onClick={() => void submit(true)}
          >
            {single ? t("pending.skip") : t("pending.skipAll")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {question.items.map((item, idx) => {
          const curPicked = picked[idx] ?? [];
          const isOther = Boolean(otherOn[idx]);
          return (
            <div key={item.question} className="flex flex-col gap-1.5">
              {!single && (
                <div>
                  {(item.header || item.multiSelect) && (
                    <p className="text-[11px]/[16px] text-[var(--ink-tertiary)]">
                      {[item.header, item.multiSelect ? t("pending.multiSelect") : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  <p className="text-[13px]/[20px] font-semibold text-[var(--ink-primary)]">
                    {item.question}
                  </p>
                </div>
              )}

              <div className="flex flex-col gap-1">
                {item.options.map((opt) => {
                  const selected = curPicked.includes(opt.label);
                  const Icon = item.multiSelect
                    ? selected
                      ? CheckSquare
                      : Square
                    : selected
                      ? CheckCircle2
                      : Circle;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => toggleOption(idx, item, opt.label)}
                      className={cn(
                        "flex w-full cursor-pointer items-start gap-2 rounded-[12px] px-2.5 py-2 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
                        selected
                          ? "bg-[var(--accent-soft)] text-[var(--ink-primary)]"
                          : "bg-[var(--bg-sheet)]/70 hover:bg-[var(--bg-hover)]",
                      )}
                    >
                      <Icon
                        className={cn(
                          "mt-[2px] size-4 shrink-0",
                          selected ? "text-[var(--accent)]" : "text-[var(--ink-tertiary)]",
                        )}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
                          {opt.label}
                        </span>
                        {opt.description && (
                          <span className="block text-[11px]/[16px] text-[var(--ink-tertiary)]">
                            {opt.description}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}

                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleOther(idx, item)}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-2 rounded-[12px] px-2.5 py-1.5 text-left text-[13px]/[20px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
                      isOther
                        ? "bg-[var(--accent-soft)] text-[var(--ink-primary)]"
                        : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)]",
                    )}
                  >
                    {item.multiSelect ? (
                      isOther ? (
                        <CheckSquare className="size-4 shrink-0 text-[var(--accent)]" />
                      ) : (
                        <Square className="size-4 shrink-0 text-[var(--ink-tertiary)]" />
                      )
                    ) : isOther ? (
                      <CheckCircle2 className="size-4 shrink-0 text-[var(--accent)]" />
                    ) : (
                      <Circle className="size-4 shrink-0 text-[var(--ink-tertiary)]" />
                    )}
                    <span>{t("pending.other")}</span>
                  </button>
                  {isOther && (
                    <Input
                      autoFocus
                      type="text"
                      value={otherText[idx] ?? ""}
                      onChange={(e) =>
                        setOtherText((prev) => ({ ...prev, [idx]: e.target.value }))
                      }
                      placeholder={t("pending.otherPlaceholder")}
                      className="h-8 ml-6 w-[calc(100%-1.5rem)] text-[12px]/[18px]"
                    />
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </PendingCardShell>
  );
}

export function HelperProposalCard({
  proposal,
  text,
  compact = false,
}: {
  proposal: HelperProposal;
  text?: string;
  compact?: boolean;
}) {
  const decideHelper = useAppStore((s) => s.decideHelper);
  const selectPal = useAppStore((s) => s.selectPal);
  const { t } = useI18n();
  const [working, setWorking] = React.useState(false);

  if (proposal.status !== "pending") {
    const label =
      proposal.status === "created"
        ? `已经开了：${proposal.name}`
        : proposal.status === "discarded"
          ? `没开：${proposal.name}`
          : `过期了：${proposal.name}`;
    return (
      <PendingFoldedLine
        text={label}
        done={proposal.status === "created"}
        action={
          proposal.status === "created" && proposal.palId
            ? { label: "去看看它", onClick: () => selectPal(proposal.palId!) }
            : undefined
        }
      />
    );
  }

  const run = async (action: "create" | "discard") => {
    setWorking(true);
    try {
      await decideHelper(proposal.id, action);
    } finally {
      setWorking(false);
    }
  };

  return (
    <PendingCardShell
      who="Palo"
      title={text || `开一个 agent：${proposal.name}`}
      background={proposal.duty}
      compact={compact}
      actions={
        <div className="flex items-center gap-1.5">
          <Button
            size={compact ? "xs" : "sm"}
            disabled={working}
            onClick={() => void run("create")}
          >
            {t("pending.helperOpen")}
          </Button>
          <Button
            size={compact ? "xs" : "sm"}
            variant="secondary"
            disabled={working}
            className="bg-[var(--bg-hover)] hover:bg-[var(--bg-active)]"
            onClick={() => void run("discard")}
          >
            {t("pending.decline")}
          </Button>
        </div>
      }
    >
      <div className="space-y-0.5 text-[12px]/[18px]">
        <p className="text-[var(--ink-secondary)]">
          <span className="text-[var(--ink-tertiary)]">{t("pending.nameLabel")}</span>
          <span className="font-medium text-[var(--ink-primary)]">{proposal.name}</span>
        </p>
        {proposal.cwd && (
          <p className="truncate font-mono text-[11px]/[16px] text-[var(--ink-tertiary)]">
            {t("pending.dirLabel")}{shortCwd(proposal.cwd)}
          </p>
        )}
      </div>
    </PendingCardShell>
  );
}

export function PalAdoptCard({
  proposal,
  compact = false,
}: {
  proposal: PalAdoptProposal;
  compact?: boolean;
}) {
  const decideHelper = useAppStore((s) => s.decideHelper);
  const selectPal = useAppStore((s) => s.selectPal);
  const { t } = useI18n();
  const [working, setWorking] = React.useState(false);

  if (proposal.status !== "pending" && proposal.status !== "failed") {
    const label =
      proposal.status === "adopted"
        ? `已经接过来了：${proposal.title}`
        : proposal.status === "discarded"
          ? `没接：${proposal.title}`
          : `过期了：${proposal.title}`;
    return (
      <PendingFoldedLine
        text={label}
        done={proposal.status === "adopted"}
        action={
          proposal.status === "adopted" && proposal.palId
            ? { label: "去看看它", onClick: () => selectPal(proposal.palId!) }
            : undefined
        }
      />
    );
  }

  const run = async (action: "adopt" | "discard") => {
    setWorking(true);
    try {
      await decideHelper(proposal.id, action);
    } finally {
      setWorking(false);
    }
  };

  return (
    <PendingCardShell
      who="Palo"
      title={`「${proposal.title}」`}
      background={t("pending.adoptDesc")}
      compact={compact}
      error={proposal.status === "failed" ? proposal.note : null}
      actions={
        <div className="flex items-center gap-1.5">
          <Button
            size={compact ? "xs" : "sm"}
            disabled={working}
            onClick={() => void run("adopt")}
          >
            {t("pending.adopt")}
          </Button>
          <Button
            size={compact ? "xs" : "sm"}
            variant="secondary"
            disabled={working}
            className="bg-[var(--bg-hover)] hover:bg-[var(--bg-active)]"
            onClick={() => void run("discard")}
          >
            {t("pending.decline")}
          </Button>
        </div>
      }
    >
      {proposal.cwd && (
        <p className="truncate font-mono text-[11px]/[16px] text-[var(--ink-tertiary)]">
          {t("pending.dirLabel")}{shortCwd(proposal.cwd)}
        </p>
      )}
    </PendingCardShell>
  );
}

export function GenericPendingCard({
  item,
  compact = false,
}: {
  item: PendingItem;
  compact?: boolean;
}) {
  const answerPending = useAppStore((s) => s.answerPending);
  const updatePending = useAppStore((s) => s.updatePending);
  const { t } = useI18n();
  const [typing, setTyping] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [working, setWorking] = React.useState(false);

  if (item.status !== "open") {
    const label = item.conclusion
      ? `${item.title} · ${item.conclusion}`
      : item.status === "ignored"
        ? `已忽略：${item.title}`
        : item.title;
    return (
      <PendingFoldedLine
        text={label}
        done={item.status === "done"}
        action={{
          label: "放回",
          onClick: () => void updatePending(item.id, "reopen"),
        }}
      />
    );
  }

  const canLater =
    !item.blocking && !item.approvalId && !item.questionId && !item.link;

  const submitCustom = async () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setWorking(true);
    try {
      await answerPending(item.id, trimmed);
      setDraft("");
      setTyping(false);
    } finally {
      setWorking(false);
    }
  };

  return (
    <PendingCardShell
      who={item.source.name}
      blocking={item.blocking}
      createdAt={item.createdAt}
      title={item.title}
      background={item.context}
      compact={compact}
      actions={
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(item.options ?? [t("pending.gotIt")]).map((opt, idx) => (
              <Button
                key={opt}
                size="xs"
                variant={idx === 0 ? "default" : "secondary"}
                disabled={working}
                className={
                  idx === 0
                    ? undefined
                    : "bg-[var(--bg-hover)] hover:bg-[var(--bg-active)]"
                }
                onClick={() => void answerPending(item.id, opt)}
              >
                {opt}
              </Button>
            ))}
            <Button
              size="xs"
              variant="ghost"
              disabled={working}
              onClick={() => setTyping((v) => !v)}
              className="text-[var(--ink-secondary)]"
            >
              {t("pending.other")}
            </Button>
            <div className="ml-auto flex items-center gap-1">
              {canLater && (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={working}
                  onClick={() => void updatePending(item.id, "later")}
                  className="text-[var(--ink-tertiary)] hover:text-[var(--accent)]"
                >
                  {t("pending.later")}
                </Button>
              )}
              <Button
                size="xs"
                variant="ghost"
                disabled={working}
                onClick={() => void updatePending(item.id, "ignore")}
                className="text-[var(--ink-tertiary)]"
              >
                {t("pending.dismiss")}
              </Button>
            </div>
          </div>

          {typing && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitCustom();
              }}
              className="flex items-center gap-1.5"
            >
              <Input
                autoFocus
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={t("pending.answerPlaceholder")}
                className="h-8 flex-1 text-[12px]/[18px]"
              />
              <Button
                type="submit"
                size="icon-sm"
                aria-label={t("pending.sendAnswer")}
                disabled={!draft.trim() || working}
              >
                <ArrowUp className="size-3.5" />
              </Button>
            </form>
          )}
        </div>
      }
    />
  );
}
