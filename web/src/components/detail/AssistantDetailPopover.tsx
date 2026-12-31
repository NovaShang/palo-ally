import * as React from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  Loader2,
  Minimize2,
  Plus,
  Square,
  Trash2,
} from "lucide-react";
import { PaloMark } from "@/components/PaloMark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/appStore";
import { THEME_PRESETS } from "@/theme/themes";

export function AssistantDetailPopover({
  name,
  trigger,
  align = "center",
}: {
  name: string;
  trigger?: React.ReactNode;
  align?: "start" | "center" | "end";
}) {
  const status = useAppStore((s) => s.status);
  const settings = useAppStore((s) => s.settings);
  const hostName = useAppStore((s) => s.hostName);
  const modelInfo = useAppStore((s) => s.modelInfo);
  const watches = useAppStore((s) => s.watches);
  const tasks = useAppStore((s) => s.tasks);
  const themeId = useAppStore((s) => s.themeId);

  const loadModelInfo = useAppStore((s) => s.loadModelInfo);
  const setAssistantModel = useAppStore((s) => s.setAssistantModel);
  const compactAssistant = useAppStore((s) => s.compactAssistant);
  const stopAssistant = useAppStore((s) => s.stopAssistant);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const setThemeId = useAppStore((s) => s.setThemeId);
  const addWatch = useAppStore((s) => s.addWatch);
  const updateWatch = useAppStore((s) => s.updateWatch);
  const removeWatch = useAppStore((s) => s.removeWatch);
  const stopTask = useAppStore((s) => s.stopTask);
  const openMemoryDialog = useAppStore((s) => s.openMemoryDialog);

  const [open, setOpen] = React.useState(false);
  const [nameDraft, setNameDraft] = React.useState(name);
  const [editingName, setEditingName] = React.useState(false);
  const [addingWatch, setAddingWatch] = React.useState(false);
  const [watchTitle, setWatchTitle] = React.useState("");
  const [watchKind, setWatchKind] = React.useState<"schedule" | "check">("schedule");
  const [watchInstruction, setWatchInstruction] = React.useState("");
  const [watchTiming, setWatchTiming] = React.useState("09:00");

  React.useEffect(() => {
    setNameDraft(settings?.assistantName || name);
  }, [name, settings?.assistantName]);

  const contextPct = status?.contextPct ?? 34;
  const dotColor = status?.busy
    ? "var(--status-working)"
    : status?.online
      ? "var(--accent)"
      : "var(--status-idle)";

  const selectedModel = modelInfo?.setting ?? modelInfo?.model ?? status?.model ?? "";
  const activeModelObj = modelInfo?.models.find((m) => m.value === selectedModel);
  const efforts = activeModelObj?.efforts ?? [];

  const handleSaveName = async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    await updateSettings({ assistantName: trimmed });
    setEditingName(false);
  };

  const handleAddWatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!watchTitle.trim()) return;
    await addWatch({
      title: watchTitle.trim(),
      kind: watchKind,
      instruction: watchInstruction.trim() || watchTitle.trim(),
      ...(watchKind === "schedule"
        ? { at: [watchTiming.trim() || "09:00"] }
        : { intervalMinutes: Math.max(5, Number(watchTiming) || 15) }),
    });
    setWatchTitle("");
    setWatchInstruction("");
    setAddingWatch(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void loadModelInfo();
      }}
    >
      <PopoverTrigger asChild>
        {trigger ?? (
          <Button
            variant="ghost"
            className="h-7 gap-1.5 px-2.5 text-[13px]/[20px] font-semibold text-[var(--ink-primary)] data-[state=open]:bg-[var(--bg-hover)]"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: dotColor }}
            />
            <span className="truncate">{name}</span>
            <ChevronDown className="size-3.5 shrink-0 text-[var(--ink-tertiary)]" />
          </Button>
        )}
      </PopoverTrigger>

      <PopoverContent
        align={align}
        data-slot="assistant-detail-popover"
        className="w-[376px] max-h-[82vh] overflow-y-auto soft-scroll p-3.5"
      >
        <div className="mb-3 flex items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)]">
              <PaloMark size={22} />
            </div>
            <div className="min-w-0 flex-1">
              {editingName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveName();
                  }}
                  className="flex items-center gap-1"
                >
                  <Input
                    autoFocus
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    className="h-7 text-[13px]/[20px]"
                  />
                  <Button type="submit" size="icon-xs" aria-label="保存名字">
                    <Check className="size-3.5" />
                  </Button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingName(true)}
                  title="点击修改助理名字"
                  className="truncate text-left text-[14px]/[20px] font-semibold text-[var(--ink-primary)] hover:text-[var(--accent)]"
                >
                  {name}
                </button>
              )}
              <p className="truncate text-[11px]/[16px] text-[var(--ink-tertiary)]">
                {status?.online ? `在线 · ${hostName}` : "离线"}
                {status?.busy ? " · 正在回复" : ""}
              </p>
            </div>
          </div>

          {status?.busy && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => void stopAssistant()}
              className="shrink-0 gap-1 bg-[var(--status-danger-bg)] text-[var(--status-danger)] hover:opacity-90"
            >
              <Square className="size-2.5 fill-current" />
              停下
            </Button>
          )}
        </div>

        <Tabs defaultValue="overview" className="w-full gap-3">
          <TabsList className="grid w-full grid-cols-3 rounded-full bg-[var(--bg-subtle)] p-0.5">
            <TabsTrigger value="overview" className="rounded-full text-[12px]/[18px]">
              概览
            </TabsTrigger>
            <TabsTrigger value="watches" className="rounded-full text-[12px]/[18px]">
              巡检 ({watches.length})
            </TabsTrigger>
            <TabsTrigger value="tasks" className="rounded-full text-[12px]/[18px]">
              记录 ({tasks.length})
            </TabsTrigger>
          </TabsList>

          {/* Overview Tab */}
          <TabsContent value="overview" className="mt-0 space-y-3">
            {/* Context & compact */}
            <div className="space-y-2 rounded-[14px] bg-[var(--bg-subtle)] p-3">
              <div className="flex items-center justify-between text-[12px]/[18px]">
                <span className="text-[var(--ink-secondary)]">上下文用量</span>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums font-medium text-[var(--ink-primary)]">
                    {contextPct}%
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    className="h-6 bg-[var(--bg-sheet)] shadow-[var(--shadow-tab)] hover:bg-[var(--bg-hover)]"
                    onClick={() => {
                      void compactAssistant();
                      setOpen(false);
                    }}
                  >
                    <Minimize2 className="size-3" />
                    压缩
                  </Button>
                </div>
              </div>
              <Progress value={contextPct} />
            </div>

            {/* Model select */}
            {modelInfo && modelInfo.models.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
                  模型
                </p>
                <Select
                  value={selectedModel}
                  onValueChange={(val) => {
                    const m = modelInfo.models.find((x) => x.value === val);
                    void setAssistantModel(val, m?.efforts.at(-1) ?? null);
                  }}
                >
                  <SelectTrigger className="h-8 w-full text-[13px]/[20px]">
                    <SelectValue placeholder="选择模型" />
                  </SelectTrigger>
                  <SelectContent>
                    {modelInfo.models.map((m) => (
                      <SelectItem key={m.value} value={m.value}>
                        {m.displayName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Effort */}
            {efforts.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
                  思考强度
                </p>
                <ToggleGroup
                  type="single"
                  value={modelInfo?.effort ?? status?.effort ?? efforts.at(-1) ?? ""}
                  onValueChange={(val) => {
                    if (val) void setAssistantModel(selectedModel, val);
                  }}
                  className="w-full"
                >
                  {efforts.map((eff) => (
                    <ToggleGroupItem key={eff} value={eff} className="flex-1 capitalize">
                      {eff}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
            )}

            {/* Identity theme color swatches */}
            <div className="space-y-1.5">
              <p className="text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
                主题色
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {THEME_PRESETS.map((preset) => {
                  const active = preset.id === themeId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      title={preset.name}
                      aria-label={`切换主题色：${preset.name}`}
                      onClick={() => setThemeId(preset.id)}
                      className={cn(
                        "h-6 w-6 cursor-pointer rounded-full transition-transform hover:scale-110 outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
                        active && "ring-2 ring-[var(--ink-primary)] ring-offset-2 ring-offset-[var(--bg-popover)]",
                      )}
                      style={{ backgroundColor: preset.light }}
                    />
                  );
                })}
              </div>
            </div>

            <Button
              type="button"
              variant="secondary"
              data-slot="open-assistant-memory-btn"
              onClick={() => {
                setOpen(false);
                openMemoryDialog(undefined, `${name} 记忆`);
              }}
              className="w-full justify-center gap-1.5 bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]"
            >
              <BookOpen className="size-3.5 text-[var(--accent)]" />
              打开记忆编辑器
            </Button>
          </TabsContent>

          {/* Watches Tab */}
          <TabsContent value="watches" className="mt-0 space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <span className="text-[11px]/[16px] text-[var(--ink-tertiary)]">
                定时提醒与主动检查
              </span>
              <Button
                type="button"
                size="xs"
                variant="soft"
                onClick={() => setAddingWatch((v) => !v)}
              >
                <Plus className="size-3" />
                新增巡检
              </Button>
            </div>

            {addingWatch && (
              <form
                onSubmit={(e) => void handleAddWatch(e)}
                className="space-y-2 rounded-[14px] bg-[var(--bg-subtle)] p-3"
              >
                <Input
                  value={watchTitle}
                  onChange={(e) => setWatchTitle(e.target.value)}
                  placeholder="标题，例如：晚间复盘"
                  className="h-8 text-[12px]/[18px]"
                />
                <div className="flex items-center gap-1.5">
                  <ToggleGroup
                    type="single"
                    size="sm"
                    value={watchKind}
                    onValueChange={(v) => {
                      if (v === "schedule" || v === "check") {
                        setWatchKind(v);
                        setWatchTiming(v === "schedule" ? "09:00" : "15");
                      }
                    }}
                  >
                    <ToggleGroupItem value="schedule" className="px-2.5 text-[12px]/[16px]">
                      定时
                    </ToggleGroupItem>
                    <ToggleGroupItem value="check" className="px-2.5 text-[12px]/[16px]">
                      间隔
                    </ToggleGroupItem>
                  </ToggleGroup>
                  <Input
                    value={watchTiming}
                    onChange={(e) => setWatchTiming(e.target.value)}
                    placeholder={watchKind === "schedule" ? "09:00" : "分钟"}
                    className="h-8 flex-1 text-[12px]/[18px]"
                  />
                </div>
                <Input
                  value={watchInstruction}
                  onChange={(e) => setWatchInstruction(e.target.value)}
                  placeholder="指令说明（可选）"
                  className="h-8 text-[12px]/[18px]"
                />
                <div className="flex justify-end gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => setAddingWatch(false)}
                  >
                    取消
                  </Button>
                  <Button type="submit" size="xs" disabled={!watchTitle.trim()}>
                    保存
                  </Button>
                </div>
              </form>
            )}

            <div className="space-y-1.5">
              {watches.length === 0 ? (
                <p className="rounded-[14px] bg-[var(--bg-subtle)]/70 p-4 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
                  还没有定时巡检
                </p>
              ) : (
                watches.map((w) => (
                  <div
                    key={w.id}
                    className="flex items-start justify-between gap-2 rounded-[14px] bg-[var(--bg-subtle)]/80 px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <Clock className="size-3 shrink-0 text-[var(--accent)]" />
                        <span className="truncate text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
                          {w.title}
                        </span>
                        <Badge variant="secondary" className="px-1.5 py-0 text-[10px]/[14px]">
                          {w.kind === "schedule"
                            ? w.at?.[0] ?? w.cron ?? "定时"
                            : `每 ${w.intervalMinutes ?? 15}m`}
                        </Badge>
                      </div>
                      <p className="line-clamp-2 text-[11px]/[16px] text-[var(--ink-tertiary)]">
                        {w.progress || w.instruction}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                      <Switch
                        checked={w.enabled}
                        aria-label={`开关巡检 ${w.title}`}
                        onCheckedChange={(checked) =>
                          void updateWatch(w.id, { enabled: checked })
                        }
                      />
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={`删除巡检 ${w.title}`}
                        onClick={() => void removeWatch(w.id)}
                        className="text-[var(--ink-tertiary)] hover:text-[var(--status-danger)]"
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </TabsContent>

          {/* Tasks Tab */}
          <TabsContent value="tasks" className="mt-0 space-y-1.5">
            {tasks.length === 0 ? (
              <p className="rounded-[14px] bg-[var(--bg-subtle)]/70 p-4 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
                暂无任务记录
              </p>
            ) : (
              tasks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-start justify-between gap-2 rounded-[14px] bg-[var(--bg-subtle)]/80 px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      {t.status === "running" ? (
                        <Loader2 className="size-3 shrink-0 animate-spin text-[var(--status-working)]" />
                      ) : (
                        <span
                          className={cn(
                            "h-2 w-2 shrink-0 rounded-full",
                            t.status === "done"
                              ? "bg-[var(--status-done)]"
                              : t.status === "failed"
                                ? "bg-[var(--status-danger)]"
                                : "bg-[var(--status-idle)]",
                          )}
                        />
                      )}
                      <span className="truncate text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
                        {t.title}
                      </span>
                    </div>
                    {t.summary && (
                      <p className="line-clamp-2 text-[11px]/[16px] text-[var(--ink-tertiary)]">
                        {t.summary}
                      </p>
                    )}
                  </div>
                  {t.status === "running" && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="停止任务"
                      onClick={() => void stopTask(t.id)}
                      className="text-[var(--ink-tertiary)] hover:text-[var(--status-danger)]"
                    >
                      <Square className="size-3 fill-current" />
                    </Button>
                  )}
                </div>
              ))
            )}
          </TabsContent>
        </Tabs>
      </PopoverContent>
    </Popover>
  );
}
