import * as React from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Check,
  ChevronDown,
  Circle,
  GripVertical,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  UserRound,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { BacklogItem, Pal } from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

function SortableQueuedRow({
  item,
  pals,
  editing,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onAssign,
  onStart,
  onMarkDone,
  onDelete,
}: {
  item: BacklogItem;
  pals: Pal[];
  editing: boolean;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: (text: string, note: string) => Promise<void>;
  onAssign: (agentId: string | null) => Promise<void>;
  onStart: () => Promise<void>;
  onMarkDone: () => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id, disabled: editing });

  const [textDraft, setTextDraft] = React.useState(item.text);
  const [noteDraft, setNoteDraft] = React.useState(item.note ?? "");
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (editing) {
      setTextDraft(item.text);
      setNoteDraft(item.note ?? "");
    }
  }, [editing, item.text, item.note]);

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const assignedPal = item.pal
    ? pals.find((p) => p.id === item.pal)
    : undefined;
  const assignedLabel = assignedPal?.name ?? item.palName;

  const submitEdit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = textDraft.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      await onSaveEdit(trimmed, noteDraft);
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <Card
        ref={setNodeRef}
        style={style}
        data-slot="backlog-edit-card"
        className="flex flex-col gap-2 rounded-[16px] bg-[var(--bg-subtle)]/90 p-2.5 shadow-none ring-1 ring-[var(--accent)]/35"
      >
        <form onSubmit={(e) => void submitEdit(e)} className="flex flex-col gap-2">
          <Input
            autoFocus
            data-slot="backlog-edit-title"
            value={textDraft}
            onChange={(e) => setTextDraft(e.target.value)}
            placeholder="待办内容"
            className="h-8 bg-[var(--bg-sheet)] text-[13px]/[20px]"
          />
          <Textarea
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="备注（可选）"
            rows={2}
            className="min-h-[54px] resize-none rounded-[14px] bg-[var(--bg-sheet)] px-3 py-2 text-[12px]/[16px]"
          />
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  data-slot="backlog-assign-trigger"
                  className="h-6 max-w-[140px] gap-1 px-2 text-[11px]/[16px]"
                >
                  <UserRound className="size-3 shrink-0" />
                  <span className="truncate">{assignedLabel || "未指派"}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-[180px]">
                <DropdownMenuItem onClick={() => void onAssign(null)}>
                  未指派
                </DropdownMenuItem>
                {pals.length > 0 && <DropdownMenuSeparator />}
                {pals.map((pal) => (
                  <DropdownMenuItem
                    key={pal.id}
                    onClick={() => void onAssign(pal.id)}
                  >
                    <span className="truncate">{pal.name}</span>
                    {item.pal === pal.id && (
                      <Check className="ml-auto size-3.5 text-[var(--accent)]" />
                    )}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => void onStart()}
                className="h-6 gap-1 px-2 text-[11px]/[16px]"
              >
                <Play className="size-3" />
                开始
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={onCancelEdit}
                className="h-6 px-2 text-[11px]/[16px]"
              >
                取消
              </Button>
              <Button
                type="submit"
                size="xs"
                data-slot="backlog-edit-save"
                disabled={!textDraft.trim() || saving}
                className="h-6 px-2.5 text-[11px]/[16px]"
              >
                保存
              </Button>
            </div>
          </div>
        </form>
      </Card>
    );
  }

  return (
    <Card
      ref={setNodeRef}
      style={style}
      data-slot="backlog-queued-row"
      data-backlog-id={item.id}
      className={cn(
        "group flex-row items-start gap-1.5 rounded-[14px] px-2 py-2 transition-shadow",
        isDragging && "z-20 bg-[var(--bg-sheet)] opacity-90 shadow-[var(--shadow-popover)]",
      )}
    >
      <button
        type="button"
        aria-label="拖动排序"
        data-slot="backlog-drag-handle"
        {...attributes}
        {...listeners}
        className="mt-0.5 flex h-4 w-4 shrink-0 cursor-grab items-center justify-center rounded-full text-[var(--ink-tertiary)]/70 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] active:cursor-grabbing"
      >
        <GripVertical className="size-3" />
      </button>

      <button
        type="button"
        aria-label="标为完成"
        onClick={() => void onMarkDone()}
        className="mt-0.5 flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--ink-tertiary)] transition-[color,transform] duration-150 outline-none hover:text-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] active:scale-90"
      >
        <Circle className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={onStartEdit}
        className="min-w-0 flex-1 cursor-pointer text-left outline-none focus-visible:underline"
      >
        <p className="text-[13px]/[18px] text-[var(--ink-primary)]">
          {item.text}
        </p>
        {(item.note || assignedLabel) && (
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]/[16px] text-[var(--ink-tertiary)]">
            {assignedLabel && (
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px]/[14px] font-normal">
                {assignedLabel}
              </Badge>
            )}
            {item.note && <span className="truncate">{item.note}</span>}
          </div>
        )}
      </button>

      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="开始执行"
              onClick={() => void onStart()}
              className="text-[var(--ink-secondary)] hover:text-[var(--accent)]"
            >
              <Play className="size-3" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>开始执行</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="删除待办"
              onClick={() => void onDelete()}
              className="text-[var(--ink-tertiary)] hover:text-[var(--status-danger)]"
            >
              <Trash2 className="size-3" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>删除</TooltipContent>
        </Tooltip>
      </div>
    </Card>
  );
}

interface DeletedUndoState {
  item: BacklogItem;
  to: number;
  folder: string;
}

export function BacklogTab() {
  const activeFolder = useAppStore((s) => s.activeBacklogFolder);
  const assistantBacklogFolder = useAppStore((s) => s.assistantBacklogFolder);
  const backlog = useAppStore((s) => s.backlogs[activeFolder]);
  const pals = useAppStore((s) => s.pals);
  const selectPal = useAppStore((s) => s.selectPal);
  const loadBacklog = useAppStore((s) => s.loadBacklog);
  const addBacklog = useAppStore((s) => s.addBacklog);
  const startBacklog = useAppStore((s) => s.startBacklog);
  const toggleBacklogDone = useAppStore((s) => s.toggleBacklogDone);
  const moveBacklog = useAppStore((s) => s.moveBacklog);
  const updateBacklog = useAppStore((s) => s.updateBacklog);
  const assignBacklog = useAppStore((s) => s.assignBacklog);
  const removeBacklog = useAppStore((s) => s.removeBacklog);
  const restoreBacklog = useAppStore((s) => s.restoreBacklog);

  const { t } = useI18n();
  const [draft, setDraft] = React.useState("");
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [doneOpen, setDoneOpen] = React.useState(false);
  const [optimisticQueuedIds, setOptimisticQueuedIds] = React.useState<string[] | null>(null);
  const [undoState, setUndoState] = React.useState<DeletedUndoState | null>(null);
  const undoTimerRef = React.useRef<number | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  React.useEffect(() => {
    setEditingId(null);
    setOptimisticQueuedIds(null);
  }, [activeFolder]);

  React.useEffect(() => {
    return () => {
      if (undoTimerRef.current != null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const folderOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    const paloFolder = assistantBacklogFolder || activeFolder;
    if (paloFolder) map.set(paloFolder, "Palo");
    for (const p of pals) {
      map.set(p.cwd, p.cwd.split("/").pop() || p.name);
    }
    return Array.from(map.entries());
  }, [assistantBacklogFolder, activeFolder, pals]);

  const items = backlog?.items ?? [];
  const doingItems = React.useMemo(
    () => items.filter((i) => i.state === "doing"),
    [items],
  );
  const rawQueuedItems = React.useMemo(
    () => items.filter((i) => i.state === "queued"),
    [items],
  );
  const queuedItems = React.useMemo(() => {
    if (!optimisticQueuedIds) return rawQueuedItems;
    const byId = new Map(rawQueuedItems.map((i) => [i.id, i]));
    const ordered: BacklogItem[] = [];
    for (const id of optimisticQueuedIds) {
      const hit = byId.get(id);
      if (hit) {
        ordered.push(hit);
        byId.delete(id);
      }
    }
    return [...ordered, ...byId.values()];
  }, [rawQueuedItems, optimisticQueuedIds]);

  const doneItems = React.useMemo(
    () => items.filter((i) => i.state === "done"),
    [items],
  );

  React.useEffect(() => {
    if (optimisticQueuedIds) {
      const current = rawQueuedItems.map((i) => i.id).join(",");
      const opt = optimisticQueuedIds.join(",");
      if (current === opt) {
        setOptimisticQueuedIds(null);
      }
    }
  }, [rawQueuedItems, optimisticQueuedIds]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    await addBacklog(draft.trim());
    setDraft("");
  };

  const handleDelete = async (item: BacklogItem) => {
    const stateList = items.filter((i) => i.state === item.state);
    const to = Math.max(0, stateList.findIndex((i) => i.id === item.id));
    if (editingId === item.id) setEditingId(null);
    await removeBacklog(item.id);
    if (undoTimerRef.current != null) window.clearTimeout(undoTimerRef.current);
    setUndoState({ item, to, folder: activeFolder });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoState(null);
      undoTimerRef.current = null;
    }, 5000);
  };

  const handleUndo = async () => {
    if (!undoState) return;
    const target = undoState;
    if (undoTimerRef.current != null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoState(null);
    if (target.folder !== activeFolder) {
      await loadBacklog(target.folder);
    }
    await restoreBacklog(target.item, target.to);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = queuedItems.findIndex((i) => i.id === active.id);
    const newIndex = queuedItems.findIndex((i) => i.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const nextOrder = arrayMove(queuedItems, oldIndex, newIndex).map((i) => i.id);
    setOptimisticQueuedIds(nextOrder);
    void moveBacklog(String(active.id), newIndex).finally(() => {
      setOptimisticQueuedIds(null);
    });
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="soft-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 pb-16">
        {/* Folder selector */}
        <ToggleGroup
          type="single"
          variant="soft"
          size="sm"
          value={activeFolder}
          onValueChange={(val) => {
            if (val) void loadBacklog(val);
          }}
          className="w-full flex-wrap justify-start gap-1"
        >
          {folderOptions.map(([folder, label]) => (
            <ToggleGroupItem
              key={folder}
              value={folder}
              className="rounded-full px-2.5 text-[12px]/[16px]"
            >
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>

        {/* Doing section */}
        {doingItems.length > 0 && (
          <section className="space-y-1.5">
            <p className="px-1 text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
              {t("backlog.doing", { n: doingItems.length })}
            </p>
            <div className="flex flex-col gap-1.5">
              {doingItems.map((item) => {
                const pal = item.pal
                  ? pals.find((p) => p.id === item.pal)
                  : undefined;
                const badgeLabel = pal?.name ?? item.palName;
                return (
                  <Card
                    key={item.id}
                    data-slot="backlog-doing-row"
                    className="group flex-row items-start gap-2 rounded-[14px] px-2.5 py-2"
                  >
                    <button
                      type="button"
                      aria-label="标为完成"
                      onClick={() => void toggleBacklogDone(item.id, true)}
                      className="mt-0.5 flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--accent)] transition-transform hover:scale-105 active:scale-90"
                    >
                      <Circle className="h-3.5 w-3.5 fill-[var(--accent)]/15" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px]/[18px] text-[var(--ink-primary)]">
                        {item.text}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]/[16px] text-[var(--ink-tertiary)]">
                        {badgeLabel && (
                          <button
                            type="button"
                            onClick={() => item.pal && selectPal(item.pal)}
                            className={cn(
                              "inline-flex cursor-pointer items-center rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px]/[16px] font-medium text-[var(--accent)] transition-opacity hover:opacity-85",
                              !item.pal && "cursor-default",
                            )}
                          >
                            {badgeLabel}
                          </button>
                        )}
                        {item.note && <span className="truncate">{item.note}</span>}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label="移回排队"
                            onClick={() => void toggleBacklogDone(item.id, false)}
                            className="text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                          >
                            <RotateCcw className="size-3" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>移回排队</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label="删除待办"
                            onClick={() => void handleDelete(item)}
                            className="text-[var(--ink-tertiary)] hover:text-[var(--status-danger)]"
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>删除</TooltipContent>
                      </Tooltip>
                    </div>
                  </Card>
                );
              })}
            </div>
          </section>
        )}

        {/* Queued section (DnD sortable) */}
        <section className="space-y-1.5">
          <p className="px-1 text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
            {t("backlog.queued", { n: queuedItems.length })}
          </p>
          {queuedItems.length === 0 ? (
            <div className="rounded-[16px] bg-[var(--bg-subtle)]/55 px-4 py-5 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
              {t("backlog.empty")}
            </div>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={queuedItems.map((i) => i.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className="flex flex-col gap-1.5">
                  {queuedItems.map((item) => (
                    <SortableQueuedRow
                      key={item.id}
                      item={item}
                      pals={pals}
                      editing={editingId === item.id}
                      onStartEdit={() => setEditingId(item.id)}
                      onCancelEdit={() => setEditingId(null)}
                      onSaveEdit={async (text, note) => {
                        await updateBacklog(item.id, { text, note });
                        setEditingId(null);
                      }}
                      onAssign={async (agentId) => {
                        await assignBacklog(item.id, agentId);
                      }}
                      onStart={async () => {
                        setEditingId(null);
                        await startBacklog(item.id, item.pal);
                      }}
                      onMarkDone={() => toggleBacklogDone(item.id, true)}
                      onDelete={() => handleDelete(item)}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </section>

        {/* Done section (collapsed by default) */}
        {doneItems.length > 0 && (
          <Collapsible open={doneOpen} onOpenChange={setDoneOpen}>
            <CollapsibleTrigger asChild>
              <button
                type="button"
                data-slot="backlog-done-toggle"
                className="flex w-full cursor-pointer items-center gap-1.5 rounded-full px-1.5 py-1 text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink-secondary)]"
              >
                <ChevronDown
                  className={cn(
                    "size-3.5 transition-transform duration-150",
                    !doneOpen && "-rotate-90",
                  )}
                />
                <span>{t("backlog.done", { n: doneItems.length })}</span>
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-1.5 flex flex-col gap-1">
              {doneItems.map((item) => (
                <Card
                  key={item.id}
                  data-slot="backlog-done-row"
                  className="group flex-row items-start gap-2 rounded-[14px] bg-[var(--bg-subtle)]/50 px-2.5 py-1.5 shadow-none"
                >
                  <button
                    type="button"
                    aria-label="标为未完成"
                    onClick={() => void toggleBacklogDone(item.id, false)}
                    className="mt-0.5 flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--status-done)] text-white transition-transform active:scale-90"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <p className="min-w-0 flex-1 text-[12px] leading-[18px] text-[var(--ink-tertiary)] line-through">
                    {item.text}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="删除待办"
                    onClick={() => void handleDelete(item)}
                    className="shrink-0 text-[var(--ink-tertiary)] opacity-0 transition-opacity hover:text-[var(--status-danger)] group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Trash2 className="size-3" />
                  </Button>
                </Card>
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>

      {/* Undo toast */}
      {undoState && (
        <div
          data-slot="backlog-undo-toast"
          className="absolute right-3 bottom-14 left-3 z-20 flex items-center justify-between gap-2 rounded-full bg-[var(--ink-primary)] px-3.5 py-2 text-[12px]/[16px] text-[var(--bg-sheet)] shadow-[var(--shadow-popover)] animate-in fade-in-0 slide-in-from-bottom-2 duration-150"
        >
          <span className="min-w-0 truncate">
            已删除「{undoState.item.text}」
          </span>
          <button
            type="button"
            onClick={() => void handleUndo()}
            className="shrink-0 cursor-pointer rounded-full bg-[var(--bg-sheet)]/18 px-2.5 py-0.5 font-medium text-[var(--bg-sheet)] transition-colors hover:bg-[var(--bg-sheet)]/28"
          >
            {t("backlog.undo")}
          </button>
        </div>
      )}

      {/* Pinned quick-add composer */}
      <form
        onSubmit={(e) => void handleAdd(e)}
        className="flex shrink-0 items-center gap-1.5 px-3 pt-1 pb-3"
      >
        <Input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("backlog.addPlaceholder")}
          className="h-8 min-w-0 flex-1 text-[12px]/[18px]"
        />
        <Button type="submit" size="icon" aria-label={t("backlog.addLabel")}>
          <Plus className="size-4" />
        </Button>
      </form>
    </div>
  );
}
