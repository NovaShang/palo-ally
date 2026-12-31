import * as React from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  FilePlus2,
  FileText,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { MemoryFile } from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

function formatBytes(n: number): string {
  if (n <= 0) return "0 B";
  if (n < 1024) return `${n} B`;
  return `${(n / 1024).toFixed(1)} KB`;
}

/**
 * Shared memory editor dialog for both Palo global memory (`SOUL.md`, `USER.md`, `memory/*`)
 * and per-agent project memory (`CLAUDE.md`, `memory/*`), with concurrent write conflict detection.
 */
export function MemoryEditorDialog() {
  const memoryDialog = useAppStore((s) => s.memoryDialog);
  const closeMemoryDialog = useAppStore((s) => s.closeMemoryDialog);
  const listMemory = useAppStore((s) => s.listMemory);
  const readMemory = useAppStore((s) => s.readMemory);
  const writeMemory = useAppStore((s) => s.writeMemory);

  const [files, setFiles] = React.useState<MemoryFile[]>([]);
  const [coreSize, setCoreSize] = React.useState<number>(0);
  const [activePath, setActivePath] = React.useState<string | null>(null);
  const [content, setContent] = React.useState("");
  const [originalContent, setOriginalContent] = React.useState("");
  const [baseUpdatedAt, setBaseUpdatedAt] = React.useState<number | undefined>(undefined);
  const [loadingList, setLoadingList] = React.useState(false);
  const [loadingFile, setLoadingFile] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [savedNotice, setSavedNotice] = React.useState(false);
  const [conflictError, setConflictError] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadFile = React.useCallback(
    async (path: string, agentId?: string) => {
      setActivePath(path);
      setLoadingFile(true);
      setConflictError(null);
      setError(null);
      setSavedNotice(false);
      try {
        const res = await readMemory(path, agentId);
        setContent(res.content);
        setOriginalContent(res.content);
        setBaseUpdatedAt(res.updatedAt);
      } catch (err) {
        setError(err instanceof Error ? err.message : "读取失败");
      } finally {
        setLoadingFile(false);
      }
    },
    [readMemory],
  );

  const refreshList = React.useCallback(
    async (keepPath?: string | null) => {
      setLoadingList(true);
      setError(null);
      try {
        const res = await listMemory(memoryDialog.agentId);
        setFiles(res.files);
        setCoreSize(res.coreSize ?? 0);
        const nextPath =
          keepPath && res.files.some((f) => f.path === keepPath)
            ? keepPath
            : res.files[0]?.path ?? null;
        if (nextPath) {
          await loadFile(nextPath, memoryDialog.agentId);
        } else {
          setActivePath(null);
          setContent("");
          setOriginalContent("");
          setBaseUpdatedAt(undefined);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "无法读取记忆列表");
      } finally {
        setLoadingList(false);
      }
    },
    [listMemory, loadFile, memoryDialog.agentId],
  );

  React.useEffect(() => {
    if (memoryDialog.open) {
      void refreshList();
    }
  }, [memoryDialog.open, memoryDialog.agentId, refreshList]);

  const dirty = activePath !== null && content !== originalContent;

  const handleSave = async (force = false) => {
    if (!activePath) return;
    setSaving(true);
    setConflictError(null);
    setError(null);
    setSavedNotice(false);
    try {
      const res = await writeMemory(
        activePath,
        content,
        force ? undefined : baseUpdatedAt,
        memoryDialog.agentId,
      );
      setOriginalContent(content);
      setBaseUpdatedAt(res.updatedAt);
      setSavedNotice(true);
      const listRes = await listMemory(memoryDialog.agentId);
      setFiles(listRes.files);
      setCoreSize(listRes.coreSize ?? 0);
      window.setTimeout(() => setSavedNotice(false), 1800);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "保存失败";
      if (msg.includes("改过") || msg.includes("conflict") || msg.includes("modified")) {
        setConflictError(msg);
      } else {
        setError(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  const coreFiles = files.filter((f) => f.scope === "core");
  const autoFiles = files.filter((f) => f.scope === "auto");

  const renderFileItem = (file: MemoryFile) => {
    const selected = file.path === activePath;
    return (
      <button
        key={file.path}
        type="button"
        data-slot="memory-file-item"
        onClick={() => void loadFile(file.path, memoryDialog.agentId)}
        className={cn(
          "flex w-full cursor-pointer items-center gap-2 rounded-full px-2.5 py-1.5 text-left text-[13px]/[20px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
          selected
            ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
            : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]",
        )}
      >
        {file.missing ? (
          <FilePlus2 className="size-3.5 shrink-0 opacity-80" />
        ) : (
          <FileText className="size-3.5 shrink-0 opacity-80" />
        )}
        <span className="min-w-0 flex-1 truncate font-mono text-[12px]/[16px]">
          {file.path}
        </span>
        {file.missing ? (
          <Badge variant="secondary" className="px-1.5 py-0 text-[10px]/[14px]">
            新建
          </Badge>
        ) : (
          <span className="shrink-0 text-[10px]/[14px] tabular-nums text-[var(--ink-tertiary)]">
            {formatBytes(file.size)}
          </span>
        )}
      </button>
    );
  };

  return (
    <Dialog
      open={memoryDialog.open}
      onOpenChange={(open) => {
        if (!open) closeMemoryDialog();
      }}
    >
      <DialogContent
        data-slot="memory-editor-dialog"
        className="flex h-[600px] w-[calc(100%-2rem)] sm:max-w-[780px] flex-col gap-0 overflow-hidden rounded-[24px] p-0"
      >
        <DialogHeader className="px-5 pt-5 pb-3">
          <div className="flex items-center justify-between gap-2 pr-6">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                <BookOpen className="size-3.5" />
              </span>
              <div>
                <DialogTitle className="text-[15px]/[22px]">{memoryDialog.title}</DialogTitle>
                <DialogDescription className="text-[12px]/[18px]">
                  核心记忆 {formatBytes(coreSize)} · 保存时自动检测并发修改冲突
                </DialogDescription>
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 gap-3 px-5 pb-5">
          {/* File list sidebar */}
          <div className="soft-scroll flex w-[216px] shrink-0 flex-col gap-3 overflow-y-auto rounded-[16px] bg-[var(--bg-subtle)]/70 p-2.5">
            {loadingList ? (
              <div className="flex items-center gap-2 p-2 text-[12px]/[18px] text-[var(--ink-tertiary)]">
                <Loader2 className="size-3.5 animate-spin" />
                正在加载…
              </div>
            ) : (
              <>
                {coreFiles.length > 0 && (
                  <div className="space-y-1">
                    <p className="px-2 text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
                      核心记忆
                    </p>
                    {coreFiles.map(renderFileItem)}
                  </div>
                )}
                {autoFiles.length > 0 && (
                  <div className="space-y-1">
                    <p className="px-2 text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
                      自动记忆
                    </p>
                    {autoFiles.map(renderFileItem)}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Editor panel */}
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-mono text-[13px]/[20px] font-semibold text-[var(--ink-primary)]">
                  {activePath ?? "未选择文件"}
                </span>
                {dirty && (
                  <Badge variant="warning" className="px-1.5 py-0 text-[10px]/[14px]">
                    未保存
                  </Badge>
                )}
                {savedNotice && (
                  <span className="inline-flex items-center gap-1 text-[12px]/[16px] text-[var(--status-done)]">
                    <Check className="size-3" />
                    已保存
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={!activePath || loadingFile}
                  onClick={() => activePath && void loadFile(activePath, memoryDialog.agentId)}
                  className="text-[var(--ink-secondary)]"
                >
                  <RefreshCw className="size-3" />
                  重新加载
                </Button>
                <Button
                  type="button"
                  size="xs"
                  data-slot="memory-save-btn"
                  disabled={!activePath || saving || loadingFile || !dirty}
                  onClick={() => void handleSave(false)}
                >
                  {saving && <Loader2 className="size-3 animate-spin" />}
                  保存
                </Button>
              </div>
            </div>

            {conflictError && (
              <div
                data-slot="memory-conflict-banner"
                className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[var(--status-warning-bg)] px-3 py-2 text-[12px]/[18px] text-[var(--status-waiting)]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  {conflictError}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    className="h-6 bg-[var(--bg-sheet)] px-2 text-[11px]/[16px]"
                    onClick={() => activePath && void loadFile(activePath, memoryDialog.agentId)}
                  >
                    载入最新
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    className="h-6 px-2 text-[11px]/[16px]"
                    onClick={() => void handleSave(true)}
                  >
                    覆盖保存
                  </Button>
                </div>
              </div>
            )}

            {error && (
              <p className="px-1 text-[12px]/[18px] text-[var(--status-danger)]">{error}</p>
            )}

            <Textarea
              data-slot="memory-editor-textarea"
              value={content}
              disabled={!activePath || loadingFile}
              onChange={(e) => {
                setContent(e.target.value);
                setSavedNotice(false);
              }}
              placeholder={loadingFile ? "正在读取内容…" : "写下希望记住的规则或偏好…"}
              className="soft-scroll min-h-0 flex-1 resize-none rounded-[16px] bg-[var(--bg-code)] p-3.5 font-mono text-[13px]/[20px] ring-1 ring-[var(--ring-subtle)] focus-visible:ring-[1.5px] focus-visible:ring-[var(--ring-focus)]"
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
