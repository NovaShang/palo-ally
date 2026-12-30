import * as React from "react";
import {
  Archive,
  ChevronRight,
  FolderKanban,
  Plus,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { Pal } from "@/protocol/types";
import { useAppStore } from "@/store/appStore";
import { WORKSPACE_DROP_EVENT } from "@/components/WorkspaceDragCapsule";

function attentionDot(pal: Pal): { color: string; label: string } {
  switch (pal.attention) {
    case "working":
      return { color: "var(--status-working)", label: "正在处理" };
    case "waiting":
      return { color: "var(--status-waiting)", label: "等你确认" };
    case "done":
      return { color: "var(--status-done)", label: "已完成" };
    default:
      return { color: "var(--status-idle)", label: pal.status === "asleep" ? "休眠" : "空闲" };
  }
}

function AgentRow({
  pal,
  active,
  nested = false,
  draggableToWorkspace = false,
  onClick,
}: {
  pal: Pal;
  active: boolean;
  nested?: boolean;
  draggableToWorkspace?: boolean;
  onClick: () => void;
}) {
  const startWorkspaceDrag = useAppStore((s) => s.startWorkspaceDrag);
  const moveWorkspaceDrag = useAppStore((s) => s.moveWorkspaceDrag);
  const endWorkspaceDrag = useAppStore((s) => s.endWorkspaceDrag);
  const suppressClickRef = React.useRef(false);
  const dot = attentionDot(pal);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!draggableToWorkspace || e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let prevCursor = "";
    let prevSelect = "";

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      if (dragging) {
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevSelect;
      }
    };

    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        dragging = true;
        suppressClickRef.current = true;
        prevCursor = document.body.style.cursor;
        prevSelect = document.body.style.userSelect;
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
        startWorkspaceDrag({
          sourceKind: "sidebar",
          id: pal.id,
          label: pal.name,
          dotColor: dot.color,
          clientX: ev.clientX,
          clientY: ev.clientY,
        });
      } else {
        moveWorkspaceDrag(ev.clientX, ev.clientY);
      }
    };

    const onUp = (ev: PointerEvent) => {
      const wasDragging = dragging;
      cleanup();
      if (wasDragging) {
        const drag = useAppStore.getState().workspaceDrag;
        if (drag) {
          window.dispatchEvent(
            new CustomEvent(WORKSPACE_DROP_EVENT, {
              detail: { drag, clientX: ev.clientX, clientY: ev.clientY },
            }),
          );
        }
        endWorkspaceDrag();
      }
    };

    const onCancel = () => {
      const wasDragging = dragging;
      cleanup();
      if (wasDragging) endWorkspaceDrag();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  return (
    <button
      type="button"
      data-slot="sidebar-agent-row"
      data-pal-id={pal.id}
      onPointerDown={handlePointerDown}
      onClick={() => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        onClick();
      }}
      title={draggableToWorkspace ? "点击打开，或拖入右侧分屏面板" : undefined}
      className={cn(
        "group flex w-full cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-left transition-[color,background-color,box-shadow,transform] duration-150 ease-[var(--ease-soft)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] active:scale-[0.99]",
        nested && "pl-7",
        active
          ? "bg-[var(--bg-sheet)] text-[var(--ink-primary)] shadow-[var(--shadow-tab)]"
          : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]",
      )}
    >
      <span
        className="h-2 w-2 shrink-0 rounded-full transition-colors duration-200"
        style={{ backgroundColor: dot.color }}
        title={dot.label}
      />
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
        {pal.name}
      </span>
      {pal.openInTerminal && (
        <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
          终端
        </Badge>
      )}
      {pal.pending > 0 && (
        <Badge variant="warning" className="px-1.5 py-0 text-[10px] font-semibold tabular-nums">
          {pal.pending}
        </Badge>
      )}
    </button>
  );
}

/**
 * Left desktop sidebar:
 * - Single-line Palo row (no ball icon)
 * - 工作区 section (+ button, Radix Collapsible workspace & member agents)
 * - agent section (+ button, standalone agents + 已归档 N)
 * - Footer: 额度 Progress only (设备与设置已移至左上角顶栏)
 * (NO bottom + 新建, NO 好友)
 */
export function Sidebar({ width }: { width?: number }) {
  const activeView = useAppStore((s) => s.activeView);
  const status = useAppStore((s) => s.status);
  const settings = useAppStore((s) => s.settings);
  const usage = useAppStore((s) => s.usage);
  const pals = useAppStore((s) => s.pals);
  const workspaces = useAppStore((s) => s.workspaces);
  const sessionOrder = useAppStore((s) => s.sessionOrder);
  const archivedCount = useAppStore((s) => s.archivedCount);
  const pendingItems = useAppStore((s) => s.pendingItems);

  const selectAssistant = useAppStore((s) => s.selectAssistant);
  const selectWorkspace = useAppStore((s) => s.selectWorkspace);
  const selectPal = useAppStore((s) => s.selectPal);
  const openCreateDialog = useAppStore((s) => s.openCreateDialog);
  const setArchivedOpen = useAppStore((s) => s.setArchivedOpen);
  const setDevicesOpen = useAppStore((s) => s.setDevicesOpen);

  const [collapsedWs, setCollapsedWs] = React.useState<Record<string, boolean>>({});

  const assistantName = settings?.assistantName || "Palo";
  const openPendingCount = pendingItems.filter((i) => i.status === "open").length;
  const inWorkspace = activeView.kind === "workspace";

  const standalonePals = React.useMemo(() => {
    const loose = pals.filter((p) => !p.workspaceId);
    const rank = new Map(sessionOrder.map((id, i) => [id, i]));
    return [...loose].sort(
      (a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999),
    );
  }, [pals, sessionOrder]);

  const sessionLimit = usage?.limits.find((l) => l.group === "session");
  const weeklyLimit = usage?.limits.find((l) => l.kind === "weekly_all");
  const usedPct = sessionLimit?.used ?? weeklyLimit?.used ?? 0;

  return (
    <aside
      data-slot="sidebar"
      style={width != null ? { width } : undefined}
      className={cn(
        "flex h-full shrink-0 flex-col gap-3 select-none",
        width == null && "w-[var(--sidebar-width)]",
      )}
    >
      {/* Single-line Palo row (no ball icon) */}
      <div className="px-1 pt-0.5">
        <button
          type="button"
          onClick={selectAssistant}
          className={cn(
            "flex w-full cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-left transition-[color,background-color,box-shadow,transform] duration-150 ease-[var(--ease-soft)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] active:scale-[0.99]",
            activeView.kind === "assistant"
              ? "bg-[var(--bg-sheet)] text-[var(--ink-primary)] shadow-[var(--shadow-tab)]"
              : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]",
          )}
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full transition-colors duration-200"
            style={{
              backgroundColor: status?.busy
                ? "var(--status-working)"
                : status?.online
                  ? "var(--accent)"
                  : "var(--status-idle)",
            }}
            title={
              status?.busy
                ? status.activity || "正在思考…"
                : status?.online
                  ? "在线 · 随时都在"
                  : "离线"
            }
          />
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
            {assistantName}
          </span>
          {openPendingCount > 0 && (
            <Badge className="px-1.5 py-0 text-[10px] font-semibold tabular-nums">
              {openPendingCount}
            </Badge>
          )}
        </button>
      </div>

      {/* Scrollable Navigation Sections */}
      <div className="soft-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1">
        {/* 工作区 */}
        <section className="flex flex-col gap-1">
          <div className="flex items-center justify-between px-2 py-0.5">
            <span className="text-[11px] font-semibold tracking-wide text-[var(--ink-tertiary)]">
              工作区
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="新建工作区"
                  onClick={() => openCreateDialog("workspace")}
                  className="size-5 text-[var(--ink-tertiary)]"
                >
                  <Plus className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">新建工作区</TooltipContent>
            </Tooltip>
          </div>

          {workspaces.map((ws) => {
            const isExpanded = !collapsedWs[ws.id];
            const members = ws.memberIds
              .map((id) => pals.find((p) => p.id === id))
              .filter((p): p is Pal => Boolean(p));
            const wsActive =
              activeView.kind === "workspace" && activeView.workspaceId === ws.id;

            return (
              <Collapsible
                key={ws.id}
                open={isExpanded}
                onOpenChange={(open) =>
                  setCollapsedWs((prev) => ({ ...prev, [ws.id]: !open }))
                }
                className="flex flex-col"
              >
                <div
                  className={cn(
                    "group flex items-center gap-1 rounded-full px-2 py-1.5 transition-[color,background-color,box-shadow] duration-150",
                    wsActive
                      ? "bg-[var(--bg-sheet)] text-[var(--ink-primary)] shadow-[var(--shadow-tab)]"
                      : "text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]",
                  )}
                >
                  <CollapsibleTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={isExpanded ? "收起工作区" : "展开工作区"}
                      onClick={(e) => e.stopPropagation()}
                      className="size-5 text-[var(--ink-tertiary)] hover:bg-[var(--bg-active)]"
                    >
                      <ChevronRight
                        className={cn(
                          "size-3.5 transition-transform duration-200 ease-[var(--ease-soft)]",
                          isExpanded && "rotate-90",
                        )}
                      />
                    </Button>
                  </CollapsibleTrigger>
                  <button
                    type="button"
                    onClick={() => selectWorkspace(ws.id)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-full text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                  >
                    <FolderKanban
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 transition-colors",
                        wsActive ? "text-[var(--accent)]" : "text-[var(--ink-tertiary)]",
                      )}
                    />
                    <span className="truncate text-[13px] font-medium">
                      {ws.name || "未命名工作区"}
                    </span>
                  </button>
                  <span className="pr-1 text-[11px] tabular-nums text-[var(--ink-tertiary)]">
                    {members.length}
                  </span>
                </div>

                {members.length > 0 && (
                  <CollapsibleContent>
                    <div className="flex flex-col gap-0.5 pt-0.5">
                      {members.map((pal) => (
                        <AgentRow
                          key={pal.id}
                          pal={pal}
                          nested
                          draggableToWorkspace={inWorkspace}
                          active={
                            activeView.kind === "pal" && activeView.palId === pal.id
                          }
                          onClick={() => selectPal(pal.id)}
                        />
                      ))}
                    </div>
                  </CollapsibleContent>
                )}
              </Collapsible>
            );
          })}
        </section>

        {/* agent */}
        <section className="flex flex-col gap-1">
          <div className="flex items-center justify-between px-2 py-0.5">
            <span className="text-[11px] font-semibold tracking-wide text-[var(--ink-tertiary)]">
              agent
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="新建 agent"
                  onClick={() => openCreateDialog("pal")}
                  className="size-5 text-[var(--ink-tertiary)]"
                >
                  <Plus className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">新建 agent</TooltipContent>
            </Tooltip>
          </div>

          <div className="flex flex-col gap-0.5">
            {standalonePals.map((pal) => (
              <AgentRow
                key={pal.id}
                pal={pal}
                draggableToWorkspace={inWorkspace}
                active={activeView.kind === "pal" && activeView.palId === pal.id}
                onClick={() => selectPal(pal.id)}
              />
            ))}
          </div>

          <Button
            variant="ghost"
            onClick={() => setArchivedOpen(true)}
            className="mt-1 h-8 w-full justify-start gap-2 px-3 text-[12px] font-normal text-[var(--ink-tertiary)] hover:text-[var(--ink-secondary)]"
          >
            <Archive className="size-3.5 shrink-0" />
            <span>已归档 {archivedCount}</span>
          </Button>
        </section>
      </div>

      {/* Footer: 额度 bar only (设备与设置已移至左上角顶栏) */}
      <div className="flex flex-col px-1 pb-0.5">
        <button
          type="button"
          onClick={() => setDevicesOpen(true)}
          className="flex w-full cursor-pointer flex-col gap-2 rounded-[18px] bg-[var(--bg-subtle)]/90 p-3 text-left transition-[background-color,box-shadow,transform] duration-150 outline-none hover:bg-[var(--bg-sheet)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] active:scale-[0.99]"
        >
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-[var(--ink-secondary)]">额度</span>
            <span className="tabular-nums text-[var(--ink-tertiary)]">
              5h {usedPct}%
            </span>
          </div>
          <Progress
            value={Math.max(usedPct > 0 ? 4 : 0, usedPct)}
            indicatorClassName={usedPct >= 85 ? "bg-[var(--status-waiting)]" : undefined}
          />
        </button>
      </div>
    </aside>
  );
}
