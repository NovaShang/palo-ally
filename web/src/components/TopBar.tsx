import * as React from "react";
import {
  Archive,
  Bell,
  ChevronDown,
  Eye,
  FolderKanban,
  FolderOpen,
  Globe,
  Laptop,
  Layers,
  LayoutGrid,
  ListTodo,
  Minimize2,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Plus,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Square,
  Tablet,
  Trash2,
} from "lucide-react";
import { PaloMark } from "@/components/PaloMark";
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
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { LayoutNode, Pal, Workspace } from "@/protocol/types";
import { useAppStore, type InspectorTab } from "@/store/appStore";
import { LayoutTree, PALO_PANE } from "@/workbench/layoutTree";

function shortCwd(cwd: string): string {
  return cwd.replace(/^\/Users\/[^/]+/, "~");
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
  const loadPalDetail = useAppStore((s) => s.loadPalDetail);
  const setPalModel = useAppStore((s) => s.setPalModel);
  const setPalMode = useAppStore((s) => s.setPalMode);
  const compactPal = useAppStore((s) => s.compactPal);
  const stopPalTask = useAppStore((s) => s.stopPalTask);
  const endPal = useAppStore((s) => s.endPal);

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

  return (
    <Popover onOpenChange={(open) => open && void loadPalDetail(pal.id)}>
      <PopoverTrigger asChild>
        {trigger ?? (
          <Button
            variant="ghost"
            className="h-7 max-w-[440px] gap-1.5 px-2.5 text-left text-[13px] font-semibold text-[var(--ink-primary)] data-[state=open]:bg-[var(--bg-hover)]"
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: dotColor }}
            />
            <span className="truncate">{pal.name}</span>
            <span className="hidden truncate text-[12px] font-normal text-[var(--ink-tertiary)] lg:inline">
              · {shortCwd(pal.cwd)}
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-[var(--ink-tertiary)]" />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent align={align} className="w-[336px] space-y-4 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-[14px] font-semibold text-[var(--ink-primary)]">
              {pal.name}
            </p>
            <p className="truncate font-mono text-[11px] text-[var(--ink-tertiary)]">
              {pal.cwd}
            </p>
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                size="sm"
                variant="ghost"
                className="text-[var(--ink-tertiary)] hover:text-[var(--status-danger)]"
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

        {/* Context Bar */}
        <div className="space-y-2 rounded-[14px] bg-[var(--bg-subtle)] p-3">
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[var(--ink-secondary)]">上下文用量</span>
            <div className="flex items-center gap-2">
              <span className="tabular-nums font-medium text-[var(--ink-primary)]">
                {pal.contextPct ?? 0}%
              </span>
              <Button
                size="xs"
                variant="secondary"
                className="bg-[var(--bg-sheet)] shadow-[var(--shadow-tab)] hover:bg-[var(--bg-hover)]"
                onClick={() => void compactPal(pal.id)}
              >
                <Minimize2 className="size-3" />
                压缩
              </Button>
            </div>
          </div>
          <Progress value={pal.contextPct ?? 0} />
        </div>

        {/* Model Select */}
        {detail && detail.models.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-[var(--ink-tertiary)]">模型</p>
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
            <p className="text-[11px] font-semibold text-[var(--ink-tertiary)]">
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
            <p className="text-[11px] font-semibold text-[var(--ink-tertiary)]">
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
            <p className="text-[11px] font-semibold text-[var(--ink-tertiary)]">
              进行中的任务
            </p>
            <div className="space-y-1.5">
              {detail.tasks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 rounded-[12px] bg-[var(--bg-subtle)] px-2.5 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-medium text-[var(--ink-primary)]">
                      {t.title}
                    </p>
                    {t.summary && (
                      <p className="truncate text-[11px] text-[var(--ink-tertiary)]">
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
      </PopoverContent>
    </Popover>
  );
}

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
  const hostName = useAppStore((s) => s.hostName);
  const contextPct = status?.contextPct ?? 34;

  const dotColor = status?.busy
    ? "var(--status-working)"
    : status?.online
      ? "var(--accent)"
      : "var(--status-idle)";

  return (
    <Popover>
      <PopoverTrigger asChild>
        {trigger ?? (
          <Button
            variant="ghost"
            className="h-7 gap-1.5 px-2.5 text-[13px] font-semibold text-[var(--ink-primary)] data-[state=open]:bg-[var(--bg-hover)]"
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
      <PopoverContent align={align} className="w-[300px] space-y-3 p-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)]">
            <PaloMark size={24} />
          </div>
          <div className="min-w-0">
            <p className="truncate text-[14px] font-semibold text-[var(--ink-primary)]">
              {name}
            </p>
            <p className="truncate text-[11px] text-[var(--ink-tertiary)]">
              {status?.online ? `在线 · ${hostName}` : "离线"}
            </p>
          </div>
        </div>

        <div className="space-y-2 rounded-[14px] bg-[var(--bg-subtle)] p-3">
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[var(--ink-secondary)]">当前模型</span>
            <span className="font-mono text-[11px] text-[var(--ink-primary)]">
              {status?.model ?? "claude-opus-4-6"}
            </span>
          </div>
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[var(--ink-secondary)]">上下文用量</span>
            <span className="tabular-nums font-medium text-[var(--ink-primary)]">
              {contextPct}%
            </span>
          </div>
          <Progress value={contextPct} />
        </div>
      </PopoverContent>
    </Popover>
  );
}

function WorkspaceCenterInfo({ workspace }: { workspace: Workspace }) {
  const pals = useAppStore((s) => s.pals);
  const updateWorkspaceLayout = useAppStore((s) => s.updateWorkspaceLayout);
  const addPaneToWorkspace = useAppStore((s) => s.addPaneToWorkspace);
  const renameWorkspace = useAppStore((s) => s.renameWorkspace);
  const openCreateDialog = useAppStore((s) => s.openCreateDialog);
  const deleteWorkspace = useAppStore((s) => s.deleteWorkspace);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false);
  const [renameOpen, setRenameOpen] = React.useState(false);
  const [renameDraft, setRenameDraft] = React.useState("");

  const tree: LayoutNode | null = React.useMemo(() => {
    return LayoutTree.reconciled(workspace.layout, workspace.memberIds);
  }, [workspace.layout, workspace.memberIds]);

  const leaves = tree ? LayoutTree.leafOrder(tree) : [];
  const hasPalo = leaves.includes(PALO_PANE);
  const availablePals = pals.filter((p) => !leaves.includes(p.id));

  const handleAddPane = (id: string) => {
    void addPaneToWorkspace(workspace.id, id);
  };

  const handleEvenTile = () => {
    if (leaves.length === 0) return;
    const next = LayoutTree.tiledPreset(leaves);
    if (next) void updateWorkspaceLayout(workspace.id, next);
  };

  const handleTogglePalo = () => {
    if (!tree) {
      void updateWorkspaceLayout(workspace.id, LayoutTree.single(PALO_PANE));
      return;
    }
    if (hasPalo) {
      void updateWorkspaceLayout(workspace.id, LayoutTree.remove(PALO_PANE, tree));
    } else {
      handleAddPane(PALO_PANE);
    }
  };

  const submitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    await renameWorkspace(workspace.id, trimmed);
    setRenameOpen(false);
  };

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <div className="flex min-w-0 items-center gap-1.5 pr-1">
        <FolderKanban className="size-3.5 shrink-0 text-[var(--accent)]" />
        <span className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
          {workspace.name || "未命名工作区"}
        </span>
        <Badge
          variant="secondary"
          className="px-2 py-0 text-[11px] font-normal tabular-nums text-[var(--ink-tertiary)]"
        >
          {leaves.length} 屏
        </Badge>
      </div>

      <Button
        variant={hasPalo ? "soft" : "ghost"}
        size="xs"
        onClick={handleTogglePalo}
      >
        <Sparkles className="size-3" />
        Palo
      </Button>

      <Button variant="ghost" size="xs" onClick={handleEvenTile}>
        <LayoutGrid className="size-3" />
        均分
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="xs">
            <Plus className="size-3" />
            agent
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center">
          <DropdownMenuItem onClick={() => openCreateDialog("pal", workspace.id)}>
            <Plus className="size-3.5" />
            新建 agent 到此工作区
          </DropdownMenuItem>
          {availablePals.length > 0 && (
            <>
              <DropdownMenuSeparator />
              {availablePals.slice(0, 6).map((p) => (
                <DropdownMenuItem key={p.id} onClick={() => handleAddPane(p.id)}>
                  加入「{p.name}」
                </DropdownMenuItem>
              ))}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="更多操作"
            className="text-[var(--ink-tertiary)]"
          >
            <MoreHorizontal className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center">
          <DropdownMenuItem
            onClick={() => {
              setRenameDraft(workspace.name);
              setRenameOpen(true);
            }}
          >
            <Pencil className="size-3.5" />
            重命名工作区…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => setConfirmDeleteOpen(true)}
          >
            <Trash2 className="size-3.5" />
            解散工作区（保留 agent）
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent className="sm:max-w-[380px]">
          <DialogHeader>
            <DialogTitle>重命名工作区</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void submitRename(e)} className="space-y-4">
            <Input
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              placeholder="输入新的工作区名称"
              maxLength={40}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setRenameOpen(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={!renameDraft.trim()}>
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              解散「{workspace.name || "未命名工作区"}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              只会解散这个分屏布局，工作区里的 agent 和对话记录都会完整保留在侧边栏中。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void deleteWorkspace(workspace.id)}
            >
              解散工作区
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function deviceIcon(platform?: string, label = "") {
  if (platform === "web") return Globe;
  if (platform === "mac") return Laptop;
  if (label.includes("iPad")) return Tablet;
  return Smartphone;
}

/**
 * Unified single-row top bar spanning the entire desktop shell:
 * - Left: [Palo logo] [Device switcher]  [Settings] [Sidebar toggle]
 * - Center: active workspace info (+ split actions) or active agent / Palo info
 * - Right: 4 trackless icon buttons for 等你, 成果, 待办, 文件 (+ dynamic 预览)
 *          with solid accent active state
 */
export function TopBar() {
  const activeView = useAppStore((s) => s.activeView);
  const settings = useAppStore((s) => s.settings);
  const status = useAppStore((s) => s.status);
  const hostName = useAppStore((s) => s.hostName);
  const devices = useAppStore((s) => s.devices);
  const pals = useAppStore((s) => s.pals);
  const workspaces = useAppStore((s) => s.workspaces);
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);
  const inspectorOpen = useAppStore((s) => s.inspectorOpen);
  const inspectorTab = useAppStore((s) => s.inspectorTab);
  const previewItem = useAppStore((s) => s.previewItem);
  const pendingItems = useAppStore((s) => s.pendingItems);

  const selectAssistant = useAppStore((s) => s.selectAssistant);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const setInspectorOpen = useAppStore((s) => s.setInspectorOpen);
  const setInspectorTab = useAppStore((s) => s.setInspectorTab);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setDevicesOpen = useAppStore((s) => s.setDevicesOpen);
  const chatSearchOpen = useAppStore((s) => s.chatSearchOpen);
  const setChatSearchOpen = useAppStore((s) => s.setChatSearchOpen);

  const deviceOptions = React.useMemo(() => {
    const seen = new Set<string>([hostName]);
    const list: Array<{
      deviceId: string;
      label: string;
      platform?: "ios" | "mac" | "web";
      online: boolean;
    }> = [
      {
        deviceId: "host-current",
        label: hostName,
        platform: "mac",
        online: true,
      },
    ];
    for (const d of devices) {
      if (d.current || seen.has(d.label)) continue;
      seen.add(d.label);
      list.push({
        deviceId: d.deviceId,
        label: d.label,
        platform: d.platform,
        online: d.online,
      });
    }
    return list;
  }, [hostName, devices]);

  const [selectedDeviceId, setSelectedDeviceId] = React.useState("host-current");
  const activeDevice =
    deviceOptions.find((d) => d.deviceId === selectedDeviceId) ?? deviceOptions[0];
  const ActiveDeviceIcon = deviceIcon(activeDevice.platform, activeDevice.label);

  const activeWorkspace =
    activeView.kind === "workspace"
      ? workspaces.find((w) => w.id === activeView.workspaceId)
      : undefined;
  const activePal =
    activeView.kind === "pal"
      ? pals.find((p) => p.id === activeView.palId)
      : undefined;

  const assistantName = settings?.assistantName || "Palo";
  const openPendingCount = pendingItems.filter((i) => i.status === "open").length;

  const palSubtitle = activePal
    ? activePal.activity ||
      (activePal.status === "asleep" ? "休眠中 · 发消息自动唤醒" : undefined)
    : status?.busy
      ? status.activity || "正在思考…"
      : undefined;

  const handleInspectorChange = (val: string) => {
    if (!val) {
      setInspectorOpen(false);
    } else {
      setInspectorTab(val as InspectorTab);
      setInspectorOpen(true);
    }
  };

  return (
    <header
      data-slot="app-topbar"
      className="grid h-8 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-1 select-none"
    >
      {/* Left: Identity group ([Palo logo] [Device switcher]) + Controls group ([Settings] [Sidebar toggle]) */}
      <div className="flex min-w-0 items-center justify-start gap-1.5">
        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Palo"
                onClick={selectAssistant}
              >
                <PaloMark size={22} />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">回到 Palo</TooltipContent>
          </Tooltip>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-label="切换设备"
                className="gap-1.5 px-2.5 text-[13px] font-medium text-[var(--ink-primary)] data-[state=open]:bg-[var(--bg-hover)]"
              >
                <ActiveDeviceIcon className="size-3.5 shrink-0 text-[var(--ink-secondary)]" />
                <span className="max-w-[120px] truncate">
                  {activeDevice.label}
                </span>
                <ChevronDown className="size-3 shrink-0 text-[var(--ink-tertiary)]" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[240px]">
              <DropdownMenuLabel>切换设备</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={activeDevice.deviceId}
                onValueChange={setSelectedDeviceId}
              >
                {deviceOptions.map((dev) => {
                  const Icon = deviceIcon(dev.platform, dev.label);
                  return (
                    <DropdownMenuRadioItem
                      key={dev.deviceId}
                      value={dev.deviceId}
                      className="gap-2"
                    >
                      <Icon className="size-3.5 shrink-0 text-[var(--ink-secondary)]" />
                      <span className="min-w-0 flex-1 truncate">
                        {dev.label}
                      </span>
                      <span
                        className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{
                          backgroundColor: dev.online
                            ? "var(--status-done)"
                            : "var(--status-idle)",
                        }}
                      />
                    </DropdownMenuRadioItem>
                  );
                })}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setDevicesOpen(true)}>
                <Laptop className="size-3.5" />
                设备与额度详情…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="设置"
                onClick={() => setSettingsOpen(true)}
                className="text-[var(--ink-secondary)]"
              >
                <Settings className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">设置</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="切换侧边栏"
                onClick={toggleSidebar}
                className={cn(
                  "text-[var(--ink-secondary)]",
                  sidebarCollapsed &&
                    "bg-[var(--bg-sheet)] text-[var(--ink-primary)] shadow-[var(--shadow-tab)]",
                )}
              >
                <PanelLeft className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">侧边栏 (⌘B)</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* Center: current workspace or agent / Palo info */}
      <div className="flex min-w-0 items-center justify-center gap-1.5">
        {activeWorkspace ? (
          <WorkspaceCenterInfo workspace={activeWorkspace} />
        ) : activePal ? (
          <>
            <PalDetailPopover pal={activePal} />
            {palSubtitle && (
              <span className="hidden max-w-[200px] truncate text-[12px] text-[var(--ink-tertiary)] xl:inline">
                {palSubtitle}
              </span>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={chatSearchOpen ? "soft" : "ghost"}
                  size="icon-xs"
                  aria-label="搜索对话"
                  onClick={() => setChatSearchOpen(!chatSearchOpen)}
                  className={cn(
                    "ml-0.5 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]",
                    chatSearchOpen && "text-[var(--accent)]",
                  )}
                >
                  <Search className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">搜索对话 (⌘F)</TooltipContent>
            </Tooltip>
          </>
        ) : (
          <>
            <AssistantDetailPopover name={assistantName} />
            {palSubtitle && (
              <span className="hidden max-w-[200px] truncate text-[12px] text-[var(--ink-tertiary)] xl:inline">
                {palSubtitle}
              </span>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={chatSearchOpen ? "soft" : "ghost"}
                  size="icon-xs"
                  aria-label="搜索对话"
                  onClick={() => setChatSearchOpen(!chatSearchOpen)}
                  className={cn(
                    "ml-0.5 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]",
                    chatSearchOpen && "text-[var(--accent)]",
                  )}
                >
                  <Search className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">搜索对话 (⌘F)</TooltipContent>
            </Tooltip>
          </>
        )}
      </div>

      {/* Right: 4 trackless icon buttons for 等你, 成果, 待办, 文件 (+ 预览) with solid accent active state */}
      <div className="flex min-w-0 items-center justify-end gap-1">
        <ToggleGroup
          type="single"
          aria-label="右侧面板"
          value={inspectorOpen ? inspectorTab : ""}
          onValueChange={handleInspectorChange}
          className="h-8 gap-1 bg-transparent p-0"
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <ToggleGroupItem
                  value="pending"
                  aria-label="等你"
                  className="group/item relative size-7 min-w-0 p-0 text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] data-[state=on]:bg-[var(--accent)] data-[state=on]:text-[var(--ink-on-accent)] data-[state=on]:shadow-none data-[state=on]:hover:bg-[var(--accent-hover)]"
                >
                  <Bell className="size-3.5" />
                  {openPendingCount > 0 && (
                    <span className="pointer-events-none absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[9px] leading-none font-semibold text-[var(--ink-on-accent)] ring-2 ring-[var(--bg-chrome)] tabular-nums group-data-[state=on]/item:bg-[var(--bg-sheet)] group-data-[state=on]/item:text-[var(--accent)]">
                      {openPendingCount}
                    </span>
                  )}
                </ToggleGroupItem>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {openPendingCount > 0 ? `等你 (${openPendingCount})` : "等你"}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <ToggleGroupItem
                  value="library"
                  aria-label="成果"
                  className="group/item relative size-7 min-w-0 p-0 text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] data-[state=on]:bg-[var(--accent)] data-[state=on]:text-[var(--ink-on-accent)] data-[state=on]:shadow-none data-[state=on]:hover:bg-[var(--accent-hover)]"
                >
                  <Layers className="size-3.5" />
                </ToggleGroupItem>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">成果</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <ToggleGroupItem
                  value="backlog"
                  aria-label="待办"
                  className="group/item relative size-7 min-w-0 p-0 text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] data-[state=on]:bg-[var(--accent)] data-[state=on]:text-[var(--ink-on-accent)] data-[state=on]:shadow-none data-[state=on]:hover:bg-[var(--accent-hover)]"
                >
                  <ListTodo className="size-3.5" />
                </ToggleGroupItem>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">待办</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <ToggleGroupItem
                  value="files"
                  aria-label="文件"
                  className="group/item relative size-7 min-w-0 p-0 text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] data-[state=on]:bg-[var(--accent)] data-[state=on]:text-[var(--ink-on-accent)] data-[state=on]:shadow-none data-[state=on]:hover:bg-[var(--accent-hover)]"
                >
                  <FolderOpen className="size-3.5" />
                </ToggleGroupItem>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">文件</TooltipContent>
          </Tooltip>

          {previewItem && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <ToggleGroupItem
                    value="preview"
                    aria-label="预览"
                    className="group/item relative size-7 min-w-0 p-0 text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] data-[state=on]:bg-[var(--accent)] data-[state=on]:text-[var(--ink-on-accent)] data-[state=on]:shadow-none data-[state=on]:hover:bg-[var(--accent-hover)]"
                  >
                    <Eye className="size-3.5" />
                  </ToggleGroupItem>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                预览 · {previewItem.title}
              </TooltipContent>
            </Tooltip>
          )}
        </ToggleGroup>
      </div>
    </header>
  );
}
