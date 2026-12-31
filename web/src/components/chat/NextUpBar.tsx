import * as React from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";

interface NextUpBarProps {
  palId: string;
  compact?: boolean;
}

/**
 * Soft Minimal capsule bar shown above an idle agent's composer offering the next
 * queued backlog item from its folder (mirrors native NextUpBar.swift).
 */
export function NextUpBar({ palId, compact = false }: NextUpBarProps) {
  const pal = useAppStore((s) => s.pals.find((p) => p.id === palId));
  const backlog = useAppStore((s) => (pal ? s.backlogs[pal.cwd] : undefined));
  const streaming = useAppStore((s) => s.streaming[palId]);
  const skipOffset = useAppStore((s) => s.nextUpSkipOffset[palId] ?? 0);
  const dismissed = useAppStore((s) => Boolean(s.dismissedNextUp[palId]));
  const ensureBacklogForFolder = useAppStore((s) => s.ensureBacklogForFolder);
  const startBacklogForPal = useAppStore((s) => s.startBacklogForPal);
  const skipNextUp = useAppStore((s) => s.skipNextUp);
  const dismissNextUp = useAppStore((s) => s.dismissNextUp);
  const sendPalMessage = useAppStore((s) => s.sendPalMessage);

  React.useEffect(() => {
    if (pal?.cwd && !backlog) {
      void ensureBacklogForFolder(pal.cwd);
    }
  }, [backlog, ensureBacklogForFolder, pal?.cwd]);

  if (!pal || pal.status !== "idle" || pal.pending > 0 || streaming || dismissed) {
    return null;
  }

  const queuedItems = (backlog?.items ?? []).filter(
    (item) => item.state === "queued",
  );
  if (queuedItems.length === 0) return null;

  const item = queuedItems[skipOffset % queuedItems.length];
  if (!item) return null;

  const handleStart = async () => {
    await startBacklogForPal(pal.cwd, item.id, pal.id);
    await sendPalMessage(pal.id, `开始做待办里的这件：${item.text}`);
  };

  return (
    <div
      data-slot="next-up-bar"
      className={cn(
        "flex items-center gap-2 rounded-full bg-[var(--bg-composer)] shadow-[var(--shadow-composer)] ring-1 ring-[var(--ring-subtle)] animate-in fade-in-0 slide-in-from-bottom-1 duration-200",
        compact ? "mx-1 py-1 pr-1.5 pl-3 text-[12px]/[18px]" : "mx-3 py-1.5 pr-1.5 pl-3.5 text-[13px]/[20px]",
      )}
    >
      <span className="shrink-0 text-[var(--ink-tertiary)]">下一件</span>
      <span className="min-w-0 flex-1 truncate font-medium text-[var(--ink-primary)]">
        {item.text}
      </span>
      <Button
        type="button"
        size="xs"
        data-slot="next-up-start"
        onClick={() => void handleStart()}
        className="h-6 shrink-0 px-2.5 text-[12px]/[18px]"
      >
        开始
      </Button>
      {queuedItems.length > 1 && (
        <Button
          type="button"
          size="xs"
          variant="secondary"
          data-slot="next-up-skip"
          onClick={() => skipNextUp(pal.id)}
          className="h-6 shrink-0 bg-[var(--bg-hover)] px-2.5 text-[12px]/[18px] hover:bg-[var(--bg-active)]"
        >
          换一件
        </Button>
      )}
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label="忽略下一件"
        title="今天不再提示"
        onClick={() => dismissNextUp(pal.id)}
        className="h-6 w-6 shrink-0 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
      >
        <X className="size-3.5" />
      </Button>
    </div>
  );
}
