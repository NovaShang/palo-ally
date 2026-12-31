import * as React from "react";
import {
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  FolderPlus,
  Loader2,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { formatShortcut } from "@/lib/shortcuts";
import { cn, shortPath, workspaceTitle } from "@/lib/utils";
import type {
  FolderBrowseResult,
  HarnessInfo,
  Pal,
  RecentFolder,
} from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

function attentionDotColor(pal: Pal): string {
  switch (pal.attention) {
    case "working":
      return "var(--status-working)";
    case "waiting":
      return "var(--status-waiting)";
    case "done":
      return "var(--status-done)";
    default:
      return "var(--status-idle)";
  }
}

function harnessFamily(h: HarnessInfo): string {
  switch (h.id) {
    case "claude-code":
      return "Claude";
    case "antigravity":
      return "Gemini";
    case "dsh":
      return "DeepSeek";
    case "codex":
      return "Codex";
    default:
      return h.name;
  }
}

function harnessDefaultModel(h: HarnessInfo): string {
  const m = h.models[0];
  if (!m) return "";
  const raw =
    m.value === "default" && m.description
      ? m.description.split(" · ")[0] ?? m.description
      : m.displayName;
  return raw.replace("Gemini ", "").replace("DeepSeek ", "");
}

function buildBreadcrumbs(path: string): Array<{ label: string; path: string }> {
  const normalized = path.replace(/\/+$/, "") || "/";
  if (normalized === "/") return [{ label: "/", path: "/" }];
  const parts = normalized.split("/").filter(Boolean);
  const crumbs: Array<{ label: string; path: string }> = [{ label: "/", path: "/" }];
  let acc = "";
  for (const part of parts) {
    acc += `/${part}`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}

function baseName(path: string): string {
  const normalized = path.replace(/\/+$/, "") || "/";
  if (normalized === "/") return "/";
  const parts = normalized.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? normalized;
}

export function CreateAgentDialog() {
  const createDialog = useAppStore((s) => s.createDialog);
  const activeView = useAppStore((s) => s.activeView);
  const pals = useAppStore((s) => s.pals);
  const workspaces = useAppStore((s) => s.workspaces);
  const harnesses = useAppStore((s) => s.harnesses);
  const closeCreateDialog = useAppStore((s) => s.closeCreateDialog);
  const createWorkspace = useAppStore((s) => s.createWorkspace);
  const createPal = useAppStore((s) => s.createPal);
  const loadRecentFolders = useAppStore((s) => s.loadRecentFolders);
  const browseFolders = useAppStore((s) => s.browseFolders);
  const { t } = useI18n();

  // Shared dialog state
  const [submitting, setSubmitting] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);

  // Mode: "pal" (NewSessionPanel + FolderPicker)
  const [folders, setFolders] = React.useState<RecentFolder[] | null>(null);
  const [query, setQuery] = React.useState("");
  const [highlighted, setHighlighted] = React.useState<string | null>(null);
  const [startingPath, setStartingPath] = React.useState<string | null>(null);
  const [chosenHarness, setChosenHarness] = React.useState<string | null>(null);
  const [browsing, setBrowsing] = React.useState(false);
  const [browseState, setBrowseState] = React.useState<FolderBrowseResult | null>(null);
  const [browseLoading, setBrowseLoading] = React.useState(false);
  const [showHidden, setShowHidden] = React.useState(false);
  const [browseError, setBrowseError] = React.useState<string | null>(null);
  const breadcrumbEndRef = React.useRef<HTMLDivElement>(null);

  // Mode: "workspace" (NewWorkspaceSheet)
  const [wsName, setWsName] = React.useState("");
  const [chosenIds, setChosenIds] = React.useState<Set<string>>(() => new Set());

  const isWorkspace = createDialog.mode === "workspace";
  const harnessList = React.useMemo(() => Object.values(harnesses), [harnesses]);

  const contextWorkspace = React.useMemo(() => {
    if (createDialog.workspaceId) {
      return workspaces.find((w) => w.id === createDialog.workspaceId);
    }
    if (activeView.kind === "workspace") {
      return workspaces.find((w) => w.id === activeView.workspaceId);
    }
    if (activeView.kind === "pal") {
      const pal = pals.find((p) => p.id === activeView.palId);
      if (pal?.workspaceId) {
        return workspaces.find((w) => w.id === pal.workspaceId);
      }
    }
    return undefined;
  }, [activeView, createDialog.workspaceId, pals, workspaces]);

  const openSessionCwd = React.useMemo(() => {
    if (activeView.kind !== "pal") return null;
    return pals.find((p) => p.id === activeView.palId)?.cwd ?? null;
  }, [activeView, pals]);

  React.useEffect(() => {
    if (!createDialog.open) return;
    setFailure(null);
    setSubmitting(false);

    if (createDialog.mode === "workspace") {
      setWsName("");
      setChosenIds(new Set(createDialog.preselectedIds ?? []));
      return;
    }

    setQuery("");
    setBrowsing(false);
    setBrowseState(null);
    setBrowseError(null);
    setShowHidden(false);
    setStartingPath(null);
    setChosenHarness(null);
    setFolders(null);
    setHighlighted(null);

    let alive = true;
    void loadRecentFolders()
      .then((list) => {
        if (!alive) return;
        setFolders(list);
      })
      .catch((err) => {
        if (!alive) return;
        setFolders([]);
        setFailure(err instanceof Error ? err.message : "无法读取最近目录");
      });
    return () => {
      alive = false;
    };
  }, [
    createDialog.open,
    createDialog.mode,
    createDialog.preselectedIds,
    loadRecentFolders,
  ]);

  const shownFolders = React.useMemo(() => {
    const list = folders ? [...folders] : [];
    if (openSessionCwd) {
      const idx = list.findIndex((f) => f.path === openSessionCwd);
      if (idx > 0) {
        list.unshift(list.splice(idx, 1)[0]);
      } else if (idx < 0) {
        list.unshift({
          path: openSessionCwd,
          name: baseName(openSessionCwd),
          lastUsedAt: 0,
        });
      }
    }
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (f) => f.name.toLowerCase().includes(q) || f.path.toLowerCase().includes(q),
    );
  }, [folders, openSessionCwd, query]);

  React.useEffect(() => {
    if (!createDialog.open || isWorkspace || browsing) return;
    setHighlighted((prev) =>
      prev && shownFolders.some((f) => f.path === prev)
        ? prev
        : shownFolders[0]?.path ?? null,
    );
  }, [browsing, createDialog.open, isWorkspace, shownFolders]);

  React.useEffect(() => {
    breadcrumbEndRef.current?.scrollIntoView({ behavior: "smooth", inline: "end" });
  }, [browseState?.path]);

  const loadBrowseAt = React.useCallback(
    async (path?: string, hidden = showHidden) => {
      setBrowseLoading(true);
      setBrowseError(null);
      try {
        const res = await browseFolders(path, hidden);
        setBrowseState(res);
      } catch (err) {
        setBrowseError(err instanceof Error ? err.message : "打不开这个文件夹");
      } finally {
        setBrowseLoading(false);
      }
    },
    [browseFolders, showHidden],
  );

  const openFolderPicker = () => {
    setBrowsing(true);
    setFailure(null);
    void loadBrowseAt(undefined, showHidden);
  };

  const toggleHidden = () => {
    const next = !showHidden;
    setShowHidden(next);
    if (browseState) {
      void loadBrowseAt(browseState.path, next);
    }
  };

  const startSession = async (path: string, requestedWorkspaceId?: string) => {
    if (startingPath || submitting) return;
    const workspaceId = requestedWorkspaceId ?? createDialog.workspaceId;
    setStartingPath(path);
    setSubmitting(true);
    setFailure(null);
    try {
      await createPal({
        cwd: path,
        workspaceId,
        harness: chosenHarness ?? undefined,
      });
      closeCreateDialog();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "创建失败");
      setBrowsing(false);
    } finally {
      setStartingPath(null);
      setSubmitting(false);
    }
  };

  const handlePalKeyDown = (e: React.KeyboardEvent) => {
    if (browsing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (shownFolders.length === 0) return;
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      const curIdx = highlighted
        ? shownFolders.findIndex((f) => f.path === highlighted)
        : step > 0
          ? -1
          : shownFolders.length;
      const nextIdx = Math.min(Math.max(curIdx + step, 0), shownFolders.length - 1);
      setHighlighted(shownFolders[nextIdx].path);
      return;
    }
    if (e.key === "Enter") {
      const target = highlighted ?? shownFolders[0]?.path;
      if (!target) return;
      e.preventDefault();
      if (e.metaKey || e.ctrlKey) {
        if (contextWorkspace) {
          void startSession(target, contextWorkspace.id);
          return;
        }
      }
      void startSession(target, createDialog.workspaceId);
    }
  };

  const toggleWorkspaceMember = (id: string) => {
    setChosenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCreateWorkspace = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (chosenIds.size === 0 || submitting) return;
    setSubmitting(true);
    setFailure(null);
    try {
      const orderedIds = pals.map((p) => p.id).filter((id) => chosenIds.has(id));
      await createWorkspace(wsName.trim(), orderedIds);
      closeCreateDialog();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "创建工作区失败");
    } finally {
      setSubmitting(false);
    }
  };

  const breadcrumbs = browseState ? buildBreadcrumbs(browseState.path) : [];
  const currentBrowseName = browseState ? baseName(browseState.path) : "";
  const canConfirmBrowse = Boolean(
    browseState && browseState.path !== "/" && !submitting && !browseLoading,
  );

  return (
    <Dialog open={createDialog.open} onOpenChange={(o) => !o && closeCreateDialog()}>
      <DialogContent
        showCloseButton={false}
        onKeyDown={!isWorkspace ? handlePalKeyDown : undefined}
        className={cn(
          "w-[calc(100%-2rem)] gap-0 overflow-hidden p-0",
          isWorkspace ? "sm:max-w-[420px]" : "sm:max-w-[440px]",
        )}
      >
        <DialogDescription className="sr-only">
          {isWorkspace
            ? "可选填工作区名称，并选择要放入的 agent"
            : browsing
              ? "浏览主机目录并选择一个文件夹创建 agent"
              : "搜索或选择最近使用的文件夹以快速创建 agent"}
        </DialogDescription>

        {isWorkspace ? (
          <form onSubmit={(e) => void handleCreateWorkspace(e)} className="flex flex-col">
            <header className="flex h-12 shrink-0 items-center justify-between gap-2 px-4">
              <DialogTitle className="truncate text-[15px]/[22px] font-semibold text-[var(--ink-primary)]">
                {t("create.wsTitle")}
              </DialogTitle>
              <div className="flex items-center gap-1.5">
                <Button
                  type="submit"
                  size="xs"
                  disabled={chosenIds.size === 0 || submitting}
                >
                  {t("create.submit")}
                </Button>
                <DialogClose asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label={t("common.close")}
                    className="text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
                  >
                    <X className="size-4" />
                  </Button>
                </DialogClose>
              </div>
            </header>

            <div className="space-y-3.5 px-4 pt-1 pb-4">
              <Input
                type="text"
                autoFocus
                data-slot="new-workspace-name"
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                placeholder="名字（可以不填）"
                maxLength={40}
                className="h-9"
              />

              <div className="space-y-1.5">
                <div className="px-2 text-[11px]/[16px] font-semibold tracking-wide text-[var(--ink-tertiary)]">
                  放进去的 agent
                </div>

                {pals.length === 0 ? (
                  <p className="rounded-[18px] bg-[var(--bg-subtle)]/70 px-4 py-6 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
                    先新建一个 agent，再把它放进工作区。
                  </p>
                ) : (
                  <div className="soft-scroll max-h-[260px] space-y-0.5 overflow-y-auto rounded-[18px] bg-[var(--bg-subtle)]/70 p-1.5">
                    {pals.map((pal) => {
                      const selected = chosenIds.has(pal.id);
                      return (
                        <button
                          key={pal.id}
                          type="button"
                          data-slot="workspace-pal-option"
                          data-selected={selected ? "true" : undefined}
                          onClick={() => toggleWorkspaceMember(pal.id)}
                          className={cn(
                            "flex w-full cursor-pointer items-center gap-2.5 rounded-full px-3 py-2 text-left transition-colors duration-100 outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
                            selected
                              ? "bg-[var(--bg-sheet)] text-[var(--ink-primary)] shadow-[var(--shadow-tab)]"
                              : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]",
                          )}
                        >
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: attentionDotColor(pal) }}
                          />
                          <span className="min-w-0 flex-1 truncate text-[13px]/[20px] font-medium">
                            {pal.name}
                          </span>
                          {selected && (
                            <Check className="size-3.5 shrink-0 text-[var(--accent)]" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {failure && (
                <p className="px-2 text-[12px]/[18px] text-[var(--status-danger)]">{failure}</p>
              )}
            </div>
          </form>
        ) : browsing ? (
          <div data-slot="remote-folder-browser" className="flex flex-col">
            <header className="grid h-12 shrink-0 grid-cols-[76px_1fr_76px] items-center px-3.5">
              <div className="flex items-center justify-start">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setBrowsing(false)}
                  className="gap-0.5 pl-1.5"
                >
                  <ChevronLeft className="size-3.5" />
                  返回
                </Button>
              </div>
              <DialogTitle className="truncate text-center text-[15px]/[22px] font-semibold text-[var(--ink-primary)]">
                打开文件夹
              </DialogTitle>
              <div className="flex items-center justify-end">
                <Button
                  type="button"
                  variant={showHidden ? "soft" : "ghost"}
                  size="icon-xs"
                  aria-label="显示隐藏的文件"
                  title={showHidden ? "隐藏点目录" : "显示隐藏的文件夹"}
                  onClick={toggleHidden}
                >
                  {showHidden ? (
                    <Eye className="size-3.5 text-[var(--accent)]" />
                  ) : (
                    <EyeOff className="size-3.5 text-[var(--ink-tertiary)]" />
                  )}
                </Button>
              </div>
            </header>

            {/* Location Bar */}
            <div className="flex items-center gap-1.5 border-b border-[var(--ring-subtle)] px-3 py-1.5">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="上一层"
                disabled={!browseState?.parent || browseLoading}
                onClick={() =>
                  browseState?.parent && void loadBrowseAt(browseState.parent)
                }
                className="shrink-0"
              >
                <ArrowUp className="size-3.5" />
              </Button>
              <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto py-0.5">
                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  return (
                    <React.Fragment key={crumb.path}>
                      {idx > 0 && (
                        <ChevronRight className="size-3 shrink-0 text-[var(--ink-tertiary)]" />
                      )}
                      <button
                        type="button"
                        onClick={() => void loadBrowseAt(crumb.path)}
                        className={cn(
                          "shrink-0 cursor-pointer rounded-full px-1.5 py-0.5 text-[12px]/[18px] transition-colors outline-none hover:bg-[var(--bg-hover)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
                          isLast
                            ? "font-semibold text-[var(--ink-primary)]"
                            : "text-[var(--ink-secondary)]",
                        )}
                      >
                        {crumb.label}
                      </button>
                    </React.Fragment>
                  );
                })}
                <div ref={breadcrumbEndRef} className="w-px shrink-0" />
              </div>
            </div>

            {/* Directory Entries */}
            <div className="soft-scroll max-h-[260px] min-h-[180px] overflow-y-auto px-2 py-1.5">
              {browseLoading && !browseState ? (
                <div className="flex h-[168px] items-center justify-center text-[var(--ink-tertiary)]">
                  <Loader2 className="size-4 animate-spin" />
                </div>
              ) : browseError && (!browseState || browseState.entries.length === 0) ? (
                <p className="py-12 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
                  {browseError}
                </p>
              ) : browseState && browseState.entries.length === 0 ? (
                <p className="py-12 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
                  里面没有文件夹
                </p>
              ) : (
                <div className="space-y-0.5">
                  {browseState?.entries.map((entry) => {
                    const nextPath =
                      browseState.path === "/"
                        ? `/${entry.name}`
                        : `${browseState.path.replace(/\/+$/, "")}/${entry.name}`;
                    return (
                      <button
                        key={entry.name}
                        type="button"
                        onClick={() => void loadBrowseAt(nextPath)}
                        className="flex w-full cursor-pointer items-center gap-2.5 rounded-full px-3 py-2 text-left text-[13px]/[20px] text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-hover)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                      >
                        <Folder className="size-4 shrink-0 text-[var(--ink-tertiary)]" />
                        <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                        <ChevronRight className="size-3.5 shrink-0 text-[var(--ink-tertiary)]" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Confirm Bar */}
            <div className="space-y-2 border-t border-[var(--ring-subtle)] px-4 py-3">
              {failure && (
                <p className="text-center text-[12px]/[18px] text-[var(--status-danger)]">
                  {failure}
                </p>
              )}
              <Button
                type="button"
                data-slot="confirm-browse-folder"
                disabled={!canConfirmBrowse}
                onClick={() =>
                  browseState &&
                  void startSession(browseState.path, createDialog.workspaceId)
                }
                className="h-9 w-full"
              >
                {startingPath ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  `打开「${currentBrowseName || "文件夹"}」`
                )}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col">
            <header className="flex h-12 shrink-0 items-center justify-between gap-2 px-4">
              <DialogTitle className="truncate text-[15px]/[22px] font-semibold text-[var(--ink-primary)]">
                {t("create.agentTitle")}
              </DialogTitle>
              <DialogClose asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("common.close")}
                  className="text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
                >
                  <X className="size-4" />
                </Button>
              </DialogClose>
            </header>

            <div className="px-4 pt-0.5 pb-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 size-3.5 -translate-y-1/2 text-[var(--ink-tertiary)]" />
                <Input
                  type="text"
                  autoFocus
                  data-slot="new-session-search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜索文件夹"
                  className="h-9 pl-9"
                />
              </div>
            </div>

            {harnessList.length > 1 && (
              <div className="grid grid-cols-2 gap-2.5 px-4 pb-2.5">
                {harnessList.map((h, i) => {
                  const active = (chosenHarness ?? harnessList[0]?.id) === h.id;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => setChosenHarness(i === 0 ? null : h.id)}
                      className={cn(
                        "flex cursor-pointer flex-col items-center gap-0.5 rounded-[16px] border px-3 py-2.5 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
                        active
                          ? "border-[var(--accent)] bg-[var(--bg-subtle)]"
                          : "border-transparent bg-[var(--bg-subtle)]/65 hover:bg-[var(--bg-hover)]",
                      )}
                    >
                      <span className="truncate text-[13px]/[20px] font-semibold text-[var(--ink-primary)]">
                        {harnessFamily(h)}
                      </span>
                      <span className="truncate text-[11px]/[16px] text-[var(--ink-tertiary)]">
                        {harnessDefaultModel(h)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="soft-scroll max-h-[320px] overflow-y-auto px-2 pb-1.5">
              {failure && (
                <p className="px-3 py-1.5 text-[12px]/[18px] text-[var(--status-danger)]">
                  {failure}
                </p>
              )}

              {folders === null ? (
                <div className="flex h-[120px] items-center justify-center text-[var(--ink-tertiary)]">
                  <Loader2 className="size-4 animate-spin" />
                </div>
              ) : shownFolders.length === 0 ? (
                <p className="py-8 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
                  没有匹配的文件夹。
                </p>
              ) : (
                <div className="space-y-0.5">
                  {shownFolders.map((folder) => {
                    const isHighlighted = highlighted === folder.path;
                    const isStarting = startingPath === folder.path;
                    return (
                      <button
                        key={folder.path}
                        type="button"
                        data-slot="folder-option"
                        data-folder-path={folder.path}
                        disabled={submitting}
                        onMouseEnter={() => setHighlighted(folder.path)}
                        onClick={() =>
                          void startSession(folder.path, createDialog.workspaceId)
                        }
                        className={cn(
                          "flex w-full cursor-pointer items-center gap-3 rounded-[14px] px-3 py-1.5 text-left transition-colors duration-100 outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] disabled:opacity-60",
                          isHighlighted
                            ? "bg-[var(--bg-hover)]"
                            : "hover:bg-[var(--bg-hover)]",
                        )}
                      >
                        <Folder className="size-4 shrink-0 text-[var(--ink-tertiary)]" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
                            {folder.name}
                          </p>
                          <p className="truncate font-mono text-[11px]/[16px] text-[var(--ink-tertiary)]">
                            {shortPath(folder.path)}
                          </p>
                        </div>
                        {isStarting && (
                          <Loader2 className="size-3.5 shrink-0 animate-spin text-[var(--ink-tertiary)]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t border-[var(--ring-subtle)] px-2 py-1.5">
              <button
                type="button"
                data-slot="choose-other-folder"
                disabled={submitting}
                onClick={openFolderPicker}
                className="flex w-full cursor-pointer items-center gap-3 rounded-[14px] px-3 py-2 text-left text-[13px]/[20px] font-medium text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-hover)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] disabled:opacity-60"
              >
                <FolderPlus className="size-4 shrink-0 text-[var(--ink-tertiary)]" />
                <span>选择其他文件夹…</span>
              </button>

              {contextWorkspace && (
                <p className="px-3 pt-1 pb-1 text-[11px]/[16px] text-[var(--ink-tertiary)]">
                  {createDialog.workspaceId
                    ? `将加入工作区「${workspaceTitle(contextWorkspace, pals)}」`
                    : `${formatShortcut(["mod", "↩"])} 加到工作区「${workspaceTitle(contextWorkspace, pals)}」`}
                </p>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
