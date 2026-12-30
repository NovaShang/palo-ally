import * as React from "react";
import {
  Check,
  ChevronRight,
  Circle,
  Columns2,
  FileCode2,
  Folder,
  Pin,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  ApprovalCard,
  GenericPendingCard,
  HelperProposalCard,
  PalAdoptCard,
  PendingFoldedLine,
  QuestionCard,
} from "@/components/chat/PendingCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { WORKSPACE_DROP_EVENT } from "@/components/WorkspaceDragCapsule";
import { cn } from "@/lib/utils";
import type {
  FileScope,
  HelperProposal,
  PalAdoptProposal,
  PendingItem,
} from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

function PendingTab() {
  const pendingItems = useAppStore((s) => s.pendingItems);
  const approvals = useAppStore((s) => s.approvals);
  const questions = useAppStore((s) => s.questions);
  const messages = useAppStore((s) => s.messages);
  const palMessages = useAppStore((s) => s.palMessages);
  const updatePending = useAppStore((s) => s.updatePending);

  const openItems = pendingItems.filter((i) => i.status === "open");
  const doneItems = pendingItems.filter((i) => i.status !== "open");

  const allMessages = React.useMemo(
    () => [...messages, ...Object.values(palMessages).flat()],
    [messages, palMessages],
  );

  const renderCard = (item: PendingItem) => {
    if (item.approvalId) {
      const apr = approvals.find((a) => a.id === item.approvalId);
      if (apr) {
        return <ApprovalCard key={item.id} approval={apr} compact />;
      }
    }

    if (item.questionId) {
      const q = questions.find((x) => x.id === item.questionId);
      if (q) {
        return <QuestionCard key={item.id} question={q} compact />;
      }
    }

    if (item.link?.kind === "proposal") {
      const msg = allMessages.find((m) => m.proposal?.id === item.link?.id);
      if (msg?.proposal) {
        if (msg.kind === "pal_adopt") {
          return (
            <PalAdoptCard
              key={item.id}
              proposal={msg.proposal as PalAdoptProposal}
              compact
            />
          );
        }
        return (
          <HelperProposalCard
            key={item.id}
            proposal={msg.proposal as HelperProposal}
            text={msg.text}
            compact
          />
        );
      }
    }

    return <GenericPendingCard key={item.id} item={item} compact />;
  };

  return (
    <div className="flex flex-col gap-3 p-3">
      {openItems.length === 0 ? (
        <div className="rounded-[16px] bg-[var(--bg-subtle)]/70 p-6 text-center text-[12px] text-[var(--ink-tertiary)]">
          目前没有需要你拍板的事
        </div>
      ) : (
        openItems.map(renderCard)
      )}

      {doneItems.length > 0 && (
        <div className="mt-1 space-y-1.5">
          <p className="px-1 text-[11px] font-semibold text-[var(--ink-tertiary)]">
            最近处理过
          </p>
          <div className="flex flex-col gap-1 rounded-[16px] bg-[var(--bg-subtle)]/55 px-3 py-2">
            {doneItems.map((item) => {
              const label = item.conclusion
                ? `${item.title} · ${item.conclusion}`
                : item.status === "ignored"
                  ? `已忽略：${item.title}`
                  : item.title;
              const canReopen =
                !item.approvalId && !item.questionId && !item.link;
              return (
                <PendingFoldedLine
                  key={item.id}
                  text={label}
                  done={item.status === "done"}
                  action={
                    canReopen
                      ? {
                          label: "放回",
                          onClick: () => void updatePending(item.id, "reopen"),
                        }
                      : undefined
                  }
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function LibraryTab() {
  const artifacts = useAppStore((s) => s.artifacts);
  const openArtifactPreview = useAppStore((s) => s.openArtifactPreview);
  const togglePinArtifact = useAppStore((s) => s.togglePinArtifact);

  const sorted = React.useMemo(
    () =>
      [...artifacts].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      }),
    [artifacts],
  );

  return (
    <div className="flex flex-col gap-2 p-3">
      {sorted.map((art) => (
        <Card
          key={art.id}
          className="group flex-row items-center gap-2 p-2.5 transition-colors hover:bg-[var(--bg-hover)]"
        >
          <button
            type="button"
            onClick={() => void openArtifactPreview(art)}
            className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 rounded-[8px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
          >
            <div className="flex w-full items-center gap-1.5">
              <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
              <span className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                {art.title}
              </span>
            </div>
            <span className="pl-5 text-[11px] text-[var(--ink-tertiary)]">
              {art.folder || "未分组"} · {art.mainFile}
            </span>
          </button>

          <Button
            variant={art.pinned ? "soft" : "ghost"}
            size="icon-sm"
            aria-label={art.pinned ? "取消置顶" : "置顶"}
            onClick={() => void togglePinArtifact(art.id, !art.pinned)}
            className={cn(
              "transition-opacity",
              !art.pinned && "text-[var(--ink-tertiary)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
            )}
          >
            <Pin className="size-3.5" />
          </Button>
        </Card>
      ))}
    </div>
  );
}

function BacklogTab() {
  const activeFolder = useAppStore((s) => s.activeBacklogFolder);
  const backlog = useAppStore((s) => s.backlogs[activeFolder]);
  const pals = useAppStore((s) => s.pals);
  const loadBacklog = useAppStore((s) => s.loadBacklog);
  const addBacklog = useAppStore((s) => s.addBacklog);
  const startBacklog = useAppStore((s) => s.startBacklog);
  const toggleBacklogDone = useAppStore((s) => s.toggleBacklogDone);
  const removeBacklog = useAppStore((s) => s.removeBacklog);

  const [draft, setDraft] = React.useState("");

  const folderOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    map.set("/Users/demo/.paloally/home", "Palo");
    for (const p of pals) {
      map.set(p.cwd, p.cwd.split("/").pop() || p.name);
    }
    return Array.from(map.entries());
  }, [pals]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    await addBacklog(draft.trim());
    setDraft("");
  };

  const items = backlog?.items ?? [];

  return (
    <div className="flex flex-col gap-3 p-3">
      {/* Folder selector ToggleGroup */}
      <ToggleGroup
        type="single"
        variant="soft"
        size="sm"
        value={activeFolder}
        onValueChange={(val) => {
          if (val) void loadBacklog(val);
        }}
        className="w-full flex-wrap justify-start"
      >
        {folderOptions.map(([folder, label]) => (
          <ToggleGroupItem
            key={folder}
            value={folder}
            className="rounded-full px-2.5"
          >
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      {/* Add form */}
      <form onSubmit={(e) => void handleAdd(e)} className="flex items-center gap-1.5">
        <Input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="新增一条待办…"
          className="h-8 min-w-0 flex-1 text-[12px]"
        />
        <Button type="submit" size="icon">
          <Plus className="size-4" />
        </Button>
      </form>

      {/* Items */}
      <div className="flex flex-col gap-1.5">
        {items.map((item) => {
          const isDone = item.state === "done";
          const isDoing = item.state === "doing";
          return (
            <Card
              key={item.id}
              className="group flex-row items-start gap-2 rounded-[14px] px-2.5 py-2"
            >
              <button
                type="button"
                aria-label={isDone ? "标为未完成" : "标为完成"}
                onClick={() => void toggleBacklogDone(item.id, !isDone)}
                className={cn(
                  "mt-0.5 flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full transition-[color,background-color,transform] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] active:scale-90",
                  isDone
                    ? "bg-[var(--status-done)] text-white"
                    : "text-[var(--ink-tertiary)] hover:text-[var(--accent)]",
                )}
              >
                {isDone ? <Check className="h-3 w-3" /> : <Circle className="h-3.5 w-3.5" />}
              </button>

              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    "text-[12.5px] leading-[18px] transition-colors",
                    isDone
                      ? "line-through text-[var(--ink-tertiary)]"
                      : "text-[var(--ink-primary)]",
                  )}
                >
                  {item.text}
                </p>
                <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--ink-tertiary)]">
                  {isDoing && (
                    <Badge className="px-1.5 py-0 text-[10px]">
                      进行中{item.palName ? ` · ${item.palName}` : ""}
                    </Badge>
                  )}
                  {item.note && <span className="truncate">{item.note}</span>}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                {item.state === "queued" && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="开始执行"
                    onClick={() => void startBacklog(item.id)}
                    className="text-[var(--ink-secondary)] hover:text-[var(--accent)]"
                  >
                    <Play className="size-3" />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="删除"
                  onClick={() => void removeBacklog(item.id)}
                  className="text-[var(--ink-tertiary)] hover:text-[var(--status-danger)]"
                >
                  <Trash2 className="size-3" />
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function FilesTab() {
  const fileScope = useAppStore((s) => s.fileScope);
  const filePath = useAppStore((s) => s.filePath);
  const fileEntries = useAppStore((s) => s.fileEntries);
  const fileSearchResults = useAppStore((s) => s.fileSearchResults);
  const pals = useAppStore((s) => s.pals);
  const loadFiles = useAppStore((s) => s.loadFiles);
  const searchFiles = useAppStore((s) => s.searchFiles);
  const openFilePreview = useAppStore((s) => s.openFilePreview);

  const [query, setQuery] = React.useState("");

  const scopes: Array<{ key: string; label: string; scope: FileScope }> = [
    { key: "palo", label: "Palo", scope: { kind: "palo" } },
    ...pals.slice(0, 3).map((p) => ({
      key: `pal:${p.id}`,
      label: p.name,
      scope: { kind: "pal", id: p.id } as FileScope,
    })),
  ];

  const activeScopeKey =
    fileScope.kind === "pal" ? `pal:${fileScope.id}` : fileScope.kind;

  const breadcrumbs = filePath ? filePath.split("/").filter(Boolean) : [];

  return (
    <div className="flex flex-col gap-2.5 p-3">
      {/* Scope switch */}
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
        className="w-full flex-wrap justify-start"
      >
        {scopes.map((s) => (
          <ToggleGroupItem key={s.key} value={s.key} className="rounded-full px-2.5">
            {s.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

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
          placeholder="搜索文件…"
          className="h-8 pr-3 pl-8 text-[12px]"
        />
      </div>

      {/* Breadcrumbs */}
      {!fileSearchResults && breadcrumbs.length > 0 && (
        <div className="flex flex-wrap items-center gap-0.5 px-1 text-[11px] text-[var(--ink-tertiary)]">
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
        {fileSearchResults
          ? fileSearchResults.map((hit) => (
              <button
                key={hit.path}
                type="button"
                onClick={() => void openFilePreview(fileScope, hit.path)}
                className="flex w-full cursor-pointer items-center gap-2 rounded-[14px] px-3 py-1.5 text-left transition-colors outline-none hover:bg-[var(--bg-hover)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
              >
                <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--ink-tertiary)]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12px] font-medium text-[var(--ink-primary)]">
                    {hit.name}
                  </p>
                  <p className="truncate font-mono text-[10px] text-[var(--ink-tertiary)]">
                    {hit.path}
                  </p>
                </div>
              </button>
            ))
          : fileEntries.map((entry) => {
              const fullPath = filePath ? `${filePath}/${entry.name}` : entry.name;
              return (
                <button
                  key={fullPath}
                  type="button"
                  onClick={() =>
                    entry.kind === "dir"
                      ? void loadFiles(fileScope, fullPath)
                      : void openFilePreview(fileScope, fullPath)
                  }
                  className="flex w-full cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-left transition-colors outline-none hover:bg-[var(--bg-hover)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                >
                  {entry.kind === "dir" ? (
                    <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                  ) : (
                    <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--ink-tertiary)]" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-[12.5px] text-[var(--ink-primary)]">
                    {entry.name}
                  </span>
                  {entry.kind === "file" && (
                    <span className="tabular-nums text-[10px] text-[var(--ink-tertiary)]">
                      {entry.size} B
                    </span>
                  )}
                </button>
              );
            })}
      </div>
    </div>
  );
}

function PreviewTab() {
  const preview = useAppStore((s) => s.previewItem);
  const activeView = useAppStore((s) => s.activeView);
  const togglePinArtifact = useAppStore((s) => s.togglePinArtifact);
  const closePreviewTab = useAppStore((s) => s.closePreviewTab);
  const openDocumentInSplit = useAppStore((s) => s.openDocumentInSplit);
  const startWorkspaceDrag = useAppStore((s) => s.startWorkspaceDrag);
  const moveWorkspaceDrag = useAppStore((s) => s.moveWorkspaceDrag);
  const endWorkspaceDrag = useAppStore((s) => s.endWorkspaceDrag);

  if (!preview) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-[12px] text-[var(--ink-tertiary)]">
        从「成果」或「文件」点开一项查看内容
      </div>
    );
  }

  const inWorkspace = activeView.kind === "workspace";
  const docLeafId =
    preview.kind === "artifact" && preview.id
      ? `doc:artifact:${preview.id}`
      : `doc:${preview.path}`;

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!inWorkspace || e.button !== 0) return;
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
        prevCursor = document.body.style.cursor;
        prevSelect = document.body.style.userSelect;
        document.body.style.cursor = "grabbing";
        document.body.style.userSelect = "none";
        startWorkspaceDrag({
          sourceKind: "document",
          id: docLeafId,
          label: preview.title,
          isDoc: true,
          docPreview: preview,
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
    <div className="flex flex-col gap-3 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div
          onPointerDown={handleHeaderPointerDown}
          title={inWorkspace ? "拖入分屏面板以并排查看" : undefined}
          className={cn(
            "min-w-0 flex-1 select-none",
            inWorkspace && "cursor-grab active:cursor-grabbing",
          )}
        >
          <p className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
            {preview.title}
          </p>
          <p className="truncate font-mono text-[11px] text-[var(--ink-tertiary)]">
            {preview.path}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {inWorkspace && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="secondary"
                  size="icon-sm"
                  aria-label="在分屏中打开"
                  onClick={() =>
                    void openDocumentInSplit(activeView.workspaceId, preview)
                  }
                >
                  <Columns2 className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>在分屏中打开</TooltipContent>
            </Tooltip>
          )}
          {preview.kind === "artifact" && preview.id && (
            <Button
              variant={preview.pinned ? "soft" : "secondary"}
              size="icon-sm"
              aria-label={preview.pinned ? "取消置顶" : "置顶"}
              onClick={() => void togglePinArtifact(preview.id!, !preview.pinned)}
            >
              <Pin className="size-3.5" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="关闭预览"
            onClick={closePreviewTab}
            className="text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      <pre className="soft-scroll overflow-x-auto rounded-[16px] bg-[var(--bg-code)] p-3.5 font-mono text-[12px] leading-[19px] whitespace-pre-wrap break-words text-[var(--ink-primary)]">
        {preview.content}
      </pre>
    </div>
  );
}

/**
 * Right Inspector panel controlled by the 4 (+ preview) icon switches in TopBar.
 * Intentionally has no internal card title header.
 */
export function RightInspector({ width }: { width?: number }) {
  const inspectorTab = useAppStore((s) => s.inspectorTab);
  const previewItem = useAppStore((s) => s.previewItem);

  return (
    <aside
      data-slot="right-inspector"
      style={width != null ? { width } : undefined}
      className={cn(
        "flex h-full shrink-0 flex-col overflow-hidden rounded-[var(--r-sheet)] bg-[var(--bg-sheet)] shadow-[var(--shadow-sheet)]",
        width == null && "w-[var(--inspector-width)]",
      )}
    >
      <div
        key={inspectorTab}
        className="soft-scroll min-h-0 flex-1 overflow-y-auto pt-1 animate-in fade-in-0 duration-150"
      >
        {inspectorTab === "pending" && <PendingTab />}
        {inspectorTab === "library" && <LibraryTab />}
        {inspectorTab === "backlog" && <BacklogTab />}
        {inspectorTab === "files" && <FilesTab />}
        {inspectorTab === "preview" && previewItem && <PreviewTab />}
      </div>
    </aside>
  );
}
