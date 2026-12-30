import * as React from "react";
import {
  ArrowUp,
  Check,
  Clock,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  Star,
  X,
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type {
  FolderBrowseResult,
  OwnerFolder,
  RecentFolder,
} from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

const DEFAULT_CWD = "/Users/demo/code/site";

export function CreateAgentDialog() {
  const createDialog = useAppStore((s) => s.createDialog);
  const workspaces = useAppStore((s) => s.workspaces);
  const closeCreateDialog = useAppStore((s) => s.closeCreateDialog);
  const createWorkspace = useAppStore((s) => s.createWorkspace);
  const createPal = useAppStore((s) => s.createPal);
  const loadRecentFolders = useAppStore((s) => s.loadRecentFolders);
  const listFavoriteFolders = useAppStore((s) => s.listFavoriteFolders);
  const browseFolders = useAppStore((s) => s.browseFolders);
  const addFavoriteFolder = useAppStore((s) => s.addFavoriteFolder);
  const removeFavoriteFolder = useAppStore((s) => s.removeFavoriteFolder);

  const [name, setName] = React.useState("");
  const [cwd, setCwd] = React.useState(DEFAULT_CWD);
  const [firstTask, setFirstTask] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const [recentFolders, setRecentFolders] = React.useState<RecentFolder[]>([]);
  const [favoriteFolders, setFavoriteFolders] = React.useState<OwnerFolder[]>([]);
  const [browserOpen, setBrowserOpen] = React.useState(false);
  const [browseState, setBrowseState] = React.useState<FolderBrowseResult | null>(null);
  const [showHidden, setShowHidden] = React.useState(false);
  const [browseError, setBrowseError] = React.useState<string | null>(null);

  const isWorkspace = createDialog.mode === "workspace";
  const targetWorkspace = createDialog.workspaceId
    ? workspaces.find((w) => w.id === createDialog.workspaceId)
    : undefined;

  React.useEffect(() => {
    if (!createDialog.open) return;
    setName("");
    setFirstTask("");
    setCwd(DEFAULT_CWD);
    setBrowserOpen(false);
    setBrowseError(null);
    if (createDialog.mode === "pal") {
      void Promise.all([loadRecentFolders(), listFavoriteFolders()]).then(
        ([recent, favs]) => {
          setRecentFolders(recent);
          setFavoriteFolders(favs);
          if (recent[0]?.path) setCwd(recent[0].path);
        },
      );
    }
  }, [createDialog.open, createDialog.mode, listFavoriteFolders, loadRecentFolders]);

  const openBrowseAt = React.useCallback(
    async (path?: string, hidden = showHidden) => {
      setBrowseError(null);
      try {
        const res = await browseFolders(path, hidden);
        setBrowseState(res);
      } catch (err) {
        setBrowseError(err instanceof Error ? err.message : "无法读取该目录");
      }
    },
    [browseFolders, showHidden],
  );

  const handleToggleBrowser = () => {
    const next = !browserOpen;
    setBrowserOpen(next);
    if (next) {
      void openBrowseAt(cwd || "/Users/demo", showHidden);
    }
  };

  const handleToggleHidden = () => {
    const next = !showHidden;
    setShowHidden(next);
    if (browseState) {
      void openBrowseAt(browseState.path, next);
    }
  };

  const handleToggleFavorite = async (path: string) => {
    const existing = favoriteFolders.find((f) => f.path === path);
    if (existing) {
      await removeFavoriteFolder(existing.id);
      setFavoriteFolders((prev) => prev.filter((f) => f.id !== existing.id));
    } else {
      try {
        const added = await addFavoriteFolder(path);
        setFavoriteFolders((prev) =>
          prev.some((f) => f.id === added.id) ? prev : [...prev, added],
        );
      } catch (err) {
        setBrowseError(err instanceof Error ? err.message : "无法收藏此目录");
      }
    }
  };

  const canSubmit = isWorkspace
    ? Boolean(name.trim()) && !submitting
    : !submitting && Boolean(cwd.trim() || name.trim() || firstTask.trim());

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      if (isWorkspace) {
        await createWorkspace(name.trim());
      } else {
        await createPal({
          name: name.trim(),
          cwd: cwd.trim() || DEFAULT_CWD,
          workspaceId: createDialog.workspaceId,
          text: firstTask.trim() || undefined,
        });
      }
      closeCreateDialog();
    } finally {
      setSubmitting(false);
    }
  };

  const handleFormKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const favPathSet = new Set(favoriteFolders.map((f) => f.path));
  const currentBrowseIsFav = browseState ? favPathSet.has(browseState.path) : false;

  return (
    <Dialog open={createDialog.open} onOpenChange={(o) => !o && closeCreateDialog()}>
      <DialogContent
        className={cn(
          "w-[calc(100%-2rem)]",
          isWorkspace ? "sm:max-w-[420px]" : "sm:max-w-[500px]",
        )}
      >
        <DialogHeader>
          <DialogTitle>
            {isWorkspace
              ? "新建工作区"
              : targetWorkspace
                ? `在「${targetWorkspace.name}」新建 agent`
                : "新建 agent"}
          </DialogTitle>
          <DialogDescription>
            {isWorkspace
              ? "把多个相关的 agent 平铺在同一个分屏画布中协作。"
              : "创建一个独立会话，随时跟进某个目录的任务（⌘↩ 快速创建）。"}
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          onKeyDown={handleFormKeyDown}
          className="space-y-3.5 pt-1"
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="create-name"
                className="block text-[12px] font-semibold text-[var(--ink-secondary)]"
              >
                {isWorkspace ? "名称" : "名称（可选）"}
              </label>
              {!isWorkspace && (
                <span className="text-[11px] text-[var(--ink-tertiary)]">
                  留空按第一句话自动起名
                </span>
              )}
            </div>
            <Input
              id="create-name"
              autoFocus
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isWorkspace ? "例如：移动端重构" : "留空自动起名，例如：文档校对"}
              className="h-9"
            />
          </div>

          {!isWorkspace && (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="create-cwd"
                    className="block text-[12px] font-semibold text-[var(--ink-secondary)]"
                  >
                    工作目录
                  </label>
                  <Button
                    type="button"
                    variant={browserOpen ? "soft" : "ghost"}
                    size="xs"
                    data-slot="toggle-folder-browser"
                    onClick={handleToggleBrowser}
                    className="gap-1 text-[11px]"
                  >
                    <FolderOpen className="size-3" />
                    {browserOpen ? "收起目录浏览" : "浏览主机目录"}
                  </Button>
                </div>

                <Input
                  id="create-cwd"
                  type="text"
                  value={cwd}
                  onChange={(e) => setCwd(e.target.value)}
                  className="h-9 font-mono text-[12px]"
                />

                {(favoriteFolders.length > 0 || recentFolders.length > 0) && (
                  <div className="space-y-1.5">
                    {favoriteFolders.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--ink-tertiary)]">
                          <Star className="size-2.5" />
                          常用
                        </span>
                        {favoriteFolders.map((f) => {
                          const active = cwd === f.path;
                          return (
                            <span
                              key={f.id}
                              className={cn(
                                "group inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                                active
                                  ? "bg-[var(--accent)] text-[var(--ink-on-accent)]"
                                  : "bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]",
                              )}
                            >
                              <button
                                type="button"
                                onClick={() => setCwd(f.path)}
                                title={f.path}
                                className="cursor-pointer outline-none"
                              >
                                {f.name}
                              </button>
                              <button
                                type="button"
                                aria-label={`移除常用目录 ${f.name}`}
                                onClick={() => void handleToggleFavorite(f.path)}
                                className={cn(
                                  "cursor-pointer rounded-full p-0.5 opacity-60 hover:opacity-100",
                                  active && "text-[var(--ink-on-accent)]",
                                )}
                              >
                                <X className="size-2.5" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {recentFolders.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--ink-tertiary)]">
                          <Clock className="size-2.5" />
                          最近
                        </span>
                        {recentFolders.slice(0, 5).map((f) => {
                          const active = cwd === f.path;
                          return (
                            <button
                              key={f.path}
                              type="button"
                              onClick={() => setCwd(f.path)}
                              title={f.path}
                              className={cn(
                                "inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                                active
                                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                                  : "bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]",
                              )}
                            >
                              <Folder className="size-2.5 opacity-70" />
                              {f.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {browserOpen && (
                  <div
                    data-slot="remote-folder-browser"
                    className="space-y-2 rounded-[18px] border border-[var(--ring-subtle)] bg-[var(--bg-subtle)]/70 p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label="返回上级目录"
                          disabled={!browseState?.parent}
                          onClick={() =>
                            browseState?.parent && void openBrowseAt(browseState.parent)
                          }
                        >
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <span className="truncate font-mono text-[11px] text-[var(--ink-secondary)]">
                          {browseState?.path ?? "/Users/demo"}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={showHidden ? "隐藏点目录" : "显示隐藏目录"}
                          title={showHidden ? "隐藏点目录" : "显示隐藏目录"}
                          onClick={handleToggleHidden}
                        >
                          {showHidden ? (
                            <Eye className="size-3.5 text-[var(--accent)]" />
                          ) : (
                            <EyeOff className="size-3.5 text-[var(--ink-tertiary)]" />
                          )}
                        </Button>
                        {browseState && (
                          <Button
                            type="button"
                            variant={currentBrowseIsFav ? "soft" : "ghost"}
                            size="xs"
                            onClick={() => void handleToggleFavorite(browseState.path)}
                            className="h-6 gap-1 px-2 text-[11px]"
                          >
                            <Star
                              className={cn(
                                "size-3",
                                currentBrowseIsFav && "fill-current text-[var(--accent)]",
                              )}
                            />
                            {currentBrowseIsFav ? "已收藏" : "收藏"}
                          </Button>
                        )}
                      </div>
                    </div>

                    {browseError ? (
                      <p className="px-2 py-3 text-center text-[11px] text-[var(--status-danger)]">
                        {browseError}
                      </p>
                    ) : (
                      <div className="soft-scroll max-h-[150px] space-y-0.5 overflow-y-auto pr-0.5">
                        {browseState && browseState.entries.length === 0 ? (
                          <p className="py-4 text-center text-[11px] text-[var(--ink-tertiary)]">
                            此目录下没有子目录
                          </p>
                        ) : (
                          browseState?.entries.map((entry) => {
                            const fullPath = `${browseState.path.replace(/\/+$/, "")}/${entry.name}`;
                            return (
                              <button
                                key={entry.name}
                                type="button"
                                onClick={() => void openBrowseAt(fullPath)}
                                className="flex w-full cursor-pointer items-center gap-2 rounded-full px-2.5 py-1 text-left text-[12px] text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-sheet)]"
                              >
                                <Folder className="size-3.5 shrink-0 text-[var(--accent)]/80" />
                                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                                {favPathSet.has(fullPath) && (
                                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                                    常用
                                  </Badge>
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}

                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="xs"
                        variant="secondary"
                        disabled={!browseState}
                        onClick={() => {
                          if (!browseState) return;
                          setCwd(browseState.path);
                          setBrowserOpen(false);
                        }}
                        className="gap-1"
                      >
                        <Check className="size-3" />
                        选择当前目录
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="create-task"
                  className="block text-[12px] font-semibold text-[var(--ink-secondary)]"
                >
                  第一句话（可选）
                </label>
                <Textarea
                  id="create-task"
                  rows={2}
                  value={firstTask}
                  onChange={(e) => setFirstTask(e.target.value)}
                  placeholder="直接告诉它第一步要做什么…"
                  className="min-h-[68px] resize-none"
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={closeCreateDialog}>
              取消
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {isWorkspace ? "创建工作区" : "创建"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
