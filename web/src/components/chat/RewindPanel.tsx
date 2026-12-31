import * as React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

interface RewindPanelProps {
  convKey: string;
  palId?: string;
  target: ChatMessage;
  compact?: boolean;
}

/**
 * In-place rewind confirmation card replacing the composer (mirrors native RewindPanel.swift).
 */
export function RewindPanel({
  convKey,
  palId,
  target,
  compact = false,
}: RewindPanelProps) {
  const status = useAppStore((s) => s.status);
  const pal = useAppStore((s) =>
    palId ? s.pals.find((p) => p.id === palId) : undefined,
  );
  const streaming = useAppStore((s) => Boolean(s.streaming[convKey]));
  const setRewindTarget = useAppStore((s) => s.setRewindTarget);
  const checkCanRestoreFiles = useAppStore((s) => s.checkCanRestoreFiles);
  const confirmRewind = useAppStore((s) => s.confirmRewind);

  const [canRestore, setCanRestore] = React.useState<boolean | null>(null);
  const [restoreFiles, setRestoreFiles] = React.useState(false);
  const [working, setWorking] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setCanRestore(null);
    setRestoreFiles(false);
    setError(null);
    if (!palId) return;
    let alive = true;
    void checkCanRestoreFiles(palId, target.id).then((ok) => {
      if (alive) setCanRestore(ok);
    });
    return () => {
      alive = false;
    };
  }, [checkCanRestoreFiles, palId, target.id]);

  const isBusy =
    streaming ||
    (palId
      ? pal?.status === "busy" || pal?.status === "starting"
      : Boolean(status?.busy));

  const handleConfirm = async () => {
    setWorking(true);
    setError(null);
    try {
      await confirmRewind(convKey, target, restoreFiles && canRestore === true);
    } catch (err) {
      setWorking(false);
      setError(err instanceof Error ? err.message : "撤回失败，请重试");
    }
  };

  return (
    <div
      data-slot="rewind-panel"
      className={cn(
        "flex flex-col gap-3 rounded-[20px] bg-[var(--bg-composer)] shadow-[var(--shadow-composer)] ring-1 ring-[var(--ring-subtle)] animate-in fade-in-0 slide-in-from-bottom-1 duration-150",
        compact ? "p-3" : "p-4",
      )}
    >
      <div className="space-y-1">
        <p className={cn("font-semibold text-[var(--ink-primary)]", compact ? "text-[13px]/[20px]" : "text-[14px]/[20px]")}>
          回到这里重来？
        </p>
        <p className="text-[12px] leading-[18px] text-[var(--ink-secondary)]">
          {isBusy
            ? "它还在忙，重来会先停下这一轮。之后的对话会被撤回，已经做过的事不会撤销。"
            : "之后的对话会被撤回，这条消息的文字会放回输入框方便修改，已经做过的事不会撤销。"}
        </p>
      </div>

      {palId && canRestore === true && (
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-[12px] bg-[var(--bg-subtle)]/80 px-3 py-2">
          <span className="text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
            代码也恢复到那时
          </span>
          <Switch
            data-slot="rewind-restore-files"
            checked={restoreFiles}
            onCheckedChange={setRestoreFiles}
            disabled={working}
          />
        </label>
      )}

      {palId && canRestore === false && (
        <p className="text-[12px]/[16px] text-[var(--ink-tertiary)]">
          这一步之前的代码没法恢复
        </p>
      )}

      {error && <p className="text-[12px]/[16px] text-[var(--status-danger)]">{error}</p>}

      <div className="flex items-center justify-end gap-2">
        <Button
          type="button"
          size={compact ? "xs" : "sm"}
          variant="secondary"
          disabled={working}
          onClick={() => setRewindTarget(convKey, null)}
          className="bg-[var(--bg-hover)] hover:bg-[var(--bg-active)]"
        >
          算了
        </Button>
        <Button
          type="button"
          size={compact ? "xs" : "sm"}
          data-slot="rewind-confirm"
          disabled={working}
          onClick={() => void handleConfirm()}
        >
          {working && <Loader2 className="size-3.5 animate-spin" />}
          重来
        </Button>
      </div>
    </div>
  );
}
