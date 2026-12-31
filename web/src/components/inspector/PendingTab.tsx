import * as React from "react";
import {
  ApprovalCard,
  GenericPendingCard,
  HelperProposalCard,
  PalAdoptCard,
  PendingFoldedLine,
  QuestionCard,
} from "@/components/chat/PendingCard";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useI18n } from "@/i18n";
import type {
  HelperProposal,
  PalAdoptProposal,
  PendingItem,
} from "@/protocol/types";
import { contextKeyOf, useAppStore } from "@/store/appStore";

export function PendingTab() {
  const activeView = useAppStore((s) => s.activeView);
  const workspaces = useAppStore((s) => s.workspaces);
  const pendingItems = useAppStore((s) => s.pendingItems);
  const approvals = useAppStore((s) => s.approvals);
  const questions = useAppStore((s) => s.questions);
  const messages = useAppStore((s) => s.messages);
  const palMessages = useAppStore((s) => s.palMessages);
  const updatePending = useAppStore((s) => s.updatePending);

  const contextKey = contextKeyOf(activeView);
  const isScopedContext =
    activeView.kind === "pal" || activeView.kind === "workspace";
  const [scopeOnly, setScopeOnly] = React.useState(isScopedContext);

  React.useEffect(() => {
    setScopeOnly(activeView.kind === "pal" || activeView.kind === "workspace");
  }, [contextKey, activeView.kind]);

  const scopeMemberIds = React.useMemo(() => {
    if (activeView.kind === "pal") return new Set([activeView.palId]);
    if (activeView.kind === "workspace") {
      const ws = workspaces.find((w) => w.id === activeView.workspaceId);
      return new Set(ws?.memberIds ?? []);
    }
    return null;
  }, [activeView, workspaces]);

  const matchesScope = React.useCallback(
    (item: PendingItem) => {
      if (!scopeMemberIds) return true;
      return Boolean(item.pal && scopeMemberIds.has(item.pal));
    },
    [scopeMemberIds],
  );

  const totalOpenCount = React.useMemo(
    () => pendingItems.filter((i) => i.status === "open").length,
    [pendingItems],
  );
  const scopedOpenCount = React.useMemo(
    () =>
      pendingItems.filter((i) => i.status === "open" && matchesScope(i)).length,
    [pendingItems, matchesScope],
  );

  const filteredItems = React.useMemo(
    () =>
      isScopedContext && scopeOnly
        ? pendingItems.filter(matchesScope)
        : pendingItems,
    [isScopedContext, scopeOnly, pendingItems, matchesScope],
  );

  const openItems = filteredItems.filter((i) => i.status === "open");
  const doneItems = filteredItems.filter((i) => i.status !== "open");

  const allMessages = React.useMemo(
    () => [...messages, ...Object.values(palMessages).flat()],
    [messages, palMessages],
  );

  const renderCard = (item: PendingItem) => {
    if (item.approvalId) {
      const apr = approvals.find((a) => a.id === item.approvalId);
      if (apr) {
        return <ApprovalCard key={item.id} approval={apr} compact />;
      }
    }

    if (item.questionId) {
      const q = questions.find((x) => x.id === item.questionId);
      if (q) {
        return <QuestionCard key={item.id} question={q} compact />;
      }
    }

    if (item.link?.kind === "proposal") {
      const msg = allMessages.find((m) => m.proposal?.id === item.link?.id);
      if (msg?.proposal) {
        if (msg.kind === "pal_adopt") {
          return (
            <PalAdoptCard
              key={item.id}
              proposal={msg.proposal as PalAdoptProposal}
              compact
            />
          );
        }
        return (
          <HelperProposalCard
            key={item.id}
            proposal={msg.proposal as HelperProposal}
            text={msg.text}
            compact
          />
        );
      }
    }

    return <GenericPendingCard key={item.id} item={item} compact />;
  };

  const { t } = useI18n();
  const scopeLabel =
    activeView.kind === "workspace"
      ? t("pendingTab.scopeWorkspace")
      : t("pendingTab.scopePal");

  return (
    <div className="flex flex-col gap-3 p-3">
      {isScopedContext && (
        <ToggleGroup
          type="single"
          variant="soft"
          size="sm"
          data-slot="pending-scope-toggle"
          value={scopeOnly ? "scope" : "all"}
          onValueChange={(val) => {
            if (val === "scope" || val === "all") setScopeOnly(val === "scope");
          }}
          className="w-full justify-start gap-1"
        >
          <ToggleGroupItem value="scope" className="rounded-full px-2.5 text-[12px]/[16px]">
            {scopeLabel} ({scopedOpenCount})
          </ToggleGroupItem>
          <ToggleGroupItem value="all" className="rounded-full px-2.5 text-[12px]/[16px]">
            {t("pendingTab.all", { n: totalOpenCount })}
          </ToggleGroupItem>
        </ToggleGroup>
      )}

      {openItems.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[16px] bg-[var(--bg-subtle)]/70 p-6 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
          <p>
            {isScopedContext && scopeOnly
              ? t("pendingTab.scopeEmpty", { scope: scopeLabel })
              : t("pendingTab.empty")}
          </p>
          {isScopedContext && scopeOnly && totalOpenCount > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => setScopeOnly(false)}
              className="mt-1"
            >
              {t("pendingTab.viewAll", { n: totalOpenCount })}
            </Button>
          )}
        </div>
      ) : (
        openItems.map(renderCard)
      )}

      {doneItems.length > 0 && (
        <div className="mt-1 space-y-1.5">
          <p className="px-1 text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
            {t("pendingTab.recent")}
          </p>
          <div className="flex flex-col gap-1 rounded-[16px] bg-[var(--bg-subtle)]/55 px-3 py-2">
            {doneItems.map((item) => {
              const label = item.conclusion
                ? `${item.title} · ${item.conclusion}`
                : item.status === "ignored"
                  ? t("pendingTab.dismissedPrefix", { title: item.title })
                  : item.title;
              const canReopen =
                !item.approvalId && !item.questionId && !item.link;
              return (
                <PendingFoldedLine
                  key={item.id}
                  text={label}
                  done={item.status === "done"}
                  action={
                    canReopen
                      ? {
                          label: t("pending.putBack"),
                          onClick: () => void updatePending(item.id, "reopen"),
                        }
                      : undefined
                  }
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
