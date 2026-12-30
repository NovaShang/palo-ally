import * as React from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Code2,
  Columns2,
  Eye,
  Loader2,
  Pin,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { MarkdownContent } from "@/components/chat/MarkdownContent";
import { CodeMirrorEditor } from "@/components/inspector/CodeMirrorEditor";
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { WORKSPACE_DROP_EVENT } from "@/components/WorkspaceDragCapsule";
import { cn } from "@/lib/utils";
import type { FileScope, PaneTab } from "@/protocol/types";
import {
  previewKeyOf,
  useAppStore,
} from "@/store/appStore";

function detectRichKind(
  path: string,
  mediaType: string,
): "markdown" | "html" | "svg" | "image" | "code" {
  const lower = path.toLowerCase();
  if (lower.endsWith(".md") || lower.endsWith(".markdown") || mediaType === "text/markdown") {
    return "markdown";
  }
  if (lower.endsWith(".html") || lower.endsWith(".htm") || mediaType === "text/html") {
    return "html";
  }
  if (lower.endsWith(".svg") || mediaType === "image/svg+xml") {
    return "svg";
  }
  if (mediaType.startsWith("image/")) {
    return "image";
  }
  return "code";
}

export function FilePreviewPane({ tab }: { tab: PaneTab }) {
  const isArtifact = tab.kind === "artifact";
  const path =
    (tab.kind === "preview" || tab.kind === "artifact") && typeof tab.path === "string"
      ? tab.path
      : "";
  const scope: FileScope =
    tab.kind === "preview" && tab.scope
      ? (tab.scope as FileScope)
      : { kind: "palo" };
  const cacheKey = isArtifact
    ? previewKeyOf("artifact", path)
    : previewKeyOf("file", path, scope);

  const cached = useAppStore((s) => s.previewCache[cacheKey]);
  const dirty = useAppStore((s) => s.dirtyFiles[cacheKey]);
  const activeView = useAppStore((s) => s.activeView);
  const loadArtifactPreview = useAppStore((s) => s.loadArtifactPreview);
  const loadFilePreview = useAppStore((s) => s.loadFilePreview);
  const reloadFilePreview = useAppStore((s) => s.reloadFilePreview);
  const setFileDraft = useAppStore((s) => s.setFileDraft);
  const discardFileDraft = useAppStore((s) => s.discardFileDraft);
  const saveFileDraft = useAppStore((s) => s.saveFileDraft);
  const watchFile = useAppStore((s) => s.watchFile);
  const unwatchFile = useAppStore((s) => s.unwatchFile);
  const togglePinArtifact = useAppStore((s) => s.togglePinArtifact);
  const keepFileAsArtifact = useAppStore((s) => s.keepFileAsArtifact);
  const removeArtifact = useAppStore((s) => s.removeArtifact);
  const openDocumentInSplit = useAppStore((s) => s.openDocumentInSplit);
  const startWorkspaceDrag = useAppStore((s) => s.startWorkspaceDrag);
  const moveWorkspaceDrag = useAppStore((s) => s.moveWorkspaceDrag);
  const endWorkspaceDrag = useAppStore((s) => s.endWorkspaceDrag);

  const [loading, setLoading] = React.useState(!cached);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [isConflict, setIsConflict] = React.useState(false);
  const [keptNotice, setKeptNotice] = React.useState(false);
  const [savedNotice, setSavedNotice] = React.useState(false);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = React.useState(false);

  const richKind = cached
    ? detectRichKind(cached.path, cached.mediaType)
    : detectRichKind(path, "");
  const supportsRichPreview = richKind === "markdown" || richKind === "html" || richKind === "svg";
  const [viewMode, setViewMode] = React.useState<"preview" | "code">(
    supportsRichPreview ? "preview" : "code",
  );

  React.useEffect(() => {
    setViewMode(supportsRichPreview ? "preview" : "code");
  }, [cacheKey, supportsRichPreview]);

  React.useEffect(() => {
    if (cached) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setLoadError(null);
    const job = isArtifact
      ? loadArtifactPreview(path)
      : loadFilePreview(scope, path);
    void job
      .catch((err) => {
        if (alive) setLoadError(err instanceof Error ? err.message : "读取失败");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  // Watch active writable file & renew lease every 25s
  React.useEffect(() => {
    if (isArtifact || !path) return;
    void watchFile(scope, path);
    const interval = window.setInterval(() => {
      void watchFile(scope, path);
    }, 25_000);
    return () => {
      window.clearInterval(interval);
      void unwatchFile(scope, path);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  const displayContent = dirty ? dirty.content : cached?.content ?? "";
  const inWorkspace = activeView.kind === "workspace";
  const canSave = !isArtifact && Boolean(cached) && Boolean(dirty);

  const handleSave = async (force = false) => {
    if (!cached || isArtifact || !dirty || saving) return;
    setSaving(true);
    setSaveError(null);
    setIsConflict(false);
    try {
      await saveFileDraft(
        scope,
        cached.path,
        dirty.content,
        dirty.baseVersion ?? cached.version,
        force,
      );
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 1800);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "保存失败";
      setSaveError(msg);
      if (msg.includes("修改") || msg.includes("冲突")) {
        setIsConflict(true);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReload = async () => {
    if (isArtifact || !path) return;
    setSaveError(null);
    setIsConflict(false);
    await reloadFilePreview(scope, path);
  };

  const handleKeep = async () => {
    if (!cached || isArtifact) return;
    await keepFileAsArtifact(scope, cached.path, cached.title);
    setKeptNotice(true);
    window.setTimeout(() => setKeptNotice(false), 1800);
  };

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!inWorkspace || !cached || dirty || e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let prevCursor = "";
    let prevSelect = "";
    const docLeafId =
      cached.kind === "artifact" && cached.id
        ? `doc:artifact:${cached.id}`
        : `doc:${cached.path}`;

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
        prevCursor = document.body.style.cursor;
        prevSelect = document.body.style.userSelect;
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
        startWorkspaceDrag({
          sourceKind: "document",
          id: docLeafId,
          label: cached.title,
          isDoc: true,
          docPreview: cached,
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

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-[var(--ink-tertiary)]">
        <Loader2 className="size-4 animate-spin" />
      </div>
    );
  }

  if (loadError || !cached) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-[12px] text-[var(--ink-tertiary)]">
        <p>{loadError || "文件已不存在或暂不可读取"}</p>
      </div>
    );
  }

  const syncedRecently = Boolean(cached.syncedAt && Date.now() - cached.syncedAt < 6000);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5 p-3">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div
          onPointerDown={handleHeaderPointerDown}
          title={inWorkspace && !dirty ? "拖入分屏面板以并排查看" : undefined}
          className={cn(
            "min-w-0 flex-1 select-none",
            inWorkspace && !dirty && "cursor-grab active:cursor-grabbing",
          )}
        >
          <p className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
            {cached.title}
          </p>
          <p className="truncate font-mono text-[10.5px] text-[var(--ink-tertiary)]">
            {cached.path}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {supportsRichPreview && (
            <ToggleGroup
              type="single"
              variant="soft"
              size="sm"
              value={viewMode}
              onValueChange={(v) => {
                if (v === "preview" || v === "code") setViewMode(v);
              }}
              className="h-7 rounded-full bg-[var(--bg-subtle)] p-0.5"
            >
              <ToggleGroupItem
                value="preview"
                aria-label="预览模式"
                className="h-6 rounded-full px-2 text-[11px]"
              >
                <Eye className="size-3" />
              </ToggleGroupItem>
              <ToggleGroupItem
                value="code"
                aria-label={isArtifact ? "源码模式" : "编辑模式"}
                className="h-6 rounded-full px-2 text-[11px]"
              >
                <Code2 className="size-3" />
              </ToggleGroupItem>
            </ToggleGroup>
          )}

          {!isArtifact && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={keptNotice ? "soft" : "ghost"}
                  size="icon-xs"
                  aria-label="留存到成果"
                  onClick={() => void handleKeep()}
                >
                  {keptNotice ? (
                    <BookmarkCheck className="size-3.5 text-[var(--accent)]" />
                  ) : (
                    <BookmarkPlus className="size-3.5" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{keptNotice ? "已留存" : "留存到成果"}</TooltipContent>
            </Tooltip>
          )}

          {inWorkspace && !dirty && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="在分屏中打开"
                  onClick={() =>
                    void openDocumentInSplit(activeView.workspaceId, cached)
                  }
                >
                  <Columns2 className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>在分屏中打开</TooltipContent>
            </Tooltip>
          )}

          {isArtifact && cached.id && (
            <>
              <Button
                variant={cached.pinned ? "soft" : "ghost"}
                size="icon-xs"
                aria-label={cached.pinned ? "取消置顶" : "置顶"}
                onClick={() => void togglePinArtifact(cached.id!, !cached.pinned)}
              >
                <Pin className="size-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="删除成果"
                onClick={() => setConfirmRemoveOpen(true)}
                className="text-[var(--ink-tertiary)] hover:text-[var(--status-danger)]"
              >
                <Trash2 className="size-3.5" />
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Banners: external change / conflict / dirty / saved */}
      {!isArtifact && dirty?.externalChanged && !isConflict && (
        <div
          data-slot="external-change-banner"
          className="flex shrink-0 items-center justify-between gap-2 rounded-full bg-[var(--status-waiting)]/12 px-3 py-1.5 text-[11px] text-[var(--ink-primary)]"
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <AlertTriangle className="size-3.5 shrink-0 text-[var(--status-waiting)]" />
            磁盘上的文件已更新
          </span>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => void handleReload()}
            className="h-6 shrink-0 px-2 text-[11px]"
          >
            <RefreshCw className="size-3" />
            重新加载
          </Button>
        </div>
      )}

      {isConflict && (
        <div
          data-slot="file-conflict-banner"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[var(--status-danger-bg)] px-3 py-2 text-[11px] text-[var(--status-danger)]"
        >
          <span className="font-medium">保存冲突：文件已被外部修改</span>
          <div className="flex items-center gap-1.5">
            <Button size="xs" variant="secondary" onClick={() => void handleReload()} className="h-6 px-2 text-[11px]">
              重新加载
            </Button>
            <Button
              size="xs"
              variant="destructive"
              onClick={() => void handleSave(true)}
              className="h-6 bg-[var(--status-danger)] px-2 text-[11px] text-white hover:bg-[var(--status-danger)]/90"
            >
              覆盖保存
            </Button>
          </div>
        </div>
      )}

      {saveError && !isConflict && (
        <p className="shrink-0 px-1 text-[11px] text-[var(--status-danger)]">{saveError}</p>
      )}

      {!isArtifact && (dirty || savedNotice || syncedRecently) && !isConflict && (
        <div className="flex shrink-0 items-center justify-between gap-2 rounded-full bg-[var(--bg-subtle)] px-3 py-1 text-[11px]">
          {dirty ? (
            <>
              <span className="flex items-center gap-1.5 font-medium text-[var(--ink-primary)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                有未保存修改
              </span>
              <div className="flex items-center gap-1">
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => discardFileDraft(cacheKey)}
                  className="h-6 px-2 text-[11px]"
                >
                  放弃
                </Button>
                <Button
                  size="xs"
                  data-slot="file-save-btn"
                  disabled={!canSave || saving}
                  onClick={() => void handleSave(false)}
                  className="h-6 gap-1 px-2.5 text-[11px]"
                >
                  {saving ? <Loader2 className="size-3 animate-spin" /> : <Save className="size-3" />}
                  保存
                </Button>
              </div>
            </>
          ) : savedNotice ? (
            <span className="flex items-center gap-1 text-[var(--status-done)]">
              <Check className="size-3" />
              已保存
            </span>
          ) : (
            <span className="text-[var(--ink-tertiary)]">已同步最新改动</span>
          )}
        </div>
      )}

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-auto">
        {richKind === "image" ? (
          <div className="flex h-full items-center justify-center rounded-[16px] bg-[var(--bg-subtle)]/70 p-4">
            <img
              src={displayContent}
              alt={cached.title}
              className="max-h-[420px] max-w-full rounded-[12px] object-contain"
            />
          </div>
        ) : supportsRichPreview && viewMode === "preview" ? (
          richKind === "markdown" ? (
            <div className="soft-scroll h-full overflow-y-auto rounded-[16px] bg-[var(--bg-subtle)]/45 p-3.5 text-[13px]">
              <MarkdownContent text={displayContent} compact />
            </div>
          ) : richKind === "html" ? (
            <iframe
              title={cached.title}
              data-slot="html-rich-preview"
              srcDoc={displayContent}
              sandbox="allow-scripts"
              className="h-full min-h-[380px] w-full rounded-[16px] border border-[var(--ring-subtle)] bg-white"
            />
          ) : (
            <div
              data-slot="svg-rich-preview"
              className="flex h-full min-h-[260px] items-center justify-center overflow-auto rounded-[16px] border border-[var(--ring-subtle)] bg-[var(--bg-subtle)]/65 p-4"
            >
              <img
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(displayContent)}`}
                alt={cached.title}
                className="max-h-[420px] max-w-full"
              />
            </div>
          )
        ) : (
          <CodeMirrorEditor
            filename={cached.path}
            value={displayContent}
            readOnly={isArtifact}
            onChange={(next) => {
              if (!isArtifact) {
                setFileDraft(cacheKey, next, cached.version);
              }
            }}
            onSave={() => void handleSave(false)}
          />
        )}
      </div>

      {isArtifact && cached.id && (
        <AlertDialog open={confirmRemoveOpen} onOpenChange={setConfirmRemoveOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>移除成果「{cached.title}」？</AlertDialogTitle>
              <AlertDialogDescription>
                这只会把条目从「成果」列表移出，不会删除磁盘上的原始文件。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => void removeArtifact(cached.id!)}
              >
                确认移除
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
