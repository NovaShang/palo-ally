import * as React from "react";
import {
  Check,
  ChevronRight,
  FileDiff,
  FileText,
  Loader2,
  Search,
  Square,
  Terminal,
  Wrench,
  XCircle,
} from "lucide-react";
import { UnifiedDiffLines } from "@/components/chat/MarkdownContent";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { useI18n } from "@/i18n";
import type { TaskActivity } from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

function toolIcon(tool?: string) {
  switch (tool) {
    case "Read":
      return FileText;
    case "Edit":
    case "Write":
      return FileDiff;
    case "Bash":
      return Terminal;
    case "Search":
    case "Grep":
      return Search;
    default:
      return Wrench;
  }
}

function summarizeSteps(steps: TaskActivity[]): string {
  const counts = new Map<string, number>();
  for (const s of steps) {
    const key = s.tool ?? "other";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const parts: string[] = [];
  if (counts.get("Read")) parts.push(`查看 ${counts.get("Read")} 个文件`);
  const edits = (counts.get("Edit") ?? 0) + (counts.get("Write") ?? 0);
  if (edits) parts.push(`修改 ${edits} 处`);
  if (counts.get("Bash")) parts.push(`运行 ${counts.get("Bash")} 条命令`);
  if (counts.get("Search") || counts.get("Grep")) {
    parts.push(`搜索 ${(counts.get("Search") ?? 0) + (counts.get("Grep") ?? 0)} 次`);
  }
  return parts.length > 0 ? parts.join(" · ") : "执行过程";
}

function hasDiffContent(step: TaskActivity): boolean {
  if (step.diff && step.diff.trim().length > 0) return true;
  return step.text.includes("\n@@") || step.text.startsWith("@@");
}

interface ToolStepsBlockProps {
  steps?: TaskActivity[];
  taskId?: string;
  title?: string;
  defaultOpen?: boolean;
}

/**
 * Collapsible tool steps & unified diff block using shadcn/ui Collapsible.
 * Supports either inline `steps` on an assistant message or lazy-loaded `taskId` via `task.get`.
 */
export function ToolStepsBlock({
  steps: inlineSteps,
  taskId,
  title,
  defaultOpen = false,
}: ToolStepsBlockProps) {
  const [open, setOpen] = React.useState(defaultOpen);
  const [loading, setLoading] = React.useState(false);

  const task = useAppStore((s) =>
    taskId ? s.tasks.find((t) => t.id === taskId) : undefined,
  );
  const cachedActivity = useAppStore((s) =>
    taskId ? s.taskActivities[taskId] : undefined,
  );
  const loadTaskActivity = useAppStore((s) => s.loadTaskActivity);
  const stopTask = useAppStore((s) => s.stopTask);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next && taskId && !cachedActivity) {
      setLoading(true);
      void loadTaskActivity(taskId).finally(() => setLoading(false));
    }
  };

  const steps = inlineSteps ?? cachedActivity ?? [];
  const stepCount = inlineSteps
    ? inlineSteps.length
    : cachedActivity?.length ?? task?.activityCount ?? 0;

  const isRunning =
    task?.status === "running" || steps.some((s) => s.status === "running");
  const isError =
    task?.status === "failed" || steps.some((s) => s.status === "error");
  const isStopped = task?.status === "stopped";

  const { t } = useI18n();
  const displayTitle =
    title ?? task?.title ?? (steps.length > 0 ? summarizeSteps(steps) : t("steps.defaultTitle"));

  return (
    <Collapsible
      open={open}
      onOpenChange={handleOpenChange}
      className="my-1 flex flex-col gap-1.5"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <CollapsibleTrigger asChild>
          <button
            type="button"
            data-slot="tool-steps-trigger"
            className="group inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-3 py-1 text-left text-[12px]/[18px] text-[var(--ink-secondary)] transition-[background-color,color] duration-150 outline-none hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
          >
            {isRunning ? (
              <Loader2 className="size-3.5 shrink-0 animate-spin text-[var(--status-working)]" />
            ) : isError ? (
              <XCircle className="size-3.5 shrink-0 text-[var(--status-danger)]" />
            ) : isStopped ? (
              <Square className="size-3 shrink-0 fill-current text-[var(--ink-tertiary)]" />
            ) : (
              <Check className="size-3.5 shrink-0 text-[var(--status-done)]" />
            )}
            <span className="truncate font-medium">{displayTitle}</span>
            {stepCount > 0 && (
              <Badge
                variant="secondary"
                className="bg-[var(--bg-sheet)]/80 px-1.5 py-0 text-[11px]/[16px] font-normal tabular-nums text-[var(--ink-tertiary)]"
              >
                {t("steps.count", { n: stepCount })}
              </Badge>
            )}
            <ChevronRight
              className={cn(
                "size-3.5 shrink-0 text-[var(--ink-tertiary)] transition-transform duration-200 ease-[var(--ease-soft)]",
                open && "rotate-90",
              )}
            />
          </button>
        </CollapsibleTrigger>

        {task && task.status === "running" && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => void stopTask(task.id)}
            className="h-6 gap-1 px-2 text-[11px]/[16px] text-[var(--ink-tertiary)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger)]"
          >
            <Square className="size-2.5 fill-current" />
            {t("steps.stop")}
          </Button>
        )}
      </div>

      <CollapsibleContent>
        <div
          data-slot="tool-steps-content"
          className="flex flex-col gap-2 rounded-[14px] bg-[var(--bg-subtle)]/80 p-2.5 ring-1 ring-[var(--ring-subtle)]"
        >
          {task?.summary && (
            <p className="px-1 text-[12px]/[16px] text-[var(--ink-secondary)]">
              {task.summary}
            </p>
          )}

          {loading ? (
            <div className="flex items-center gap-2 px-1 py-2 text-[12px]/[18px] text-[var(--ink-tertiary)]">
              <Loader2 className="size-3.5 animate-spin" />
              {t("steps.loading")}
            </div>
          ) : steps.length === 0 ? (
            <p className="px-1 py-1 text-[12px]/[18px] text-[var(--ink-tertiary)]">
              {t("steps.empty")}
            </p>
          ) : (
            steps.map((step, idx) => {
              const Icon = toolIcon(step.tool);
              const diffText = step.diff ?? (hasDiffContent(step) ? step.text : null);
              return (
                <div
                  key={`${step.ts}-${idx}`}
                  className="flex flex-col gap-1.5 rounded-[11px] bg-[var(--bg-sheet)] px-2.5 py-2 ring-1 ring-[var(--ring-subtle)]"
                >
                  <div className="flex items-center gap-2 text-[12px]/[18px]">
                    <Icon className="size-3.5 shrink-0 text-[var(--ink-tertiary)]" />
                    <span className="font-medium text-[var(--ink-primary)]">
                      {step.label || step.tool || t("steps.stepFallback")}
                    </span>
                    {step.status === "running" && (
                      <Loader2 className="size-3 animate-spin text-[var(--status-working)]" />
                    )}
                    {step.status === "done" && (
                      <Check className="size-3 text-[var(--status-done)]" />
                    )}
                    {step.status === "error" && (
                      <XCircle className="size-3 text-[var(--status-danger)]" />
                    )}
                  </div>

                  {step.command && (
                    <pre className="soft-scroll overflow-x-auto rounded-[8px] bg-[var(--bg-code)] px-2.5 py-1.5 font-mono text-[12px]/[16px] text-[var(--ink-primary)]">
                      $ {step.command}
                    </pre>
                  )}

                  {step.text && (!diffText || diffText !== step.text) && (
                    <p className="whitespace-pre-wrap break-words font-mono text-[12px]/[18px] text-[var(--ink-secondary)]">
                      {step.text}
                    </p>
                  )}

                  {diffText && (
                    <div className="overflow-hidden rounded-[9px] bg-[var(--bg-code)] py-1 ring-1 ring-[var(--ring-subtle)]">
                      <UnifiedDiffLines diff={diffText} />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
