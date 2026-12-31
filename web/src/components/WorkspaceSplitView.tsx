import * as React from "react";
import {
  Archive,
  Columns2,
  ExternalLink,
  FileCode2,
  LogOut,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PanelRightOpen,
  Plus,
  Rows2,
  X,
} from "lucide-react";
import { ChatSearchBar } from "@/components/chat/ChatSearchBar";
import { ConversationSurface } from "@/components/ConversationSurface";
import { PaloMark } from "@/components/PaloMark";
import {
  AssistantDetailPopover,
  PalDetailPopover,
} from "@/components/TopBar";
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
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WORKSPACE_DROP_EVENT } from "@/components/WorkspaceDragCapsule";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { LayoutNode, Pal, Workspace } from "@/protocol/types";
import {
  useAppStore,
  type WorkspaceDragState,
} from "@/store/appStore";
import {
  isDocumentLeaf,
  LayoutTree,
  PALO_PANE,
  type LayoutDivider,
  type PaneDropZone,
  type PaneRect,
} from "@/workbench/layoutTree";

const PANE_GAP = 10;
const MIN_COLUMN_WIDTH = 280;

function extractTopColumns(tree: LayoutNode | null): LayoutNode[] {
  if (!tree) return [];
  if (tree.type === "hsplit" && tree.children.length > 1) return tree.children;
  return [tree];
}

function buildCollapsedTree(columns: LayoutNode[], indices: number[]): LayoutNode | null {
  const picked = indices.map((i) => columns[i]).filter(Boolean);
  if (picked.length === 0) return null;
  if (picked.length === 1) {
    return { ...picked[0], x: 0, y: 0, w: 1, h: 1 };
  }
  const totalW = picked.reduce((sum, node) => sum + Math.max(node.w, 0.1), 0);
  let cursor = 0;
  const children = picked.map((node) => {
    const share = Math.max(node.w, 0.1) / totalW;
    const next = { ...node, x: cursor, y: 0, w: share, h: 1 };
    cursor += share;
    return next;
  });
  return { type: "hsplit", x: 0, y: 0, w: 1, h: 1, children };
}

function attentionDotColor(pal?: Pal): string {
  if (!pal) return "var(--status-idle)";
  switch (pal.attention) {
    case "waiting":
      return "var(--status-waiting)";
    case "working":
      return "var(--status-working)";
    case "done":
      return "var(--status-done)";
    default:
      return "var(--status-idle)";
  }
}

function paneSurfaceColor(pal?: Pal): string {
  if (!pal) return "var(--bg-sheet)";
  switch (pal.attention) {
    case "working":
      return "color-mix(in srgb, var(--status-working) 4%, var(--bg-sheet))";
    case "done":
      return "color-mix(in srgb, var(--status-done) 6%, var(--bg-sheet))";
    case "waiting":
      return "color-mix(in srgb, var(--status-waiting) 8%, var(--bg-sheet))";
    default:
      return "var(--bg-sheet)";
  }
}

interface PaneSplitChoicesProps {
  workspace: Workspace;
  targetId: string;
  horizontal: boolean;
  existingLeaves: string[];
}

function PaneSplitChoices({
  workspace,
  targetId,
  horizontal,
  existingLeaves,
}: PaneSplitChoicesProps) {
  const pals = useAppStore((s) => s.pals);
  const settings = useAppStore((s) => s.settings);
  const addPaneToWorkspace = useAppStore((s) => s.addPaneToWorkspace);
  const openCreateDialog = useAppStore((s) => s.openCreateDialog);

  const hasPalo = existingLeaves.includes(PALO_PANE);
  const candidates = pals.filter((p) => !existingLeaves.includes(p.id));
  const assistantName = settings?.assistantName || "Palo";

  return (
    <>
      {!hasPalo && (
        <DropdownMenuItem
          onClick={() =>
            void addPaneToWorkspace(workspace.id, PALO_PANE, {
              targetId,
              horizontal,
              before: false,
            })
          }
        >
          <PaloMark size={14} />
          {assistantName}
        </DropdownMenuItem>
      )}
      {candidates.slice(0, 8).map((p) => (
        <DropdownMenuItem
          key={p.id}
          onClick={() =>
            void addPaneToWorkspace(workspace.id, p.id, {
              targetId,
              horizontal,
              before: false,
            })
          }
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: attentionDotColor(p) }}
          />
          <span className="truncate">{p.name}</span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => openCreateDialog("pal", workspace.id)}>
        <Plus className="size-3.5" />
        新开一个 agent…
      </DropdownMenuItem>
    </>
  );
}

interface DocumentPaneCardProps {
  leafId: string;
  workspace: Workspace;
  existingLeaves: string[];
  isZoomed: boolean;
  isActive: boolean;
  canDrag: boolean;
  onStartDrag: (e: React.PointerEvent<HTMLDivElement>, info: { label: string; isDoc: true }) => void;
}

function DocumentPaneCard({
  leafId,
  workspace,
  existingLeaves,
  isZoomed,
  isActive,
  canDrag,
  onStartDrag,
}: DocumentPaneCardProps) {
  const cached = useAppStore((s) => s.docCache[leafId]);
  const loadDocumentLeaf = useAppStore((s) => s.loadDocumentLeaf);
  const openPreviewState = useAppStore((s) => s.openPreviewState);
  const toggleZoomPane = useAppStore((s) => s.toggleZoomPane);
  const removePaneFromWorkspace = useAppStore((s) => s.removePaneFromWorkspace);

  const [loading, setLoading] = React.useState(!cached);

  React.useEffect(() => {
    if (cached) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    void loadDocumentLeaf(leafId).finally(() => {
      if (alive) setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [cached, leafId, loadDocumentLeaf]);

  const title = cached?.title ?? leafId.split("/").pop() ?? "文档";

  return (
    <section
      data-slot="workspace-pane"
      data-pane-id={leafId}
      data-pane-kind="document"
      data-active={isActive ? "true" : undefined}
      style={{ ["--pane-surface" as string]: "var(--bg-sheet)" }}
      className="relative flex h-full w-full min-h-0 min-w-0 flex-col rounded-[var(--r-sheet)] bg-[var(--pane-surface)] shadow-[var(--shadow-sheet)] transition-[background-color] duration-250"
    >
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--r-sheet)]">
        <header className="relative z-20 flex h-[var(--pane-header-h)] shrink-0 items-center justify-between gap-2 px-[var(--pane-header-pad)] pt-1">
          <div
            data-slot="pane-drag-grip"
            onPointerDown={(e) => canDrag && onStartDrag(e, { label: title, isDoc: true })}
            title={canDrag ? "拖动以交换位置或停靠到其他面板边缘" : undefined}
            className={cn(
              "flex min-w-0 flex-1 items-center gap-2 select-none",
              canDrag && "cursor-grab active:cursor-grabbing",
            )}
          >
            <FileCode2 className="size-3.5 shrink-0 text-[var(--accent)]" />
            <span className="truncate text-[12px]/[18px] font-semibold text-[var(--ink-primary)]">
              {title}
            </span>
            {cached?.path && (
              <span className="hidden truncate font-mono text-[10px]/[14px] text-[var(--ink-tertiary)] xl:inline">
                {cached.path}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {isZoomed && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => toggleZoomPane(workspace.id, leafId)}
                className="h-6 gap-1 px-2 text-[11px]/[16px]"
              >
                <Minimize2 className="size-3" />
                还原分屏
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="面板菜单"
                  className="text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
                >
                  <MoreHorizontal className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Columns2 className="size-3.5" />
                    向右分出
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <PaneSplitChoices
                      workspace={workspace}
                      targetId={leafId}
                      horizontal
                      existingLeaves={existingLeaves}
                    />
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Rows2 className="size-3.5" />
                    向下分出
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <PaneSplitChoices
                      workspace={workspace}
                      targetId={leafId}
                      horizontal={false}
                      existingLeaves={existingLeaves}
                    />
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => toggleZoomPane(workspace.id, leafId)}>
                  {isZoomed ? (
                    <>
                      <Minimize2 className="size-3.5" />
                      还原分屏
                    </>
                  ) : (
                    <>
                      <Maximize2 className="size-3.5" />
                      放大成整页
                    </>
                  )}
                </DropdownMenuItem>
                {cached && (
                  <DropdownMenuItem onClick={() => openPreviewState(cached)}>
                    <PanelRightOpen className="size-3.5" />
                    在右侧栏打开
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => void removePaneFromWorkspace(workspace.id, leafId, false)}
                >
                  <X className="size-3.5" />
                  关闭卡片
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <div className="soft-scroll min-h-0 flex-1 overflow-auto px-3.5 pb-3.5 pt-1">
          {loading ? (
            <div className="flex h-full items-center justify-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
              正在读取文档…
            </div>
          ) : cached ? (
            cached.binary && !cached.mediaType.startsWith("image/") ? (
              <div className="flex h-full flex-col items-center justify-center gap-1.5 rounded-[16px] bg-[var(--bg-subtle)]/65 p-6 text-center text-[12px]/[18px] text-[var(--ink-secondary)]">
                <p className="font-semibold text-[var(--ink-primary)]">无法直接预览二进制文件</p>
                <p className="font-mono text-[11px]/[16px] text-[var(--ink-tertiary)]">
                  {cached.mediaType}
                </p>
              </div>
            ) : cached.truncated && !cached.content ? (
              <div className="flex h-full flex-col items-center justify-center gap-1.5 rounded-[16px] bg-[var(--bg-subtle)]/65 p-6 text-center text-[12px]/[18px] text-[var(--ink-secondary)]">
                <p className="font-semibold text-[var(--ink-primary)]">文件过大，暂不支持预览</p>
                <p className="text-[11px]/[16px] text-[var(--ink-tertiary)]">请使用本地编辑器打开</p>
              </div>
            ) : cached.mediaType.startsWith("image/") && cached.content ? (
              <div className="flex h-full items-center justify-center rounded-[16px] bg-[var(--bg-subtle)]/65 p-4">
                <img
                  src={cached.content}
                  alt={cached.title}
                  className="max-h-full max-w-full rounded-[12px] object-contain"
                />
              </div>
            ) : (
              <div className="flex min-h-full flex-col gap-2">
                {cached.truncated && (
                  <span className="inline-flex w-fit items-center rounded-full bg-[var(--status-waiting)]/15 px-2.5 py-0.5 text-[11px]/[16px] font-medium text-[var(--ink-primary)]">
                    已截断 · 只读
                  </span>
                )}
                <pre className="rounded-[16px] bg-[var(--bg-code)] p-3.5 font-mono text-[12px] leading-[18px] whitespace-pre-wrap break-words text-[var(--ink-primary)]">
                  {cached.content}
                </pre>
              </div>
            )
          ) : (
            <div className="flex h-full items-center justify-center rounded-[16px] bg-[var(--bg-subtle)]/70 p-6 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
              文件已不存在或暂不可读取
            </div>
          )}
        </div>
      </div>

      <div
        data-slot="pane-frame-ring"
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 z-30 rounded-[var(--r-sheet)] transition-[box-shadow] duration-150",
          existingLeaves.length > 1 && !isZoomed && isActive
            ? "pane-ring-active"
            : "pane-ring-idle",
        )}
      />
    </section>
  );
}

interface ChatPaneLeafProps {
  sessionId: string;
  workspace: Workspace;
  existingLeaves: string[];
  isZoomed: boolean;
  isActive: boolean;
  canDrag: boolean;
  onStartDrag: (
    e: React.PointerEvent<HTMLDivElement>,
    info: { label: string; dotColor?: string; isPalo?: boolean },
  ) => void;
}

function ChatPaneLeaf({
  sessionId,
  workspace,
  existingLeaves,
  isZoomed,
  isActive,
  canDrag,
  onStartDrag,
}: ChatPaneLeafProps) {
  const isPalo = sessionId === PALO_PANE;
  const pal = useAppStore((s) =>
    isPalo ? undefined : s.pals.find((p) => p.id === sessionId),
  );
  const assistantMessages = useAppStore((s) => s.messages);
  const palMessages = useAppStore((s) => s.palMessages[sessionId]);
  const streaming = useAppStore((s) =>
    isPalo ? s.streaming.assistant?.text : s.streaming[sessionId]?.text,
  );
  const convKey = isPalo ? "assistant" : sessionId;
  const chatSearchOpen = useAppStore((s) => s.chatSearchOpen);
  const status = useAppStore((s) => s.status);
  const settings = useAppStore((s) => s.settings);
  const hasMoreHistory = useAppStore((s) => s.hasMoreHistory[convKey] ?? false);
  const loadingHistory = useAppStore((s) => s.loadingHistory[convKey] ?? false);
  const loadOlderHistory = useAppStore((s) => s.loadOlderHistory);
  const loadPalHistory = useAppStore((s) => s.loadPalHistory);
  const sendAssistantMessage = useAppStore((s) => s.sendAssistantMessage);
  const sendPalMessage = useAppStore((s) => s.sendPalMessage);
  const stopAssistant = useAppStore((s) => s.stopAssistant);
  const stopPal = useAppStore((s) => s.stopPal);
  const handleNow = useAppStore((s) => s.handleNow);
  const withdrawQueued = useAppStore((s) => s.withdrawQueued);
  const selectPal = useAppStore((s) => s.selectPal);
  const toggleZoomPane = useAppStore((s) => s.toggleZoomPane);
  const removePaneFromWorkspace = useAppStore((s) => s.removePaneFromWorkspace);
  const endPal = useAppStore((s) => s.endPal);

  React.useEffect(() => {
    if (!isPalo && palMessages === undefined) {
      void loadPalHistory(sessionId);
    }
  }, [isPalo, loadPalHistory, palMessages, sessionId]);

  const [confirmArchiveOpen, setConfirmArchiveOpen] = React.useState(false);

  const isStreaming = Boolean(streaming);
  const isBusy = isPalo
    ? Boolean(status?.busy)
    : Boolean(pal && (pal.status === "busy" || pal.status === "starting"));
  const queued = isPalo ? status?.queued : pal?.queued;

  const title = isPalo ? settings?.assistantName || "Palo" : pal?.name ?? sessionId;
  const messages = isPalo ? assistantMessages : palMessages ?? [];
  const dotColor = isPalo
    ? status?.busy
      ? "var(--status-working)"
      : status?.online
        ? "var(--accent)"
        : "var(--status-idle)"
    : attentionDotColor(pal);

  const paneSurface = isPalo ? "var(--bg-sheet)" : paneSurfaceColor(pal);

  const statusTrigger = (
    <button
      type="button"
      aria-label={`${title} 详情`}
      className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
    >
      {isPalo ? (
        <PaloMark size={16} />
      ) : (
        <span
          className="h-2.5 w-2.5 rounded-full"
          style={{ backgroundColor: dotColor }}
        />
      )}
    </button>
  );

  return (
    <section
      data-slot="workspace-pane"
      data-pane-id={sessionId}
      data-pane-kind={isPalo ? "palo" : "pal"}
      data-active={isActive ? "true" : undefined}
      style={{ ["--pane-surface" as string]: paneSurface }}
      className="relative flex h-full w-full min-h-0 min-w-0 flex-col rounded-[var(--r-sheet)] bg-[var(--pane-surface)] shadow-[var(--shadow-sheet)] transition-[background-color] duration-250"
    >
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--r-sheet)]">
        {/* 38px / 10px X/Y concentric pane header */}
        <header className="pointer-events-none absolute top-0 right-0 left-0 z-20 flex h-[var(--pane-header-h)] items-center justify-between gap-1 px-[var(--pane-header-pad)] pt-1.5">
          <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-1.5">
            {isPalo ? (
              <AssistantDetailPopover name={title} align="start" trigger={statusTrigger} />
            ) : pal ? (
              <PalDetailPopover pal={pal} align="start" trigger={statusTrigger} />
            ) : (
              statusTrigger
            )}

            <div
              data-slot="pane-drag-grip"
              onPointerDown={(e) =>
                canDrag &&
                onStartDrag(e, {
                  label: title,
                  dotColor,
                  isPalo,
                })
              }
              title={canDrag ? "拖动以交换位置或停靠到其他面板边缘" : undefined}
              className={cn(
                "flex min-w-0 flex-1 items-center gap-1.5 rounded-full py-1 pr-2 select-none",
                canDrag && "cursor-grab active:cursor-grabbing",
              )}
            >
              <span className="truncate text-[12px]/[18px] font-semibold text-[var(--ink-primary)]">
                {title}
              </span>
              {pal && (
                <span className="hidden truncate font-mono text-[10px]/[14px] text-[var(--ink-tertiary)] xl:inline">
                  {pal.cwd.split("/").pop()}
                </span>
              )}
            </div>
          </div>

          <div className="pointer-events-auto flex shrink-0 items-center gap-1">
            {isZoomed && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => toggleZoomPane(workspace.id, sessionId)}
                className="h-6 gap-1 px-2 text-[11px]/[16px]"
              >
                <Minimize2 className="size-3" />
                还原分屏
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="面板菜单"
                  className="text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
                >
                  <MoreHorizontal className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Columns2 className="size-3.5" />
                    向右分出
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <PaneSplitChoices
                      workspace={workspace}
                      targetId={sessionId}
                      horizontal
                      existingLeaves={existingLeaves}
                    />
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <Rows2 className="size-3.5" />
                    向下分出
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <PaneSplitChoices
                      workspace={workspace}
                      targetId={sessionId}
                      horizontal={false}
                      existingLeaves={existingLeaves}
                    />
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => toggleZoomPane(workspace.id, sessionId)}>
                  {isZoomed ? (
                    <>
                      <Minimize2 className="size-3.5" />
                      还原分屏
                    </>
                  ) : (
                    <>
                      <Maximize2 className="size-3.5" />
                      放大成整页
                    </>
                  )}
                </DropdownMenuItem>
                {!isPalo && pal && (
                  <>
                    <DropdownMenuItem onClick={() => selectPal(pal.id)}>
                      <ExternalLink className="size-3.5" />
                      单独打开
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() =>
                        void removePaneFromWorkspace(workspace.id, sessionId, true)
                      }
                    >
                      <LogOut className="size-3.5" />
                      移出工作区
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => setConfirmArchiveOpen(true)}
                    >
                      <Archive className="size-3.5" />
                      归档…
                    </DropdownMenuItem>
                  </>
                )}
                {isPalo && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() =>
                        void removePaneFromWorkspace(workspace.id, PALO_PANE, false)
                      }
                    >
                      <LogOut className="size-3.5" />
                      从工作区移开
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {chatSearchOpen && isActive && (
          <div className="pointer-events-none absolute top-[44px] right-3 left-3 z-30 flex justify-center">
            <ChatSearchBar palId={isPalo ? undefined : pal?.id} />
          </div>
        )}

        <ConversationSurface
          convKey={convKey}
          palId={isPalo ? undefined : sessionId}
          variant="pane"
          messages={messages}
          streamingText={streaming}
          title={title}
          isBusy={isBusy}
          isStreaming={isStreaming}
          queued={queued}
          hasMoreHistory={hasMoreHistory}
          loadingHistory={loadingHistory}
          onLoadOlder={() => void loadOlderHistory(isPalo ? undefined : sessionId)}
          emptyHint={`给「${title}」发条消息`}
          onSend={(text, opts) =>
            isPalo
              ? sendAssistantMessage(text, opts)
              : sendPalMessage(sessionId, text, opts)
          }
          onStop={() => (isPalo ? stopAssistant() : stopPal(sessionId))}
          onHandleNow={() => handleNow(isPalo ? undefined : sessionId)}
          onWithdrawQueued={(qid) =>
            withdrawQueued(qid, isPalo ? undefined : sessionId)
          }
        />
      </div>

      <div
        data-slot="pane-frame-ring"
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 z-30 rounded-[var(--r-sheet)] transition-[box-shadow] duration-150",
          existingLeaves.length > 1 && !isZoomed && isActive
            ? "pane-ring-active"
            : "pane-ring-idle",
        )}
      />

      {!isPalo && pal && (
        <AlertDialog open={confirmArchiveOpen} onOpenChange={setConfirmArchiveOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>归档「{pal.name}」？</AlertDialogTitle>
              <AlertDialogDescription>
                归档后它将从侧边栏和工作区移入「已归档」，对话历史会保留，随时可以恢复。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => void endPal(pal.id)}
              >
                确认归档
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </section>
  );
}

interface DividerDragState {
  dividerId: string;
  path: number[];
  index: number;
  vertical: boolean;
  baseTree: LayoutNode;
  liveTree: LayoutNode;
}

interface DropTargetState {
  targetId: string;
  zone: PaneDropZone;
}

function pointInRect(p: { x: number; y: number }, r: PaneRect): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

function computeDropTarget(
  drag: WorkspaceDragState,
  point: { x: number; y: number },
  size: { width: number; height: number },
  frames: Record<string, PaneRect>,
): DropTargetState | null {
  if (point.x < 0 || point.y < 0 || point.x > size.width || point.y > size.height) {
    return null;
  }
  const entries = Object.entries(frames);
  if (drag.sourceKind === "pane") {
    const hit = entries.find(([id, r]) => id !== drag.id && pointInRect(point, r));
    if (!hit) return null;
    return { targetId: hit[0], zone: LayoutTree.classifyDropZone(point, hit[1]) };
  }
  const hit = entries.find(([, r]) => pointInRect(point, r));
  if (!hit) return null;
  const [targetId, rect] = hit;
  if (drag.sourceKind === "document" && frames[drag.id]) {
    return { targetId: drag.id, zone: "center" };
  }
  if (drag.sourceKind === "sidebar" && targetId === drag.id) {
    return { targetId: drag.id, zone: "center" };
  }
  return { targetId, zone: LayoutTree.edgeDropZone(point, rect) };
}

export function WorkspaceSplitView({ workspace }: { workspace: Workspace }) {
  const pals = useAppStore((s) => s.pals);
  const settings = useAppStore((s) => s.settings);
  const docCache = useAppStore((s) => s.docCache);
  const updateWorkspaceLayout = useAppStore((s) => s.updateWorkspaceLayout);
  const addPaneToWorkspace = useAppStore((s) => s.addPaneToWorkspace);
  const openDocumentInSplit = useAppStore((s) => s.openDocumentInSplit);
  const openCreateDialog = useAppStore((s) => s.openCreateDialog);
  const activePaneId = useAppStore((s) => s.activePanes[workspace.id]);
  const zoomedPaneId = useAppStore((s) => s.zoomedPanes[workspace.id] ?? null);
  const setActivePane = useAppStore((s) => s.setActivePane);
  const clearZoomPane = useAppStore((s) => s.clearZoomPane);
  const workspaceDrag = useAppStore((s) => s.workspaceDrag);
  const startWorkspaceDrag = useAppStore((s) => s.startWorkspaceDrag);
  const moveWorkspaceDrag = useAppStore((s) => s.moveWorkspaceDrag);
  const endWorkspaceDrag = useAppStore((s) => s.endWorkspaceDrag);

  const containerRef = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState({ width: 0, height: 0 });
  const [dividerDrag, setDividerDrag] = React.useState<DividerDragState | null>(null);
  const [dropTarget, setDropTarget] = React.useState<DropTargetState | null>(null);
  const [flashPaneId, setFlashPaneId] = React.useState<string | null>(null);
  const dividerRafRef = React.useRef<number | null>(null);
  const flashTimerRef = React.useRef<number | null>(null);

  const baseTree: LayoutNode | null = React.useMemo(() => {
    return LayoutTree.reconciled(workspace.layout, workspace.memberIds);
  }, [workspace.layout, workspace.memberIds]);

  const displayTree = dividerDrag?.liveTree ?? baseTree;
  const leaves = React.useMemo(
    () => (displayTree ? LayoutTree.leafOrder(displayTree) : []),
    [displayTree],
  );
  const effectiveActiveId =
    activePaneId && leaves.includes(activePaneId) ? activePaneId : leaves[0];
  const effectiveZoomId =
    zoomedPaneId && leaves.includes(zoomedPaneId) ? zoomedPaneId : null;
  const chatSearchOpen = useAppStore((s) => s.chatSearchOpen);
  const { t } = useI18n();

  // If search is opened while a document leaf is focused, focus the first chat leaf
  React.useEffect(() => {
    if (!chatSearchOpen) return;
    if (effectiveActiveId && !isDocumentLeaf(effectiveActiveId)) return;
    const firstChat = leaves.find((id) => !isDocumentLeaf(id));
    if (firstChat) {
      setActivePane(workspace.id, firstChat);
    }
  }, [chatSearchOpen, effectiveActiveId, leaves, setActivePane, workspace.id]);

  const columns = React.useMemo(
    () => extractTopColumns(displayTree),
    [displayTree],
  );
  const isColumnCollapsed =
    !effectiveZoomId &&
    !dividerDrag &&
    columns.length > 1 &&
    size.width > 0 &&
    size.width < columns.length * MIN_COLUMN_WIDTH;

  const visibleColIndices = React.useMemo(() => {
    if (!isColumnCollapsed) return columns.map((_, i) => i);
    const maxVisible = Math.max(1, Math.floor(size.width / MIN_COLUMN_WIDTH));
    const activeCol = Math.max(
      0,
      columns.findIndex((col) =>
        effectiveActiveId ? LayoutTree.leafOrder(col).includes(effectiveActiveId) : false,
      ),
    );
    const start = Math.max(
      0,
      Math.min(columns.length - maxVisible, activeCol - Math.floor((maxVisible - 1) / 2)),
    );
    return Array.from({ length: Math.min(maxVisible, columns.length) }, (_, k) => start + k);
  }, [columns, effectiveActiveId, isColumnCollapsed, size.width]);

  const renderTree = React.useMemo(
    () => (isColumnCollapsed ? buildCollapsedTree(columns, visibleColIndices) : displayTree),
    [columns, displayTree, isColumnCollapsed, visibleColIndices],
  );

  const visibleLeaves = React.useMemo(
    () => (renderTree ? LayoutTree.leafOrder(renderTree) : []),
    [renderTree],
  );

  const frames = React.useMemo(
    () =>
      renderTree && size.width > 0 && size.height > 0
        ? LayoutTree.paneFrames(renderTree, size.width, size.height, PANE_GAP)
        : {},
    [renderTree, size.height, size.width],
  );

  const dividers: LayoutDivider[] = React.useMemo(
    () => (!renderTree || effectiveZoomId || isColumnCollapsed ? [] : LayoutTree.dividers(renderTree)),
    [effectiveZoomId, isColumnCollapsed, renderTree],
  );

  // Refs for stable event listeners
  const stateRef = React.useRef({ baseTree, frames, size, dropTarget, dividerDrag });
  stateRef.current = { baseTree, frames, size, dropTarget, dividerDrag };

  // Measure canvas synchronously + observe resize
  React.useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setSize((prev) =>
        Math.abs(prev.width - rect.width) < 0.5 &&
        Math.abs(prev.height - rect.height) < 0.5
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  React.useEffect(() => {
    return () => {
      if (dividerRafRef.current != null) cancelAnimationFrame(dividerRafRef.current);
      if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const triggerFlash = React.useCallback((paneId: string) => {
    setFlashPaneId(paneId);
    if (flashTimerRef.current != null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlashPaneId(null), 650);
  }, []);

  // Recompute drop target whenever any workspaceDrag moves
  React.useEffect(() => {
    if (!workspaceDrag || effectiveZoomId) {
      setDropTarget(null);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const point = {
      x: workspaceDrag.clientX - rect.left,
      y: workspaceDrag.clientY - rect.top,
    };
    setDropTarget(computeDropTarget(workspaceDrag, point, size, frames));
  }, [effectiveZoomId, frames, size, workspaceDrag]);

  // Listen for unified drop event from pane headers, sidebar agents, or inspector documents
  React.useEffect(() => {
    const onDrop = (e: Event) => {
      const detail = (
        e as CustomEvent<{ drag: WorkspaceDragState; clientX: number; clientY: number }>
      ).detail;
      const el = containerRef.current;
      const { baseTree: curTree, frames: curFrames, size: curSize } = stateRef.current;
      if (!el || !curTree || effectiveZoomId) {
        setDropTarget(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      const point = { x: detail.clientX - rect.left, y: detail.clientY - rect.top };
      const target = computeDropTarget(detail.drag, point, curSize, curFrames);
      setDropTarget(null);
      if (!target) return;

      if (detail.drag.sourceKind === "pane") {
        const next = LayoutTree.applyDropZone(
          target.zone,
          detail.drag.id,
          target.targetId,
          curTree,
        );
        if (next) {
          void updateWorkspaceLayout(workspace.id, LayoutTree.resized(next));
          setActivePane(workspace.id, detail.drag.id);
        }
        return;
      }

      if (detail.drag.sourceKind === "sidebar") {
        if (curFrames[detail.drag.id] && target.targetId === detail.drag.id) {
          triggerFlash(detail.drag.id);
          setActivePane(workspace.id, detail.drag.id);
          return;
        }
        const dock = LayoutTree.dropZoneDock(target.zone);
        if (!dock) return;
        void addPaneToWorkspace(workspace.id, detail.drag.id, {
          targetId: target.targetId,
          horizontal: dock.horizontal,
          before: dock.before,
        });
        return;
      }

      if (detail.drag.sourceKind === "document" && detail.drag.docPreview) {
        if (curFrames[detail.drag.id]) {
          triggerFlash(detail.drag.id);
          setActivePane(workspace.id, detail.drag.id);
          return;
        }
        const dock = LayoutTree.dropZoneDock(target.zone);
        if (!dock) return;
        void openDocumentInSplit(workspace.id, detail.drag.docPreview, {
          targetId: target.targetId,
          horizontal: dock.horizontal,
          before: dock.before,
        });
      }
    };

    window.addEventListener(WORKSPACE_DROP_EVENT, onDrop);
    return () => window.removeEventListener(WORKSPACE_DROP_EVENT, onDrop);
  }, [
    addPaneToWorkspace,
    effectiveZoomId,
    openDocumentInSplit,
    setActivePane,
    triggerFlash,
    updateWorkspaceLayout,
    workspace.id,
  ]);

  // Keyboard shortcuts: Escape restores zoom, Alt+Left/Right or Cmd/Ctrl+[/] cycles panes
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (effectiveZoomId) {
          e.preventDefault();
          clearZoomPane(workspace.id);
        }
        return;
      }
      if (!displayTree || leaves.length <= 1 || effectiveZoomId) return;
      const isAltCycle =
        e.altKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        (e.key === "ArrowRight" || e.key === "ArrowLeft");
      const isBracketCycle =
        (e.metaKey || e.ctrlKey) && !e.altKey && (e.key === "]" || e.key === "[");
      if (!isAltCycle && !isBracketCycle) return;
      e.preventDefault();
      const previous = e.key === "ArrowLeft" || e.key === "[";
      const next = LayoutTree.neighbor(effectiveActiveId ?? leaves[0], previous, displayTree);
      if (next) setActivePane(workspace.id, next);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearZoomPane, displayTree, effectiveActiveId, effectiveZoomId, leaves, setActivePane, workspace.id]);

  // Mac-aligned divider drag (rAF throttled, commits once on release, Escape cancels)
  const startDividerDrag = (d: LayoutDivider, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !baseTree) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);

    const startBase = baseTree;
    const startPos = d.vertical ? e.clientX : e.clientY;
    const axisSize = d.vertical ? size.width : size.height;
    const minShare = Math.min(0.45, Math.max(0.12, 220 / Math.max(axisSize, 1)));
    let pendingTree = startBase;
    let moved = false;

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = d.vertical ? "col-resize" : "row-resize";
    document.body.style.userSelect = "none";

    setDividerDrag({
      dividerId: d.id,
      path: d.path,
      index: d.index,
      vertical: d.vertical,
      baseTree: startBase,
      liveTree: startBase,
    });

    const flush = () => {
      dividerRafRef.current = null;
      setDividerDrag((prev) => (prev ? { ...prev, liveTree: pendingTree } : null));
    };

    const onMove = (ev: PointerEvent) => {
      const cur = d.vertical ? ev.clientX : ev.clientY;
      const delta = (cur - startPos) / Math.max(axisSize, 1);
      pendingTree = LayoutTree.movingDivider(d.path, d.index, delta, startBase, minShare);
      moved = true;
      if (dividerRafRef.current == null) {
        dividerRafRef.current = requestAnimationFrame(flush);
      }
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      if (dividerRafRef.current != null) {
        cancelAnimationFrame(dividerRafRef.current);
        dividerRafRef.current = null;
      }
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
    };

    const onUp = () => {
      cleanup();
      setDividerDrag(null);
      if (moved) {
        void updateWorkspaceLayout(workspace.id, pendingTree);
      }
    };

    const onCancel = () => {
      cleanup();
      setDividerDrag(null);
    };

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onCancel();
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
  };

  // Mac-aligned pane header drag
  const startPaneDrag = (
    paneId: string,
    e: React.PointerEvent<HTMLDivElement>,
    info: { label: string; dotColor?: string; isPalo?: boolean; isDoc?: boolean },
  ) => {
    if (e.button !== 0 || effectiveZoomId || leaves.length <= 1) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let prevCursor = "";
    let prevSelect = "";

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
      if (dragging) {
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevSelect;
      }
    };

    const onMove = (ev: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
        dragging = true;
        prevCursor = document.body.style.cursor;
        prevSelect = document.body.style.userSelect;
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
        setActivePane(workspace.id, paneId);
        startWorkspaceDrag({
          sourceKind: "pane",
          id: paneId,
          label: info.label,
          dotColor: info.dotColor,
          isPalo: info.isPalo,
          isDoc: info.isDoc,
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
      if (wasDragging) {
        setDropTarget(null);
        endWorkspaceDrag();
      }
    };

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && dragging) {
        ev.preventDefault();
        onCancel();
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
  };

  const dropRect =
    dropTarget && frames[dropTarget.targetId]
      ? LayoutTree.dropHighlightRect(dropTarget.zone, frames[dropTarget.targetId])
      : null;
  const flashRect = flashPaneId ? frames[flashPaneId] ?? null : null;

  const describeColumn = (col: LayoutNode): { targetId: string; label: string; dotColor?: string; isPalo?: boolean; isDoc?: boolean } => {
    const colLeaves = LayoutTree.leafOrder(col);
    const targetId = colLeaves[0] ?? "";
    if (targetId === PALO_PANE) {
      return {
        targetId,
        label: settings?.assistantName || "Palo",
        dotColor: "var(--accent)",
        isPalo: true,
      };
    }
    if (isDocumentLeaf(targetId)) {
      return {
        targetId,
        label: docCache[targetId]?.title ?? targetId.split("/").pop() ?? "文档",
        isDoc: true,
      };
    }
    const pal = pals.find((p) => p.id === targetId);
    const baseLabel = pal?.name ?? targetId;
    return {
      targetId,
      label: colLeaves.length > 1 ? `${baseLabel} +${colLeaves.length - 1}` : baseLabel,
      dotColor: attentionDotColor(pal),
    };
  };

  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      {isColumnCollapsed && (
        <div
          data-slot="split-column-switcher"
          className="flex shrink-0 items-center gap-1.5 overflow-x-auto px-0.5 py-0.5"
        >
          <span className="shrink-0 px-1 text-[11px]/[16px] font-medium text-[var(--ink-tertiary)]">
            {t("ws.narrowCollapsed", {
              shown: visibleColIndices.length,
              total: columns.length,
            })}
          </span>
          {columns.map((col, idx) => {
            const info = describeColumn(col);
            const isVisible = visibleColIndices.includes(idx);
            const isFocused = effectiveActiveId
              ? LayoutTree.leafOrder(col).includes(effectiveActiveId)
              : false;
            return (
              <button
                key={info.targetId || idx}
                type="button"
                data-col-visible={isVisible ? "true" : "false"}
                data-col-active={isFocused ? "true" : "false"}
                onClick={() => setActivePane(workspace.id, info.targetId)}
                className={cn(
                  "flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[12px]/[18px] font-medium transition-[background-color,color,box-shadow] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
                  isFocused
                    ? "bg-[var(--bg-sheet)] text-[var(--ink-primary)] shadow-[var(--shadow-tab)]"
                    : isVisible
                      ? "bg-[var(--bg-subtle)] text-[var(--ink-primary)] hover:bg-[var(--bg-sheet)]/80"
                      : "bg-[var(--bg-subtle)]/70 text-[var(--ink-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]",
                )}
              >
                {info.isPalo ? (
                  <PaloMark size={13} />
                ) : info.isDoc ? (
                  <FileCode2 className="size-3 shrink-0 text-[var(--accent)]" />
                ) : (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: info.dotColor }}
                  />
                )}
                <span className="max-w-[140px] truncate">{info.label}</span>
              </button>
            );
          })}
        </div>
      )}

      <div
        ref={containerRef}
        data-slot="workspace-canvas"
        className="relative min-h-0 flex-1 w-full"
      >
        {!displayTree || leaves.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 rounded-[var(--r-sheet)] bg-[var(--bg-sheet)] shadow-[var(--shadow-sheet)]">
            <p className="text-[13px]/[20px] text-[var(--ink-tertiary)]">
              这个工作区还没有分屏面板
            </p>
            <Button size="sm" onClick={() => openCreateDialog("pal", workspace.id)}>
              <Plus className="size-3.5" />
              新建 agent
            </Button>
          </div>
        ) : (
          <>
            {leaves.map((leafId) => {
              const isZoomed = effectiveZoomId === leafId;
              const isHiddenByZoom = effectiveZoomId !== null && !isZoomed;
              if (!isZoomed && isColumnCollapsed && !visibleLeaves.includes(leafId)) {
                return null;
              }
              const frame = isZoomed
                ? { x: 0, y: 0, width: size.width, height: size.height }
                : frames[leafId];
              if (!frame) return null;

              const isBeingDragged =
                workspaceDrag?.sourceKind === "pane" && workspaceDrag.id === leafId;
              const isSwapTarget =
                dropTarget?.targetId === leafId && dropTarget.zone === "center";

              return (
                <div
                  key={leafId}
                  onPointerDownCapture={() => setActivePane(workspace.id, leafId)}
                  onFocusCapture={() => setActivePane(workspace.id, leafId)}
                  className={cn(
                    "absolute min-h-0 min-w-0 origin-center",
                    !dividerDrag &&
                      "transition-[left,top,width,height,transform,opacity] duration-200 ease-[var(--ease-soft)]",
                    isBeingDragged && "opacity-45",
                    isSwapTarget && "scale-[0.97]",
                    isHiddenByZoom && "pointer-events-none opacity-0",
                  )}
                  style={{
                    left: frame.x,
                    top: frame.y,
                    width: frame.width,
                    height: frame.height,
                    zIndex: isZoomed ? 25 : isSwapTarget ? 15 : 10,
                  }}
                >
                  {isDocumentLeaf(leafId) ? (
                    <DocumentPaneCard
                      leafId={leafId}
                      workspace={workspace}
                      existingLeaves={leaves}
                      isZoomed={isZoomed}
                      isActive={effectiveActiveId === leafId}
                      canDrag={!effectiveZoomId && !isColumnCollapsed && leaves.length > 1}
                      onStartDrag={(e, info) => startPaneDrag(leafId, e, info)}
                    />
                  ) : (
                    <ChatPaneLeaf
                      sessionId={leafId}
                      workspace={workspace}
                      existingLeaves={leaves}
                      isZoomed={isZoomed}
                      isActive={effectiveActiveId === leafId}
                      canDrag={!effectiveZoomId && !isColumnCollapsed && leaves.length > 1}
                      onStartDrag={(e, info) => startPaneDrag(leafId, e, info)}
                    />
                  )}
                </div>
              );
            })}

            {/* Divider handles positioned exactly in the 10px gutters */}
            {dividers.map((d) => {
              const isDraggingThis = dividerDrag?.dividerId === d.id;
              const style: React.CSSProperties = d.vertical
                ? {
                    left: Math.round(d.position * size.width) - PANE_GAP / 2,
                    top: Math.round(d.span[0] * size.height),
                    width: PANE_GAP,
                    height: Math.round((d.span[1] - d.span[0]) * size.height),
                  }
                : {
                    left: Math.round(d.span[0] * size.width),
                    top: Math.round(d.position * size.height) - PANE_GAP / 2,
                    width: Math.round((d.span[1] - d.span[0]) * size.width),
                    height: PANE_GAP,
                  };

              return (
                <div
                  key={d.id}
                  role="separator"
                  aria-orientation={d.vertical ? "vertical" : "horizontal"}
                  aria-label={d.vertical ? "调整左右分屏比例" : "调整上下分屏比例"}
                  data-slot="workspace-divider"
                  data-divider-id={d.id}
                  data-dragging={isDraggingThis ? "true" : undefined}
                  title="拖动调整比例，双击均分"
                  onPointerDown={(e) => startDividerDrag(d, e)}
                  onDoubleClick={(e) => {
                    e.preventDefault();
                    if (!baseTree) return;
                    void updateWorkspaceLayout(
                      workspace.id,
                      LayoutTree.equalizeDivider(d.path, d.index, baseTree),
                    );
                  }}
                  style={style}
                  className={cn(
                    "group absolute z-30 flex items-center justify-center touch-none select-none",
                    d.vertical ? "cursor-col-resize" : "cursor-row-resize",
                  )}
                >
                  <span
                    className={cn(
                      "rounded-full transition-[background-color,width,height] duration-150 ease-[var(--ease-soft)]",
                      d.vertical
                        ? isDraggingThis
                          ? "h-16 w-[4px] bg-[var(--accent)]"
                          : "h-11 w-[4px] bg-transparent group-hover:bg-[var(--ink-tertiary)]/45"
                        : isDraggingThis
                          ? "h-[4px] w-16 bg-[var(--accent)]"
                          : "h-[4px] w-11 bg-transparent group-hover:bg-[var(--ink-tertiary)]/45",
                    )}
                  />
                </div>
              );
            })}

            {/* Drop zone preview overlay (zero blur) */}
            {dropTarget && dropRect && dropTarget.zone === "center" && (
              <div
                data-slot="drop-preview-lift"
                aria-hidden="true"
                className="pointer-events-none absolute z-40 rounded-[var(--r-sheet)] border border-[var(--accent)]/60 bg-transparent shadow-[var(--shadow-popover)] transition-[left,top,width,height] duration-150 ease-[var(--ease-soft)]"
                style={{
                  left: dropRect.x + dropRect.width * 0.015,
                  top: dropRect.y + dropRect.height * 0.015,
                  width: dropRect.width * 0.97,
                  height: dropRect.height * 0.97,
                }}
              />
            )}

            {dropTarget && dropRect && dropTarget.zone !== "center" && (
              <div
                data-slot="drop-preview-edge"
                data-zone={dropTarget.zone}
                aria-hidden="true"
                className="pointer-events-none absolute z-40 rounded-[calc(var(--r-sheet)-6px)] border border-[var(--accent)]/50 bg-[var(--accent)]/12 transition-[left,top,width,height] duration-150 ease-[var(--ease-soft)]"
                style={{
                  left: dropRect.x + 6,
                  top: dropRect.y + 6,
                  width: Math.max(0, dropRect.width - 12),
                  height: Math.max(0, dropRect.height - 12),
                }}
              />
            )}

            {/* Flash overlay when dropping an already-present pane/doc */}
            {flashRect && (
              <div
                data-slot="pane-flash"
                aria-hidden="true"
                className="pointer-events-none absolute z-40 rounded-[var(--r-sheet)] border border-[var(--accent)]/65 bg-[var(--accent)]/6 animate-in fade-in-0 duration-150"
                style={{
                  left: flashRect.x,
                  top: flashRect.y,
                  width: flashRect.width,
                  height: flashRect.height,
                }}
              />
            )}
          </>
        )}
      </div>
    </main>
  );
}
