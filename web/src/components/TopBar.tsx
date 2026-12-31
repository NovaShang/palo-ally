import * as React from "react";
import {
  Bell,
  ChevronDown,
  ExternalLink,
  FolderKanban,
  FolderOpen,
  Globe,
  Laptop,
  Layers,
  LayoutGrid,
  Link2,
  ListTodo,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import { AssistantDetailPopover } from "@/components/detail/AssistantDetailPopover";
import { PalDetailPopover } from "@/components/detail/PalDetailPopover";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useI18n } from "@/i18n";
import { formatShortcut } from "@/lib/shortcuts";
import { cn, workspaceTitle } from "@/lib/utils";
import { routeLabel } from "@/protocol/pairing";
import type { LayoutNode, Workspace } from "@/protocol/types";
import {
  contextKeyOf,
  makeDefaultTabsState,
  PINNED_TAB_COUNT,
  useAppStore,
  type InspectorTab,
} from "@/store/appStore";
import { LayoutTree, PALO_PANE } from "@/workbench/layoutTree";

export { AssistantDetailPopover, PalDetailPopover };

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
  const { t } = useI18n();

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
        <span className="truncate text-[13px]/[20px] font-semibold text-[var(--ink-primary)]">
          {workspaceTitle(workspace, pals)}
        </span>
        <Badge
          variant="secondary"
          className="px-2 py-0 text-[11px]/[16px] font-normal tabular-nums text-[var(--ink-tertiary)]"
        >
          {t("common.screens", { n: leaves.length })}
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
        {t("topbar.ws.evenTile")}
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="xs">
            <Plus className="size-3" />
            {t("topbar.ws.agent")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center">
          <DropdownMenuItem onClick={() => openCreateDialog("pal", workspace.id)}>
            <Plus className="size-3.5" />
            {t("topbar.ws.newAgentInWs")}
          </DropdownMenuItem>
          {availablePals.length > 0 && (
            <>
              <DropdownMenuSeparator />
              {availablePals.slice(0, 6).map((p) => (
                <DropdownMenuItem key={p.id} onClick={() => handleAddPane(p.id)}>
                  {t("topbar.ws.addExisting", { name: p.name })}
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
            aria-label={t("topbar.ws.more")}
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
            {t("topbar.ws.rename")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => setConfirmDeleteOpen(true)}
          >
            <Trash2 className="size-3.5" />
            {t("topbar.ws.dissolve")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent className="sm:max-w-[380px]">
          <DialogHeader>
            <DialogTitle>{t("topbar.ws.renameTitle")}</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void submitRename(e)} className="space-y-4">
            <Input
              autoFocus
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              placeholder={t("topbar.ws.renamePlaceholder")}
              maxLength={40}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setRenameOpen(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={!renameDraft.trim()}>
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("topbar.ws.dissolveTitle", { name: workspaceTitle(workspace, pals) })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("topbar.ws.dissolveDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void deleteWorkspace(workspace.id)}
            >
              {t("topbar.ws.dissolveAction")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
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
  const connectionMode = useAppStore((s) => s.connectionMode);
  const connectionState = useAppStore((s) => s.connectionState);
  const connectionRoute = useAppStore((s) => s.connectionRoute);
  const localServerAvailable = useAppStore((s) => s.localServerAvailable);
  const pairedHost = useAppStore((s) => s.pairedHost);
  const savedHosts = useAppStore((s) => s.savedHosts);
  const pals = useAppStore((s) => s.pals);
  const workspaces = useAppStore((s) => s.workspaces);
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);
  const inspectorOpen = useAppStore((s) => s.inspectorOpen);
  const workbenchTabs = useAppStore((s) => s.workbenchTabs);
  const pendingItems = useAppStore((s) => s.pendingItems);

  const selectAssistant = useAppStore((s) => s.selectAssistant);
  const selectPal = useAppStore((s) => s.selectPal);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const setInspectorOpen = useAppStore((s) => s.setInspectorOpen);
  const setInspectorTab = useAppStore((s) => s.setInspectorTab);
  const openWebTab = useAppStore((s) => s.openWebTab);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const setDevicesOpen = useAppStore((s) => s.setDevicesOpen);
  const setPairingOpen = useAppStore((s) => s.setPairingOpen);
  const connectToLocalServer = useAppStore((s) => s.connectToLocalServer);
  const reconnectNow = useAppStore((s) => s.reconnectNow);
  const switchToDemoMode = useAppStore((s) => s.switchToDemoMode);
  const chatSearchOpen = useAppStore((s) => s.chatSearchOpen);
  const setChatSearchOpen = useAppStore((s) => s.setChatSearchOpen);
  const [summaryOpen, setSummaryOpen] = React.useState(false);
  const { t } = useI18n();

  const hostStatusDot =
    connectionState === "online"
      ? "var(--status-done)"
      : connectionState === "reconnecting" || connectionState === "connecting"
        ? "var(--status-waiting)"
        : "var(--status-danger)";
  const hostRouteText =
    connectionMode === "demo"
      ? t("route.demo")
      : connectionMode === "local"
        ? connectionState === "online"
          ? t("route.localDirect")
          : connectionState === "reconnecting" || connectionState === "connecting"
            ? t("route.reconnectingLocal")
            : t("route.localDisconnected")
        : connectionState === "online"
          ? pairedHost?.skipRelay
            ? connectionRoute === "local"
              ? t("route.localDirect")
              : t("route.directSuffix", { route: routeLabel(connectionRoute) })
            : routeLabel(connectionRoute)
          : connectionState === "reconnecting" || connectionState === "connecting"
            ? t("route.reconnecting")
            : connectionState === "rejected"
              ? t("route.rejected")
              : t("route.disconnected");
  const otherSavedHosts = savedHosts.filter(
    (h) => h.daemonId !== pairedHost?.daemonId,
  );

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
  const waitingPals = pals.filter((p) => p.attention === "waiting");
  const donePals = pals.filter((p) => p.attention === "done");
  const summaryParts: string[] = [];
  if (waitingPals.length > 0) summaryParts.push(t("topbar.summary.waiting", { n: waitingPals.length }));
  if (donePals.length > 0) summaryParts.push(t("topbar.summary.done", { n: donePals.length }));

  const palSubtitle = activePal
    ? activePal.activity ||
      (activePal.status === "asleep" ? t("topbar.status.asleep") : undefined)
    : status?.busy
      ? status.activity || t("topbar.status.thinking")
      : undefined;

  const activeTabsState =
    workbenchTabs[contextKeyOf(activeView)] ?? makeDefaultTabsState();
  const activeTabObj = activeTabsState.tabs[activeTabsState.active];
  const pinnedToggleValue =
    inspectorOpen &&
    activeTabsState.active < PINNED_TAB_COUNT &&
    activeTabObj
      ? activeTabObj.kind
      : "";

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
      {/* Left: Identity group ([Palo logo] [Host dropdown]) + Controls group ([Settings] [Sidebar toggle]) */}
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
            <TooltipContent side="bottom">{t("topbar.backToPalo")}</TooltipContent>
          </Tooltip>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                data-slot="host-switcher-trigger"
                aria-label={t("topbar.switchDevice")}
                className="gap-1.5 px-2.5 text-[13px]/[20px] font-medium text-[var(--ink-primary)] data-[state=open]:bg-[var(--bg-hover)]"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: hostStatusDot }}
                />
                <span className="max-w-[128px] truncate">{hostName}</span>
                <ChevronDown className="size-3 shrink-0 text-[var(--ink-tertiary)]" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-[260px]">
              <DropdownMenuLabel className="flex items-center justify-between gap-2">
                <span className="truncate">{hostName}</span>
                <Badge
                  variant={connectionState === "online" ? "success" : "secondary"}
                  className="shrink-0 px-1.5 py-0 text-[10px]/[14px] font-normal"
                >
                  {hostRouteText}
                </Badge>
              </DropdownMenuLabel>

              {(connectionMode === "paired" || connectionMode === "local") &&
                connectionState !== "online" && (
                  <DropdownMenuItem onClick={() => void reconnectNow()}>
                    <RefreshCw className="size-3.5" />
                    {t("topbar.reconnectNow")}
                  </DropdownMenuItem>
                )}

              {localServerAvailable && connectionMode !== "local" && (
                <DropdownMenuItem
                  data-slot="menu-connect-local"
                  onClick={() => void connectToLocalServer()}
                >
                  <Zap className="size-3.5 text-[var(--accent)]" />
                  {t("topbar.connectLocal")}
                </DropdownMenuItem>
              )}

              <DropdownMenuItem onClick={() => setPairingOpen(true)}>
                <Link2 className="size-3.5" />
                {t("topbar.pairHost")}
              </DropdownMenuItem>

              {(connectionMode === "paired" || connectionMode === "local") && (
                <DropdownMenuItem onClick={() => void switchToDemoMode()}>
                  <Sparkles className="size-3.5" />
                  {t("topbar.switchToDemo")}
                </DropdownMenuItem>
              )}

              {otherSavedHosts.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-[11px]/[16px] font-normal text-[var(--ink-tertiary)]">
                    {t("topbar.otherHostsTab")}
                  </DropdownMenuLabel>
                  {otherSavedHosts.map((h) => (
                    <DropdownMenuItem
                      key={h.daemonId}
                      onClick={() =>
                        window.open(
                          `${window.location.origin}/?host=${encodeURIComponent(h.daemonId)}`,
                          "_blank",
                          "noopener,noreferrer",
                        )
                      }
                    >
                      <Laptop className="size-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">
                        {h.hostLabel || h.daemonId}
                      </span>
                      <ExternalLink className="size-3 shrink-0 text-[var(--ink-tertiary)]" />
                    </DropdownMenuItem>
                  ))}
                </>
              )}

              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setDevicesOpen(true)}>
                <Laptop className="size-3.5" />
                {t("topbar.devicesAndQuota")}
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
                aria-label={t("topbar.settings")}
                onClick={() => setSettingsOpen(true)}
                className="text-[var(--ink-secondary)]"
              >
                <Settings className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t("topbar.settings")}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("topbar.toggleSidebar")}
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
            <TooltipContent side="bottom">
              {t("topbar.toggleSidebar")} ({formatShortcut(["mod", "B"])})
            </TooltipContent>
          </Tooltip>

          {sidebarCollapsed && summaryParts.length > 0 && (
            <Popover open={summaryOpen} onOpenChange={setSummaryOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  data-slot="collapsed-status-summary"
                  className="ml-1 inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-[var(--bg-sheet)] px-2.5 text-[11px]/[16px] font-medium whitespace-nowrap text-[var(--ink-primary)] shadow-[var(--shadow-tab)] transition-colors hover:bg-[var(--bg-hover)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor:
                        waitingPals.length > 0
                          ? "var(--status-waiting)"
                          : "var(--status-done)",
                    }}
                  />
                  <span className="tabular-nums">{summaryParts.join(" · ")}</span>
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-[248px] p-1.5">
                <div className="flex flex-col gap-0.5">
                  {waitingPals.length > 0 && (
                    <div className="px-2.5 pt-1 pb-0.5 text-[10px]/[14px] font-semibold tracking-wide text-[var(--ink-tertiary)]">
                      等你确认 ({waitingPals.length})
                    </div>
                  )}
                  {waitingPals.map((pal) => (
                    <button
                      key={pal.id}
                      type="button"
                      onClick={() => {
                        selectPal(pal.id);
                        setSummaryOpen(false);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-full px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: "var(--status-waiting)" }}
                      />
                      <span className="min-w-0 flex-1 truncate text-[12px]/[18px] font-medium text-[var(--ink-primary)]">
                        {pal.name}
                      </span>
                      {pal.pending > 0 && (
                        <Badge variant="warning" className="px-1.5 py-0 text-[10px]/[14px] tabular-nums">
                          {pal.pending}
                        </Badge>
                      )}
                    </button>
                  ))}

                  {donePals.length > 0 && (
                    <div className="px-2.5 pt-1.5 pb-0.5 text-[10px]/[14px] font-semibold tracking-wide text-[var(--ink-tertiary)]">
                      刚做完 ({donePals.length})
                    </div>
                  )}
                  {donePals.map((pal) => (
                    <button
                      key={pal.id}
                      type="button"
                      onClick={() => {
                        selectPal(pal.id);
                        setSummaryOpen(false);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-full px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: "var(--status-done)" }}
                      />
                      <span className="min-w-0 flex-1 truncate text-[12px]/[18px] font-medium text-[var(--ink-primary)]">
                        {pal.name}
                      </span>
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>
      </div>

      {/* Center: current workspace or agent / Palo info */}
      <div className="flex min-w-0 items-center justify-center gap-1.5">
        {activeWorkspace ? (
          <>
            <WorkspaceCenterInfo workspace={activeWorkspace} />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={chatSearchOpen ? "soft" : "ghost"}
                  size="icon-xs"
                  aria-label={t("topbar.searchChat")}
                  onClick={() => setChatSearchOpen(!chatSearchOpen)}
                  className={cn(
                    "ml-0.5 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]",
                    chatSearchOpen && "text-[var(--accent)]",
                  )}
                >
                  <Search className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {t("topbar.searchChat")} ({formatShortcut(["mod", "F"])})
              </TooltipContent>
            </Tooltip>
          </>
        ) : activePal ? (
          <>
            <PalDetailPopover pal={activePal} />
            {palSubtitle && (
              <span className="hidden max-w-[200px] truncate text-[12px]/[18px] text-[var(--ink-tertiary)] xl:inline">
                {palSubtitle}
              </span>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={chatSearchOpen ? "soft" : "ghost"}
                  size="icon-xs"
                  aria-label={t("topbar.searchChat")}
                  onClick={() => setChatSearchOpen(!chatSearchOpen)}
                  className={cn(
                    "ml-0.5 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]",
                    chatSearchOpen && "text-[var(--accent)]",
                  )}
                >
                  <Search className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {t("topbar.searchChat")} ({formatShortcut(["mod", "F"])})
              </TooltipContent>
            </Tooltip>
          </>
        ) : (
          <>
            <AssistantDetailPopover name={assistantName} />
            {palSubtitle && (
              <span className="hidden max-w-[200px] truncate text-[12px]/[18px] text-[var(--ink-tertiary)] xl:inline">
                {palSubtitle}
              </span>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant={chatSearchOpen ? "soft" : "ghost"}
                  size="icon-xs"
                  aria-label={t("topbar.searchChat")}
                  onClick={() => setChatSearchOpen(!chatSearchOpen)}
                  className={cn(
                    "ml-0.5 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]",
                    chatSearchOpen && "text-[var(--accent)]",
                  )}
                >
                  <Search className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {t("topbar.searchChat")} ({formatShortcut(["mod", "F"])})
              </TooltipContent>
            </Tooltip>
          </>
        )}
      </div>

      {/* Right: 4 trackless icon buttons for 等你, 成果, 待办, 文件 (+ new WebTab) */}
      <div className="flex min-w-0 items-center justify-end gap-1">
        <ToggleGroup
          type="single"
          aria-label={t("topbar.rightPanel")}
          value={pinnedToggleValue}
          onValueChange={handleInspectorChange}
          className="h-8 gap-1 bg-transparent p-0"
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <ToggleGroupItem
                  value="pending"
                  aria-label={t("topbar.tab.pending")}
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
              {openPendingCount > 0
                ? t("topbar.tab.pendingCount", { n: openPendingCount })
                : t("topbar.tab.pending")}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <ToggleGroupItem
                  value="library"
                  aria-label={t("topbar.tab.library")}
                  className="group/item relative size-7 min-w-0 p-0 text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] data-[state=on]:bg-[var(--accent)] data-[state=on]:text-[var(--ink-on-accent)] data-[state=on]:shadow-none data-[state=on]:hover:bg-[var(--accent-hover)]"
                >
                  <Layers className="size-3.5" />
                </ToggleGroupItem>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t("topbar.tab.library")}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <ToggleGroupItem
                  value="backlog"
                  aria-label={t("topbar.tab.backlog")}
                  className="group/item relative size-7 min-w-0 p-0 text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] data-[state=on]:bg-[var(--accent)] data-[state=on]:text-[var(--ink-on-accent)] data-[state=on]:shadow-none data-[state=on]:hover:bg-[var(--accent-hover)]"
                >
                  <ListTodo className="size-3.5" />
                </ToggleGroupItem>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t("topbar.tab.backlog")}</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <ToggleGroupItem
                  value="files"
                  aria-label={t("topbar.tab.files")}
                  className="group/item relative size-7 min-w-0 p-0 text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] data-[state=on]:bg-[var(--accent)] data-[state=on]:text-[var(--ink-on-accent)] data-[state=on]:shadow-none data-[state=on]:hover:bg-[var(--accent-hover)]"
                >
                  <FolderOpen className="size-3.5" />
                </ToggleGroupItem>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t("topbar.tab.files")}</TooltipContent>
          </Tooltip>
        </ToggleGroup>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("topbar.tab.web")}
              onClick={() => openWebTab()}
              className="size-7 text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
            >
              <Globe className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{t("topbar.tab.web")}</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}
