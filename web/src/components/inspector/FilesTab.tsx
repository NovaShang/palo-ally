import * as React from "react";
import {
  ArrowUp,
  BookmarkCheck,
  BookmarkPlus,
  ChevronRight,
  Eye,
  EyeOff,
  FileCode2,
  Folder,
  FolderPlus,
  Loader2,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useI18n } from "@/i18n";
import { cn, shortPath } from "@/lib/utils";
import type { FileEntry, FileScope } from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

function AddFavoriteFolderDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const browseFolders = useAppStore((s) => s.browseFolders);
  const addFavoriteFolder = useAppStore((s) => s.addFavoriteFolder);
  const loadFiles = useAppStore((s) => s.loadFiles);

  const [currentPath, setCurrentPath] = React.useState("");
  const [parentPath, setParentPath] = React.useState<string | null>(null);
  const [entries, setEntries] = React.useState<FileEntry[]>([]);
  const [showHidden, setShowHidden] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const loadDir = React.useCallback(
    async (targetPath?: string, hidden = showHidden) => {
      setLoading(true);
      setError(null);
      try {
        const res = await browseFolders(targetPath, hidden);
        setCurrentPath(res.path);
        setParentPath(res.parent);
        setEntries(res.entries.filter((e) => e.kind === "dir"));
      } catch (err) {
        setError(err instanceof Error ? err.message : "无法读取目录");
      } finally {
        setLoading(false);
      }
    },
    [browseFolders, showHidden],
  );

  React.useEffect(() => {
    if (open) {
      void loadDir(undefined, showHidden);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleToggleHidden = () => {
    const next = !showHidden;
    setShowHidden(next);
    void loadDir(currentPath || undefined, next);
  };

  const handleAdd = async () => {
    if (!currentPath || adding) return;
    setAdding(true);
    setError(null);
    try {
      const folder = await addFavoriteFolder(currentPath);
      onOpenChange(false);
      void loadFiles({ kind: "folder", id: folder.id }, "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "添加目录失败");
    } finally {
      setAdding(false);
    }
  };

  const folderLabel = currentPath.split("/").filter(Boolean).pop() || currentPath;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] sm:max-w-[420px]">
        <DialogHeader>
          <DialogTitle>添加常用目录</DialogTitle>
        </DialogHeader>

        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="icon-sm"
              aria-label="上一级目录"
              disabled={!parentPath || loading}
              onClick={() => parentPath && void loadDir(parentPath)}
            >
              <ArrowUp className="size-3.5" />
            </Button>
            <div className="min-w-0 flex-1 truncate rounded-full bg-[var(--bg-subtle)] px-3 py-1.5 font-mono text-[12px]/[16px] text-[var(--ink-secondary)]">
              {currentPath ? shortPath(currentPath) : "加载中…"}
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant={showHidden ? "soft" : "ghost"}
                  size="icon-sm"
                  aria-label={showHidden ? "隐藏点目录" : "显示隐藏目录"}
                  onClick={handleToggleHidden}
                >
                  {showHidden ? (
                    <Eye className="size-3.5" />
                  ) : (
                    <EyeOff className="size-3.5" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {showHidden ? "隐藏点目录" : "显示隐藏目录"}
              </TooltipContent>
            </Tooltip>
          </div>

          <div className="soft-scroll max-h-[260px] min-h-[160px] overflow-y-auto rounded-[18px] bg-[var(--bg-subtle)]/65 p-1.5">
            {loading ? (
              <div className="flex h-[148px] items-center justify-center text-[var(--ink-tertiary)]">
                <Loader2 className="size-4 animate-spin" />
              </div>
            ) : entries.length === 0 ? (
              <div className="flex h-[148px] items-center justify-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
                此目录下没有子文件夹
              </div>
            ) : (
              entries.map((entry) => {
                const nextPath =
                  currentPath === "/"
                    ? `/${entry.name}`
                    : `${currentPath}/${entry.name}`;
                return (
                  <button
                    key={nextPath}
                    type="button"
                    onClick={() => void loadDir(nextPath)}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-left transition-colors hover:bg-[var(--bg-sheet)]"
                  >
                    <Folder className="size-3.5 shrink-0 text-[var(--accent)]" />
                    <span className="min-w-0 flex-1 truncate text-[13px]/[20px] text-[var(--ink-primary)]">
                      {entry.name}
                    </span>
                    <ChevronRight className="size-3 shrink-0 text-[var(--ink-tertiary)]" />
                  </button>
                );
              })
            )}
          </div>

          {error && (
            <p className="px-1 text-[12px]/[16px] text-[var(--status-danger)]">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button
            type="button"
            disabled={!currentPath || adding}
            onClick={() => void handleAdd()}
          >
            {adding ? <Loader2 className="size-3.5 animate-spin" /> : null}
            添加「{folderLabel || "目录"}」
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function FilesTab() {
  const fileScope = useAppStore((s) => s.fileScope);
  const filePath = useAppStore((s) => s.filePath);
  const fileEntries = useAppStore((s) => s.fileEntries);
  const fileSearchResults = useAppStore((s) => s.fileSearchResults);
  const pals = useAppStore((s) => s.pals);
  const favoriteFolders = useAppStore((s) => s.favoriteFolders);
  const loadFiles = useAppStore((s) => s.loadFiles);
  const searchFiles = useAppStore((s) => s.searchFiles);
  const openFilePreview = useAppStore((s) => s.openFilePreview);
  const keepFileAsArtifact = useAppStore((s) => s.keepFileAsArtifact);
  const removeFavoriteFolder = useAppStore((s) => s.removeFavoriteFolder);
  const { t } = useI18n();

  const [query, setQuery] = React.useState("");
  const [addFolderOpen, setAddFolderOpen] = React.useState(false);
  const [keptPath, setKeptPath] = React.useState<string | null>(null);

  const scopes: Array<{
    key: string;
    label: string;
    scope: FileScope;
    favId?: string;
  }> = React.useMemo(
    () => [
      { key: "palo", label: "Palo", scope: { kind: "palo" } },
      ...pals.map((p) => ({
        key: `pal:${p.id}`,
        label: p.name,
        scope: { kind: "pal", id: p.id } as FileScope,
      })),
      ...favoriteFolders.map((f) => ({
        key: `folder:${f.id}`,
        label: f.name,
        scope: { kind: "folder", id: f.id } as FileScope,
        favId: f.id,
      })),
    ],
    [pals, favoriteFolders],
  );

  const activeScopeKey =
    fileScope.kind === "pal"
      ? `pal:${fileScope.id}`
      : fileScope.kind === "folder"
        ? `folder:${fileScope.id}`
        : fileScope.kind;

  const breadcrumbs = filePath ? filePath.split("/").filter(Boolean) : [];

  const handleKeep = async (
    e: React.MouseEvent,
    relPath: string,
    title: string,
  ) => {
    e.stopPropagation();
    await keepFileAsArtifact(fileScope, relPath, title);
    setKeptPath(relPath);
    window.setTimeout(() => {
      setKeptPath((cur) => (cur === relPath ? null : cur));
    }, 1800);
  };

  const handleRemoveFavorite = async (e: React.MouseEvent, favId: string) => {
    e.stopPropagation();
    await removeFavoriteFolder(favId);
    if (fileScope.kind === "folder" && fileScope.id === favId) {
      setQuery("");
      void loadFiles({ kind: "palo" }, "");
    }
  };

  return (
    <div className="flex flex-col gap-2.5 p-3">
      {/* Scope switch + favorite folder trigger */}
      <div className="flex flex-wrap items-center gap-1">
        <ToggleGroup
          type="single"
          variant="soft"
          size="sm"
          value={activeScopeKey}
          onValueChange={(val) => {
            const found = scopes.find((s) => s.key === val);
            if (found) {
              setQuery("");
              void loadFiles(found.scope, "");
            }
          }}
          className="flex-wrap justify-start gap-1"
        >
          {scopes.map((s) =>
            s.favId ? (
              <div key={s.key} className="group/fav relative inline-flex items-center">
                <ToggleGroupItem
                  value={s.key}
                  title={favoriteFolders.find((f) => f.id === s.favId)?.path}
                  className="rounded-full pr-6 pl-2.5 text-[12px]/[16px]"
                >
                  <Folder className="mr-1 size-3 shrink-0 opacity-70" />
                  <span className="max-w-[96px] truncate">{s.label}</span>
                </ToggleGroupItem>
                <button
                  type="button"
                  aria-label={`移除目录 ${s.label}`}
                  onClick={(e) => void handleRemoveFavorite(e, s.favId!)}
                  className="absolute right-1.5 flex h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-full text-[var(--ink-tertiary)] opacity-0 transition-opacity hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] group-hover/fav:opacity-100 focus-visible:opacity-100"
                >
                  <X className="size-2.5" />
                </button>
              </div>
            ) : (
              <ToggleGroupItem
                key={s.key}
                value={s.key}
                className="rounded-full px-2.5 text-[12px]/[16px]"
              >
                {s.label}
              </ToggleGroupItem>
            ),
          )}
        </ToggleGroup>

        <Button
          type="button"
          variant="ghost"
          size="xs"
          data-slot="files-add-folder"
          onClick={() => setAddFolderOpen(true)}
          className="h-7 gap-1 px-2 text-[12px]/[16px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
        >
          <FolderPlus className="size-3" />
          目录
        </Button>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-tertiary)]" />
        <Input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            void searchFiles(e.target.value);
          }}
          placeholder={t("files.searchPlaceholder")}
          className="h-8 pr-3 pl-8 text-[12px]/[18px]"
        />
      </div>

      {/* Breadcrumbs */}
      {!fileSearchResults && breadcrumbs.length > 0 && (
        <div className="flex flex-wrap items-center gap-0.5 px-1 text-[11px]/[16px] text-[var(--ink-tertiary)]">
          <button
            type="button"
            onClick={() => void loadFiles(fileScope, "")}
            className="cursor-pointer rounded-full px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
          >
            根目录
          </button>
          {breadcrumbs.map((part, i) => {
            const subPath = breadcrumbs.slice(0, i + 1).join("/");
            return (
              <React.Fragment key={subPath}>
                <ChevronRight className="h-3 w-3" />
                <button
                  type="button"
                  onClick={() => void loadFiles(fileScope, subPath)}
                  className="cursor-pointer rounded-full px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                >
                  {part}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}

      {/* Entries or Search Hits */}
      <div className="flex flex-col gap-0.5">
        {fileSearchResults ? (
          fileSearchResults.length === 0 ? (
            <div className="rounded-[16px] bg-[var(--bg-subtle)]/65 p-5 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
              没有找到匹配的文件
            </div>
          ) : (
            fileSearchResults.map((hit) => {
              const isKept = keptPath === hit.path;
              return (
                <div
                  key={hit.path}
                  className="group flex w-full items-center gap-1 rounded-[14px] pr-1 transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <button
                    type="button"
                    onClick={() => void openFilePreview(fileScope, hit.path)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[14px] px-3 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                  >
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--ink-tertiary)]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px]/[18px] font-medium text-[var(--ink-primary)]">
                        {hit.name}
                      </p>
                      <p className="truncate font-mono text-[10px]/[14px] text-[var(--ink-tertiary)]">
                        {hit.path}
                      </p>
                    </div>
                  </button>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant={isKept ? "soft" : "ghost"}
                        size="icon-xs"
                        aria-label="留存到成果"
                        onClick={(e) => void handleKeep(e, hit.path, hit.name)}
                        className={cn(
                          "shrink-0 transition-opacity",
                          !isKept &&
                            "text-[var(--ink-tertiary)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                        )}
                      >
                        {isKept ? (
                          <BookmarkCheck className="size-3 text-[var(--accent)]" />
                        ) : (
                          <BookmarkPlus className="size-3" />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      {isKept ? "已留存" : "留存到成果"}
                    </TooltipContent>
                  </Tooltip>
                </div>
              );
            })
          )
        ) : fileEntries.length === 0 ? (
          <div className="rounded-[16px] bg-[var(--bg-subtle)]/65 p-5 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
            {t("files.empty")}
          </div>
        ) : (
          fileEntries.map((entry) => {
            const fullPath = filePath ? `${filePath}/${entry.name}` : entry.name;
            const isKept = keptPath === fullPath;
            if (entry.kind === "dir") {
              return (
                <button
                  key={fullPath}
                  type="button"
                  onClick={() => void loadFiles(fileScope, fullPath)}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-left transition-colors outline-none hover:bg-[var(--bg-hover)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                >
                  <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  <span className="min-w-0 flex-1 truncate text-[13px]/[20px] text-[var(--ink-primary)]">
                    {entry.name}
                  </span>
                </button>
              );
            }
            return (
              <div
                key={fullPath}
                className="group flex w-full items-center gap-1 rounded-full pr-1 transition-colors hover:bg-[var(--bg-hover)]"
              >
                <button
                  type="button"
                  onClick={() => void openFilePreview(fileScope, fullPath)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                >
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--ink-tertiary)]" />
                  <span className="min-w-0 flex-1 truncate text-[13px]/[20px] text-[var(--ink-primary)]">
                    {entry.name}
                  </span>
                  <span className="shrink-0 text-[10px]/[14px] tabular-nums text-[var(--ink-tertiary)] group-hover:hidden">
                    {entry.size} B
                  </span>
                </button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant={isKept ? "soft" : "ghost"}
                      size="icon-xs"
                      aria-label="留存到成果"
                      onClick={(e) => void handleKeep(e, fullPath, entry.name)}
                      className={cn(
                        "shrink-0 transition-opacity",
                        !isKept &&
                          "hidden text-[var(--ink-tertiary)] group-hover:inline-flex focus-visible:inline-flex",
                      )}
                    >
                      {isKept ? (
                        <BookmarkCheck className="size-3 text-[var(--accent)]" />
                      ) : (
                        <BookmarkPlus className="size-3" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {isKept ? "已留存" : "留存到成果"}
                  </TooltipContent>
                </Tooltip>
              </div>
            );
          })
        )}
      </div>

      <AddFavoriteFolderDialog
        open={addFolderOpen}
        onOpenChange={setAddFolderOpen}
      />
    </div>
  );
}
