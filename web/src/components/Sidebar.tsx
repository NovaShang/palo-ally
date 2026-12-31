import * as React from "react";
import {
  Archive,
  ChevronRight,
  Columns2,
  FolderInput,
  FolderKanban,
  FolderPlus,
  LogOut,
  Pencil,
  Plus,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useI18n } from "@/i18n";
import { formatShortcut } from "@/lib/shortcuts";
import { cn, workspaceTitle } from "@/lib/utils";
import type { Pal, Workspace } from "@/protocol/types";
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

type SidebarDropHint =
  | { kind: "agent"; id: string; workspaceId?: string; mode: "before" | "after" | "group" }
  | { kind: "workspace"; id: string; mode: "before" | "after" | "into" };

function moveInList(list: string[], fromId: string, toId: string, after: boolean): string[] {
  const without = list.filter((id) => id !== fromId);
  const targetIdx = without.indexOf(toId);
  if (targetIdx < 0) return list;
  const insertAt = after ? targetIdx + 1 : targetIdx;
  without.splice(insertAt, 0, fromId);
  return without;
}

function classifyVerticalZone(
  clientY: number,
  rect: DOMRect,
  allowCenter: boolean,
): "before" | "after" | "center" {
  const ratio = (clientY - rect.top) / Math.max(rect.height, 1);
  if (allowCenter && ratio >= 0.28 && ratio <= 0.72) return "center";
  return ratio < 0.5 ? "before" : "after";
}

function AgentRow({
  pal,
  active,
  nested = false,
  workspaceId,
  workspaces,
  activeWorkspaceId,
  dropHint,
  isDragging = false,
  onClick,
  onStartPointerDrag,
  onRequestRename,
  onRequestArchive,
}: {
  pal: Pal;
  active: boolean;
  nested?: boolean;
  workspaceId?: string;
  workspaces: Workspace[];
  activeWorkspaceId?: string;
  dropHint?: "before" | "after" | "group" | null;
  isDragging?: boolean;
  onClick: () => void;
  onStartPointerDrag: (e: React.PointerEvent<HTMLButtonElement>, pal: Pal) => void;
  onRequestRename: (pal: Pal) => void;
  onRequestArchive: (pal: Pal) => void;
}) {
  const movePalToWorkspace = useAppStore((s) => s.movePalToWorkspace);
  const openCreateDialog = useAppStore((s) => s.openCreateDialog);
  const addPaneToWorkspace = useAppStore((s) => s.addPaneToWorkspace);
  const getPalTerminalCommand = useAppStore((s) => s.getPalTerminalCommand);
  const pals = useAppStore((s) => s.pals);
  const dot = attentionDot(pal);

  const otherWorkspaces = workspaces.filter((w) => w.id !== workspaceId);
  const activeWs = activeWorkspaceId
    ? workspaces.find((w) => w.id === activeWorkspaceId)
    : undefined;
  const canSplitIntoActive = Boolean(
    activeWs && !activeWs.memberIds.includes(pal.id),
  );

  const handleCopyResume = async () => {
    const cmd = await getPalTerminalCommand(pal.id);
    if (cmd && navigator.clipboard) {
      await navigator.clipboard.writeText(cmd).catch(() => {});
    }
  };

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="relative">
          {dropHint === "before" && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -top-0.5 right-2 left-2 z-20 h-[2px] rounded-full bg-[var(--accent)]"
            />
          )}
          <button
            type="button"
            data-slot="sidebar-agent-row"
            data-pal-id={pal.id}
            data-workspace-id={workspaceId ?? ""}
            data-drop-mode={dropHint ?? undefined}
            onPointerDown={(e) => onStartPointerDrag(e, pal)}
            onClick={onClick}
            title={activeWorkspaceId ? "点击打开，拖动可排序或拖入分屏" : "点击打开，拖动可排序"}
            className={cn(
              "group flex w-full cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-left transition-[color,background-color,box-shadow,transform,opacity] duration-150 ease-[var(--ease-soft)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] active:scale-[0.99]",
              nested && "pl-7",
              isDragging && "opacity-40",
              dropHint === "group" && "ring-2 ring-[var(--accent)] bg-[var(--accent)]/10",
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
            <span className="min-w-0 flex-1 truncate text-[13px]/[20px] font-medium">
              {pal.name}
            </span>
            {dropHint === "group" && (
              <span className="shrink-0 rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[10px]/[14px] font-medium text-[var(--ink-on-accent)]">
                建工作区
              </span>
            )}
            {pal.openInTerminal && !dropHint && (
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px]/[14px]">
                终端
              </Badge>
            )}
            {pal.pending > 0 && dropHint !== "group" && (
              <Badge
                variant="warning"
                className="px-1.5 py-0 text-[10px]/[14px] font-semibold tabular-nums"
              >
                {pal.pending}
              </Badge>
            )}
          </button>
          {dropHint === "after" && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-2 -bottom-0.5 left-2 z-20 h-[2px] rounded-full bg-[var(--accent)]"
            />
          )}
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent className="w-[196px]">
        <ContextMenuItem onClick={() => onRequestRename(pal)}>
          <Pencil className="size-3.5" />
          重命名…
        </ContextMenuItem>

        {canSplitIntoActive && activeWs && (
          <ContextMenuItem
            onClick={() => void addPaneToWorkspace(activeWs.id, pal.id)}
          >
            <Columns2 className="size-3.5" />
            在当前工作区并排
          </ContextMenuItem>
        )}

        <ContextMenuSub>
          <ContextMenuSubTrigger>
            <FolderInput className="size-3.5" />
            移入工作区
          </ContextMenuSubTrigger>
          <ContextMenuSubContent className="w-[180px]">
            {otherWorkspaces.map((ws) => (
              <ContextMenuItem
                key={ws.id}
                onClick={() => void movePalToWorkspace(pal.id, ws.id)}
              >
                <FolderKanban className="size-3.5" />
                <span className="truncate">{workspaceTitle(ws, pals)}</span>
              </ContextMenuItem>
            ))}
            {otherWorkspaces.length > 0 && <ContextMenuSeparator />}
            <ContextMenuItem
              onClick={() => openCreateDialog("workspace", undefined, [pal.id])}
            >
              <FolderPlus className="size-3.5" />
              新建工作区并加入
            </ContextMenuItem>
          </ContextMenuSubContent>
        </ContextMenuSub>

        {workspaceId && (
          <ContextMenuItem
            onClick={() => void movePalToWorkspace(pal.id, undefined)}
          >
            <LogOut className="size-3.5" />
            从工作区移出
          </ContextMenuItem>
        )}

        <ContextMenuItem onClick={() => void handleCopyResume()}>
          <Terminal className="size-3.5" />
          复制恢复命令
        </ContextMenuItem>

        <ContextMenuSeparator />

        <ContextMenuItem
          variant="destructive"
          onClick={() => onRequestArchive(pal)}
        >
          <Archive className="size-3.5" />
          归档…
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

/**
 * Left desktop sidebar:
 * - Single-line Palo row (no ball icon)
 * - 工作区 section (+ button, Radix Collapsible workspace & member agents, drag reorder, context menu)
 * - agent section (+ button, standalone agents + 已归档 N, drag reorder / group into workspace, context menu)
 * - Footer: 额度 Progress only (设备与设置已移至左上角顶栏)
 * (NO bottom + 新建, NO 好友)
 */
export function Sidebar({
  width,
  floating = false,
  onNavigate,
}: {
  width?: number;
  floating?: boolean;
  onNavigate?: () => void;
}) {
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
  const openLoginDialog = useAppStore((s) => s.openLoginDialog);
  const renamePal = useAppStore((s) => s.renamePal);
  const endPal = useAppStore((s) => s.endPal);
  const renameWorkspace = useAppStore((s) => s.renameWorkspace);
  const deleteWorkspace = useAppStore((s) => s.deleteWorkspace);
  const movePalToWorkspace = useAppStore((s) => s.movePalToWorkspace);
  const reorderSidebar = useAppStore((s) => s.reorderSidebar);
  const reorderWorkspaceMembers = useAppStore((s) => s.reorderWorkspaceMembers);
  const startWorkspaceDrag = useAppStore((s) => s.startWorkspaceDrag);
  const moveWorkspaceDrag = useAppStore((s) => s.moveWorkspaceDrag);
  const endWorkspaceDrag = useAppStore((s) => s.endWorkspaceDrag);

  const sidebarRef = React.useRef<HTMLElement>(null);
  const suppressClickRef = React.useRef(false);
  const [collapsedWs, setCollapsedWs] = React.useState<Record<string, boolean>>({});
  const [draggingId, setDraggingId] = React.useState<{
    kind: "agent" | "workspace";
    id: string;
  } | null>(null);
  const [dropHint, setDropHint] = React.useState<SidebarDropHint | null>(null);

  const [renameTarget, setRenameTarget] = React.useState<
    | { kind: "pal"; id: string; name: string }
    | { kind: "workspace"; id: string; name: string }
    | null
  >(null);
  const [renameDraft, setRenameDraft] = React.useState("");
  const [archiveTarget, setArchiveTarget] = React.useState<Pal | null>(null);
  const { t } = useI18n();
  const [deleteWsTarget, setDeleteWsTarget] = React.useState<Workspace | null>(null);

  const assistantName = settings?.assistantName || "Palo";
  const openPendingCount = pendingItems.filter((i) => i.status === "open").length;
  const activeWorkspaceId =
    activeView.kind === "workspace" ? activeView.workspaceId : undefined;

  const standalonePals = React.useMemo(() => {
    const loose = pals.filter((p) => !p.workspaceId);
    const rank = new Map(sessionOrder.map((id, i) => [id, i]));
    return [...loose].sort(
      (a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999),
    );
  }, [pals, sessionOrder]);

  const computeDropHint = (
    dragKind: "agent" | "workspace",
    dragId: string,
    dragWsId: string | undefined,
    clientX: number,
    clientY: number,
  ): SidebarDropHint | null => {
    const aside = sidebarRef.current;
    if (!aside) return null;
    const asideRect = aside.getBoundingClientRect();
    if (
      clientX < asideRect.left ||
      clientX > asideRect.right ||
      clientY < asideRect.top ||
      clientY > asideRect.bottom
    ) {
      return null;
    }

    const els = aside.querySelectorAll<HTMLElement>(
      dragKind === "workspace"
        ? "[data-slot='sidebar-workspace-row']"
        : "[data-slot='sidebar-agent-row'], [data-slot='sidebar-workspace-row']",
    );

    for (const el of els) {
      const rect = el.getBoundingClientRect();
      if (clientY < rect.top || clientY > rect.bottom) continue;
      const slot = el.dataset.slot;
      if (slot === "sidebar-workspace-row") {
        const wsId = el.dataset.wsId;
        if (!wsId || wsId === dragId) continue;
        if (dragKind === "workspace") {
          const z = classifyVerticalZone(clientY, rect, false);
          return { kind: "workspace", id: wsId, mode: z === "before" ? "before" : "after" };
        }
        if (dragWsId !== wsId) {
          return { kind: "workspace", id: wsId, mode: "into" };
        }
      } else if (slot === "sidebar-agent-row" && dragKind === "agent") {
        const targetPalId = el.dataset.palId;
        const targetWsId = el.dataset.workspaceId || undefined;
        if (!targetPalId || targetPalId === dragId) continue;
        if (!dragWsId && !targetWsId) {
          const z = classifyVerticalZone(clientY, rect, true);
          return {
            kind: "agent",
            id: targetPalId,
            workspaceId: undefined,
            mode: z === "center" ? "group" : z,
          };
        }
        if (dragWsId && targetWsId === dragWsId) {
          const z = classifyVerticalZone(clientY, rect, false);
          return {
            kind: "agent",
            id: targetPalId,
            workspaceId: targetWsId,
            mode: z === "before" ? "before" : "after",
          };
        }
      }
    }
    return null;
  };

  const handleStartAgentDrag = (
    e: React.PointerEvent<HTMLButtonElement>,
    pal: Pal,
  ) => {
    if (e.button !== 0 || floating) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const dot = attentionDot(pal);
    let dragging = false;
    let prevCursor = "";
    let prevSelect = "";
    let latestHint: SidebarDropHint | null = null;
    let externalActive = false;

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      if (dragging) {
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevSelect;
        setDraggingId(null);
        setDropHint(null);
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
        setDraggingId({ kind: "agent", id: pal.id });
      }

      const asideRect = sidebarRef.current?.getBoundingClientRect();
      const insideSidebar =
        asideRect != null &&
        ev.clientX >= asideRect.left &&
        ev.clientX <= asideRect.right;

      if (!insideSidebar && activeWorkspaceId) {
        setDropHint(null);
        latestHint = null;
        if (!externalActive) {
          externalActive = true;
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
        return;
      }

      if (externalActive) {
        externalActive = false;
        endWorkspaceDrag();
      }
      latestHint = computeDropHint(
        "agent",
        pal.id,
        pal.workspaceId,
        ev.clientX,
        ev.clientY,
      );
      setDropHint(latestHint);
    };

    const onUp = (ev: PointerEvent) => {
      const wasDragging = dragging;
      const wasExternal = externalActive;
      const hint = latestHint;
      cleanup();
      if (!wasDragging) return;

      if (wasExternal) {
        const drag = useAppStore.getState().workspaceDrag;
        if (drag) {
          window.dispatchEvent(
            new CustomEvent(WORKSPACE_DROP_EVENT, {
              detail: { drag, clientX: ev.clientX, clientY: ev.clientY },
            }),
          );
        }
        endWorkspaceDrag();
        return;
      }

      if (!hint) return;
      if (hint.kind === "workspace" && hint.mode === "into") {
        void movePalToWorkspace(pal.id, hint.id);
      } else if (hint.kind === "agent") {
        if (hint.mode === "group" && !pal.workspaceId && !hint.workspaceId) {
          openCreateDialog("workspace", undefined, [hint.id, pal.id]);
        } else if (!pal.workspaceId && !hint.workspaceId) {
          const currentIds = standalonePals.map((p) => p.id);
          const next = moveInList(currentIds, pal.id, hint.id, hint.mode === "after");
          void reorderSidebar("sessions", next);
        } else if (pal.workspaceId && hint.workspaceId === pal.workspaceId) {
          const ws = workspaces.find((w) => w.id === pal.workspaceId);
          if (ws) {
            const next = moveInList(ws.memberIds, pal.id, hint.id, hint.mode === "after");
            void reorderWorkspaceMembers(ws.id, next);
          }
        }
      }
    };

    const onCancel = () => {
      const wasExternal = externalActive;
      cleanup();
      if (wasExternal) endWorkspaceDrag();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const handleStartWorkspaceDrag = (
    e: React.PointerEvent<HTMLButtonElement>,
    ws: Workspace,
  ) => {
    if (e.button !== 0 || floating || workspaces.length <= 1) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let prevCursor = "";
    let prevSelect = "";
    let latestHint: SidebarDropHint | null = null;

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      if (dragging) {
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevSelect;
        setDraggingId(null);
        setDropHint(null);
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
        setDraggingId({ kind: "workspace", id: ws.id });
      }
      latestHint = computeDropHint("workspace", ws.id, undefined, ev.clientX, ev.clientY);
      setDropHint(latestHint);
    };

    const onUp = () => {
      const wasDragging = dragging;
      const hint = latestHint;
      cleanup();
      if (!wasDragging || !hint || hint.kind !== "workspace") return;
      const ids = workspaces.map((w) => w.id);
      const next = moveInList(ids, ws.id, hint.id, hint.mode === "after");
      void reorderSidebar("workspaces", next);
    };

    const onCancel = () => cleanup();

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const guardClick = (fn: () => void) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    fn();
    onNavigate?.();
  };

  const submitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    if (!renameTarget || !trimmed) return;
    if (renameTarget.kind === "pal") {
      await renamePal(renameTarget.id, trimmed);
    } else {
      await renameWorkspace(renameTarget.id, trimmed);
    }
    setRenameTarget(null);
  };

  const sessionLimit = usage?.limits.find((l) => l.group === "session");
  const weeklyLimit = usage?.limits.find((l) => l.kind === "weekly_all");
  const usedPct = sessionLimit?.used ?? weeklyLimit?.used ?? 0;

  return (
    <aside
      ref={sidebarRef}
      data-slot="sidebar"
      data-floating={floating ? "true" : undefined}
      style={width != null ? { width } : undefined}
      className={cn(
        "flex h-full shrink-0 flex-col gap-3 select-none",
        width == null && "w-[var(--sidebar-width)]",
        floating &&
          "rounded-[var(--r-sheet)] border border-[var(--ring-subtle)] bg-[var(--bg-chrome)] p-2.5 shadow-[var(--shadow-popover)]",
      )}
    >
      {/* Single-line Palo row (no ball icon) */}
      <div className="px-1 pt-0.5">
        <button
          type="button"
          onClick={() => guardClick(selectAssistant)}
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
          <span className="min-w-0 flex-1 truncate text-[13px]/[20px] font-medium">
            {assistantName}
          </span>
          {openPendingCount > 0 && (
            <Badge className="px-1.5 py-0 text-[10px]/[14px] font-semibold tabular-nums">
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
            <span className="text-[11px]/[16px] font-semibold tracking-wide text-[var(--ink-tertiary)]">
              {t("sidebar.workspaces")}
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("sidebar.newWorkspace")}
                  onClick={() => {
                    openCreateDialog("workspace");
                    onNavigate?.();
                  }}
                  className="size-5 text-[var(--ink-tertiary)]"
                >
                  <Plus className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">{t("sidebar.newWorkspace")}</TooltipContent>
            </Tooltip>
          </div>

          {workspaces.map((ws) => {
            const isExpanded = !collapsedWs[ws.id];
            const members = ws.memberIds
              .map((id) => pals.find((p) => p.id === id))
              .filter((p): p is Pal => Boolean(p));
            const wsActive =
              activeView.kind === "workspace" && activeView.workspaceId === ws.id;
            const wsDrop =
              dropHint?.kind === "workspace" && dropHint.id === ws.id
                ? dropHint.mode
                : null;
            const wsDragging =
              draggingId?.kind === "workspace" && draggingId.id === ws.id;

            return (
              <Collapsible
                key={ws.id}
                open={isExpanded}
                onOpenChange={(open) =>
                  setCollapsedWs((prev) => ({ ...prev, [ws.id]: !open }))
                }
                className="flex flex-col"
              >
                <ContextMenu>
                  <ContextMenuTrigger asChild>
                    <div className="relative">
                      {wsDrop === "before" && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute -top-0.5 right-2 left-2 z-20 h-[2px] rounded-full bg-[var(--accent)]"
                        />
                      )}
                      <div
                        data-slot="sidebar-workspace-row"
                        data-ws-id={ws.id}
                        data-drop-mode={wsDrop ?? undefined}
                        className={cn(
                          "group flex items-center gap-1 rounded-full px-2 py-1.5 transition-[color,background-color,box-shadow,opacity] duration-150",
                          wsDragging && "opacity-40",
                          wsDrop === "into" && "ring-2 ring-[var(--accent)] bg-[var(--accent)]/10",
                          wsActive
                            ? "bg-[var(--bg-sheet)] text-[var(--ink-primary)] shadow-[var(--shadow-tab)]"
                            : "text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]",
                        )}
                      >
                        <CollapsibleTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label={isExpanded ? t("sidebar.collapseWs") : t("sidebar.expandWs")}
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
                          onPointerDown={(e) => handleStartWorkspaceDrag(e, ws)}
                          onClick={() => guardClick(() => selectWorkspace(ws.id))}
                          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-full text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                        >
                          <FolderKanban
                            className={cn(
                              "h-3.5 w-3.5 shrink-0 transition-colors",
                              wsActive ? "text-[var(--accent)]" : "text-[var(--ink-tertiary)]",
                            )}
                          />
                          <span className="truncate text-[13px]/[20px] font-medium">
                            {workspaceTitle(ws, pals)}
                          </span>
                        </button>
                        <span className="pr-1 text-[11px]/[16px] tabular-nums text-[var(--ink-tertiary)]">
                          {wsDrop === "into" ? "移入" : members.length}
                        </span>
                      </div>
                      {wsDrop === "after" && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute right-2 -bottom-0.5 left-2 z-20 h-[2px] rounded-full bg-[var(--accent)]"
                        />
                      )}
                    </div>
                  </ContextMenuTrigger>

                  <ContextMenuContent className="w-[196px]">
                    <ContextMenuItem
                      onClick={() => {
                        setRenameDraft(ws.name);
                        setRenameTarget({ kind: "workspace", id: ws.id, name: ws.name });
                      }}
                    >
                      <Pencil className="size-3.5" />
                      重命名工作区…
                    </ContextMenuItem>
                    <ContextMenuItem
                      onClick={() => {
                        openCreateDialog("pal", ws.id);
                        onNavigate?.();
                      }}
                    >
                      <Plus className="size-3.5" />
                      新建 agent 到此工作区
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      variant="destructive"
                      onClick={() => setDeleteWsTarget(ws)}
                    >
                      <Trash2 className="size-3.5" />
                      解散工作区…
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>

                {members.length > 0 && (
                  <CollapsibleContent>
                    <div className="flex flex-col gap-0.5 pt-0.5">
                      {members.map((pal) => (
                        <AgentRow
                          key={pal.id}
                          pal={pal}
                          nested
                          workspaceId={ws.id}
                          workspaces={workspaces}
                          activeWorkspaceId={activeWorkspaceId}
                          isDragging={draggingId?.kind === "agent" && draggingId.id === pal.id}
                          dropHint={
                            dropHint?.kind === "agent" && dropHint.id === pal.id
                              ? dropHint.mode
                              : null
                          }
                          active={
                            activeView.kind === "pal" && activeView.palId === pal.id
                          }
                          onClick={() => guardClick(() => selectPal(pal.id))}
                          onStartPointerDrag={handleStartAgentDrag}
                          onRequestRename={(target) => {
                            setRenameDraft(target.name);
                            setRenameTarget({ kind: "pal", id: target.id, name: target.name });
                          }}
                          onRequestArchive={setArchiveTarget}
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
            <span className="text-[11px]/[16px] font-semibold tracking-wide text-[var(--ink-tertiary)]">
              {t("sidebar.agents")}
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("sidebar.newAgent")}
                  onClick={() => {
                    openCreateDialog("pal");
                    onNavigate?.();
                  }}
                  className="size-5 text-[var(--ink-tertiary)]"
                >
                  <Plus className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {t("sidebar.newAgent")} ({formatShortcut(["alt", "N"])})
              </TooltipContent>
            </Tooltip>
          </div>

          <div className="flex flex-col gap-0.5">
            {standalonePals.map((pal) => (
              <AgentRow
                key={pal.id}
                pal={pal}
                workspaces={workspaces}
                activeWorkspaceId={activeWorkspaceId}
                isDragging={draggingId?.kind === "agent" && draggingId.id === pal.id}
                dropHint={
                  dropHint?.kind === "agent" && dropHint.id === pal.id
                    ? dropHint.mode
                    : null
                }
                active={activeView.kind === "pal" && activeView.palId === pal.id}
                onClick={() => guardClick(() => selectPal(pal.id))}
                onStartPointerDrag={handleStartAgentDrag}
                onRequestRename={(target) => {
                  setRenameDraft(target.name);
                  setRenameTarget({ kind: "pal", id: target.id, name: target.name });
                }}
                onRequestArchive={setArchiveTarget}
              />
            ))}
          </div>

          {archivedCount > 0 && (
            <Button
              variant="ghost"
              onClick={() => {
                setArchivedOpen(true);
                onNavigate?.();
              }}
              className="mt-1 h-8 w-full justify-start gap-2 px-3 text-[12px]/[18px] font-normal text-[var(--ink-tertiary)] hover:text-[var(--ink-secondary)]"
            >
              <Archive className="size-3.5 shrink-0" />
              <span>{t("sidebar.archived", { n: archivedCount })}</span>
            </Button>
          )}
        </section>
      </div>

      {/* Footer: 额度 bar only (设备与设置已移至左上角顶栏) */}
      <div className="flex flex-col px-1 pb-0.5">
        {status?.auth?.state === "expired" ? (
          <button
            type="button"
            data-slot="sidebar-auth-expired"
            onClick={() => {
              openLoginDialog("again");
              onNavigate?.();
            }}
            className="flex w-full cursor-pointer flex-col gap-1 rounded-[18px] bg-[var(--status-waiting)]/14 p-3 text-left transition-[background-color,transform] duration-150 outline-none hover:bg-[var(--status-waiting)]/22 focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] active:scale-[0.99]"
          >
            <div className="flex items-center justify-between text-[12px]/[16px]">
              <span className="font-semibold text-[var(--ink-primary)]">
                {status.auth.signedOut ? t("sidebar.signedOut") : t("sidebar.authExpired")}
              </span>
              <span className="text-[var(--status-waiting)]">{t("sidebar.relogin")}</span>
            </div>
            <p className="text-[11px]/[16px] text-[var(--ink-tertiary)]">
              {t("sidebar.authExpiredHint")}
            </p>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setDevicesOpen(true);
              onNavigate?.();
            }}
            className="flex w-full cursor-pointer flex-col gap-2 rounded-[18px] bg-[var(--bg-subtle)]/90 p-3 text-left transition-[background-color,box-shadow,transform] duration-150 outline-none hover:bg-[var(--bg-sheet)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] active:scale-[0.99]"
          >
            <div className="flex items-center justify-between text-[11px]/[16px]">
              <span className="font-medium text-[var(--ink-secondary)]">
                {usage?.guard ? t("sidebar.quotaPaused") : t("sidebar.quota")}
              </span>
              <span className="tabular-nums text-[var(--ink-tertiary)]">
                {usage?.state === "limits" && usage.limits.length > 0
                  ? t("sidebar.quota5h", { n: usedPct })
                  : t("sidebar.quotaEmpty")}
              </span>
            </div>
            {usage?.state === "limits" && usage.limits.length > 0 && (
              <Progress
                value={Math.max(usedPct > 0 ? 4 : 0, usedPct)}
                indicatorClassName={
                  usedPct >= 85 || usage?.guard
                    ? "bg-[var(--status-waiting)]"
                    : undefined
                }
              />
            )}
          </button>
        )}
      </div>

      {/* Rename Dialog (shared for agent & workspace) */}
      <Dialog open={renameTarget !== null} onOpenChange={(o) => !o && setRenameTarget(null)}>
        <DialogContent className="sm:max-w-[380px]">
          <DialogHeader>
            <DialogTitle>
              {renameTarget?.kind === "workspace" ? "重命名工作区" : "重命名 agent"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void submitRename(e)} className="space-y-4">
            <Input
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              placeholder={renameTarget?.kind === "workspace" ? "输入工作区名称" : "输入 agent 名称"}
              maxLength={40}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setRenameTarget(null)}
              >
                取消
              </Button>
              <Button type="submit" disabled={!renameDraft.trim()}>
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Archive agent AlertDialog */}
      <AlertDialog open={archiveTarget !== null} onOpenChange={(o) => !o && setArchiveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>归档「{archiveTarget?.name}」？</AlertDialogTitle>
            <AlertDialogDescription>
              归档后它会移入「已归档」，对话历史完整保留，随时可以恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (archiveTarget) void endPal(archiveTarget.id);
                setArchiveTarget(null);
              }}
            >
              确认归档
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete workspace AlertDialog */}
      <AlertDialog open={deleteWsTarget !== null} onOpenChange={(o) => !o && setDeleteWsTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              解散「{deleteWsTarget ? workspaceTitle(deleteWsTarget, pals) : ""}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              只会解散这个分屏布局，工作区里的 agent 和对话记录都会完整保留在侧边栏中。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (deleteWsTarget) void deleteWorkspace(deleteWsTarget.id);
                setDeleteWsTarget(null);
              }}
            >
              解散工作区
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  );
}
