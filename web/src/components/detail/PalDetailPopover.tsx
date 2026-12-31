import * as React from "react";
import {
  Archive,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  Copy,
  FolderOpen,
  Minimize2,
  Pencil,
  Square,
  Terminal,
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Pal } from "@/protocol/types";
import { useAppStore } from "@/store/appStore";

function shortCwd(cwd: string): string {
  return cwd.replace(/^\/Users\/[^/]+/, "~");
}

function formatUsd(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return "$0.00";
  return val < 0.01 ? "<$0.01" : `$${val.toFixed(2)}`;
}

export function PalDetailPopover({
  pal,
  trigger,
  align = "center",
}: {
  pal: Pal;
  trigger?: React.ReactNode;
  align?: "start" | "center" | "end";
}) {
  const detail = useAppStore((s) => s.palDetails[pal.id]);
  const workspaces = useAppStore((s) => s.workspaces);
  const harnesses = useAppStore((s) => s.harnesses);

  const loadPalDetail = useAppStore((s) => s.loadPalDetail);
  const setPalModel = useAppStore((s) => s.setPalModel);
  const setPalMode = useAppStore((s) => s.setPalMode);
  const renamePal = useAppStore((s) => s.renamePal);
  const compactPal = useAppStore((s) => s.compactPal);
  const stopPalTask = useAppStore((s) => s.stopPalTask);
  const endPal = useAppStore((s) => s.endPal);
  const openMemoryDialog = useAppStore((s) => s.openMemoryDialog);
  const openPalFilesInInspector = useAppStore((s) => s.openPalFilesInInspector);
  const getPalTerminalCommand = useAppStore((s) => s.getPalTerminalCommand);
  const openPalInTerminal = useAppStore((s) => s.openPalInTerminal);
  const revealPalFolder = useAppStore((s) => s.revealPalFolder);
  const movePalToWorkspace = useAppStore((s) => s.movePalToWorkspace);
  const selectWorkspace = useAppStore((s) => s.selectWorkspace);

  const [open, setOpen] = React.useState(false);
  const [renaming, setRenaming] = React.useState(false);
  const [nameDraft, setNameDraft] = React.useState(pal.name);
  const [copiedCmd, setCopiedCmd] = React.useState(false);
  const [terminalNotice, setTerminalNotice] = React.useState<string | null>(null);
  const [pastOpen, setPastOpen] = React.useState(false);

  React.useEffect(() => {
    setNameDraft(pal.name);
  }, [pal.name]);

  const harness = harnesses[pal.harness ?? "claude"] ?? Object.values(harnesses)[0];
  const canRename = harness?.features.rename ?? true;
  const canTerminal = harness?.features.takeOverTerminal ?? true;
  const canMemory = harness?.features.projectMemory ?? true;
  const memoryFileLabel = harness?.memory?.projectFile ?? "CLAUDE.md";

  const modeLabels: Record<string, string> = {
    default: "每次询问",
    acceptEdits: "自动改文件",
    auto: "智能放行",
    dontAsk: "免打扰",
  };

  const selectedModelId = detail?.modelOption ?? detail?.model ?? "";
  const activeModel = detail?.models.find((m) => m.id === selectedModelId);
  const efforts = activeModel?.efforts?.length ? activeModel.efforts : detail?.efforts ?? [];

  const dotColor =
    pal.attention === "waiting"
      ? "var(--status-waiting)"
      : pal.attention === "working"
        ? "var(--status-working)"
        : pal.attention === "done"
          ? "var(--status-done)"
          : "var(--status-idle)";

  const currentWs = workspaces.find((w) => w.id === pal.workspaceId);

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameDraft.trim()) return;
    await renamePal(pal.id, nameDraft.trim());
    setRenaming(false);
  };

  const handleCopyTerminalCmd = async () => {
    const cmd = await getPalTerminalCommand(pal.id);
    if (!cmd) return;
    await navigator.clipboard?.writeText(cmd).catch(() => {});
    setCopiedCmd(true);
    setTerminalNotice(`已复制：${cmd}`);
    window.setTimeout(() => {
      setCopiedCmd(false);
      setTerminalNotice(null);
    }, 2400);
  };

  const handleOpenTerminal = async () => {
    const res = await openPalInTerminal(pal.id);
    setTerminalNotice(res.ok ? "已在终端接管该会话" : "当前主机不支持打开终端");
    window.setTimeout(() => setTerminalNotice(null), 2400);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) void loadPalDetail(pal.id);
        if (!next) setRenaming(false);
      }}
    >
      <PopoverTrigger asChild>
        {trigger ?? (
          <Button
            variant="ghost"
            className="h-7 max-w-[440px] gap-1.5 px-2.5 text-left text-[13px]/[20px] font-semibold text-[var(--ink-primary)] data-[state=open]:bg-[var(--bg-hover)]"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: dotColor }}
            />
            <span className="truncate">{pal.name}</span>
            <span className="hidden truncate text-[12px]/[18px] font-normal text-[var(--ink-tertiary)] lg:inline">
              · {shortCwd(pal.cwd)}
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-[var(--ink-tertiary)]" />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent
        align={align}
        data-slot="pal-detail-popover"
        className="soft-scroll max-h-[82vh] w-[368px] space-y-3.5 overflow-y-auto p-4"
      >
        {/* Header with inline rename & archive */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            {renaming ? (
              <form
                onSubmit={(e) => void handleRenameSubmit(e)}
                className="flex items-center gap-1"
              >
                <Input
                  autoFocus
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  className="h-7 text-[13px]/[20px]"
                />
                <Button type="submit" size="icon-xs" aria-label="确认重命名">
                  <Check className="size-3.5" />
                </Button>
              </form>
            ) : (
              <div className="flex items-center gap-1">
                <p className="truncate text-[14px]/[20px] font-semibold text-[var(--ink-primary)]">
                  {pal.name}
                </p>
                {canRename && (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label="重命名 agent"
                    onClick={() => setRenaming(true)}
                    className="h-5 w-5 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
                  >
                    <Pencil className="size-3" />
                  </Button>
                )}
              </div>
            )}
            <p className="truncate font-mono text-[11px]/[16px] text-[var(--ink-tertiary)]">
              {pal.cwd}
            </p>
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                size="xs"
                variant="ghost"
                className="shrink-0 text-[var(--ink-tertiary)] hover:text-[var(--status-danger)]"
              >
                <Archive className="size-3.5" />
                归档
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>归档「{pal.name}」？</AlertDialogTitle>
                <AlertDialogDescription>
                  归档后它将从侧边栏移入「已归档」，对话历史会保留，随时可以恢复。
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
        </div>

        {/* Context & Cost Card */}
        <div className="space-y-2 rounded-[14px] bg-[var(--bg-subtle)] p-3">
          <div className="flex items-center justify-between text-[12px]/[18px]">
            <span className="text-[var(--ink-secondary)]">上下文用量</span>
            <div className="flex items-center gap-2">
              <span className="tabular-nums font-medium text-[var(--ink-primary)]">
                {pal.contextPct ?? 0}%
              </span>
              <Button
                size="xs"
                variant="secondary"
                className="h-6 bg-[var(--bg-sheet)] shadow-[var(--shadow-tab)] hover:bg-[var(--bg-hover)]"
                onClick={() => void compactPal(pal.id)}
              >
                <Minimize2 className="size-3" />
                压缩
              </Button>
            </div>
          </div>
          <Progress value={pal.contextPct ?? 0} />
          {detail && (
            <div className="flex items-center justify-between pt-0.5 text-[11px]/[16px] text-[var(--ink-tertiary)]">
              <span>
                今日费用{" "}
                <strong className="font-medium tabular-nums text-[var(--ink-secondary)]">
                  {formatUsd(detail.spentToday)}
                </strong>
              </span>
              <span>
                累计{" "}
                <strong className="font-medium tabular-nums text-[var(--ink-secondary)]">
                  {formatUsd(detail.costTotalUsd)}
                </strong>
              </span>
            </div>
          )}
        </div>

        {/* Quick tools row */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="secondary"
            className="bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]"
            onClick={() => {
              void openPalFilesInInspector(pal.id);
              setOpen(false);
            }}
          >
            <FolderOpen className="size-3" />
            文件树
          </Button>
          {canMemory && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              data-slot="open-pal-memory-btn"
              className="bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]"
              onClick={() => {
                setOpen(false);
                openMemoryDialog(pal.id, `${pal.name} · ${memoryFileLabel}`);
              }}
            >
              <BookOpen className="size-3" />
              项目记忆
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="secondary"
            data-slot="copy-resume-btn"
            className="bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]"
            onClick={() => void handleCopyTerminalCmd()}
          >
            {copiedCmd ? (
              <Check className="size-3 text-[var(--status-done)]" />
            ) : (
              <Copy className="size-3" />
            )}
            复制恢复命令
          </Button>
          {canTerminal && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)]"
              onClick={() => void handleOpenTerminal()}
            >
              <Terminal className="size-3" />
              终端接管
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="text-[var(--ink-secondary)]"
            onClick={() => void revealPalFolder(pal.id, "finder")}
          >
            访达显示
          </Button>
        </div>

        {terminalNotice && (
          <p className="truncate rounded-[10px] bg-[var(--bg-code)] px-2.5 py-1.5 font-mono text-[11px]/[16px] text-[var(--ink-secondary)]">
            {terminalNotice}
          </p>
        )}

        {/* Workspace quick action */}
        {workspaces.length > 0 && (
          <div className="flex items-center justify-between gap-2 rounded-[14px] bg-[var(--bg-subtle)]/70 px-3 py-2 text-[12px]/[18px]">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[var(--ink-secondary)]">
              <Columns2 className="size-3.5 shrink-0 text-[var(--ink-tertiary)]" />
              <span className="truncate">
                {currentWs ? `所属：${currentWs.name}` : "未加入工作区"}
              </span>
            </span>
            {currentWs ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-6 px-2 text-[11px]/[16px] text-[var(--accent)]"
                onClick={() => {
                  selectWorkspace(currentWs.id);
                  setOpen(false);
                }}
              >
                去分屏查看
              </Button>
            ) : (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-6 px-2 text-[11px]/[16px] text-[var(--accent)]"
                onClick={() => void movePalToWorkspace(pal.id, workspaces[0].id)}
              >
                移入「{workspaces[0].name}」
              </Button>
            )}
          </div>
        )}

        {/* Model Select */}
        {detail && detail.models.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">模型</p>
            <Select
              value={selectedModelId}
              onValueChange={(val) => {
                const m = detail.models.find((item) => item.id === val);
                void setPalModel(pal.id, val, m?.efforts.at(-1));
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="选择模型" />
              </SelectTrigger>
              <SelectContent>
                {detail.models.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Effort ToggleGroup */}
        {detail && efforts.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
              思考强度
            </p>
            <ToggleGroup
              type="single"
              value={detail.effort ?? efforts.at(-1) ?? ""}
              onValueChange={(val) => {
                if (val && selectedModelId) {
                  void setPalModel(pal.id, selectedModelId, val);
                }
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

        {/* Permission mode ToggleGroup */}
        {detail && detail.permissionModes.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
              权限模式
            </p>
            <ToggleGroup
              type="single"
              variant="soft"
              value={detail.permissionMode}
              onValueChange={(val) => {
                if (val) void setPalMode(pal.id, val);
              }}
              className="grid w-full grid-cols-2 gap-1.5"
            >
              {detail.permissionModes.map((mode) => (
                <ToggleGroupItem
                  key={mode}
                  value={mode}
                  className="h-8 justify-start px-3"
                >
                  {modeLabels[mode] ?? mode}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        )}

        {/* Running Tasks */}
        {detail && detail.tasks.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
              进行中的任务
            </p>
            <div className="space-y-1.5">
              {detail.tasks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 rounded-[12px] bg-[var(--bg-subtle)] px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px]/[18px] font-medium text-[var(--ink-primary)]">
                      {t.title}
                    </p>
                    {t.summary && (
                      <p className="truncate text-[11px]/[16px] text-[var(--ink-tertiary)]">
                        {t.summary}
                      </p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="停止任务"
                    onClick={() => void stopPalTask(pal.id, t.id)}
                    className="text-[var(--ink-tertiary)] hover:text-[var(--status-danger)]"
                  >
                    <Square className="size-3 fill-current" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Past Tasks */}
        {detail && detail.pastTasks.length > 0 && (
          <Collapsible open={pastOpen} onOpenChange={setPastOpen}>
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center gap-1 text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)] hover:text-[var(--ink-secondary)]"
              >
                <ChevronRight
                  className={`size-3.5 transition-transform duration-150 ${pastOpen ? "rotate-90" : ""}`}
                />
                历史任务（{detail.pastTasks.length}）
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-1.5 space-y-1.5">
              {detail.pastTasks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 rounded-[12px] bg-[var(--bg-subtle)]/65 px-2.5 py-1.5"
                >
                  <span className="min-w-0 flex-1 truncate text-[12px]/[18px] text-[var(--ink-secondary)]">
                    {t.title}
                  </span>
                  <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px]/[14px]">
                    {t.status === "done"
                      ? "已完成"
                      : t.status === "stopped"
                        ? "已停止"
                        : "失败"}
                  </Badge>
                </div>
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}
      </PopoverContent>
    </Popover>
  );
}
