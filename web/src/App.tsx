import * as React from "react";
import { ArchivedDialog } from "@/components/ArchivedDialog";
import { CommandPalette } from "@/components/CommandPalette";
import { CreateAgentDialog } from "@/components/CreateAgentDialog";
import { DevicesDialog } from "@/components/DevicesDialog";
import { MainSheet } from "@/components/MainSheet";
import { MemoryEditorDialog } from "@/components/MemoryEditorDialog";
import { PaloMark } from "@/components/PaloMark";
import { RightInspector } from "@/components/RightInspector";
import { SettingsDialog } from "@/components/SettingsDialog";
import { ShellResizeHandle } from "@/components/ShellResizeHandle";
import { Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/TopBar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkspaceDragCapsule } from "@/components/WorkspaceDragCapsule";
import { WorkspaceSplitView } from "@/components/WorkspaceSplitView";
import {
  DEFAULT_INSPECTOR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_INSPECTOR_WIDTH,
  MIN_MAIN_WIDTH,
  MIN_SIDEBAR_WIDTH,
  useAppStore,
} from "@/store/appStore";

const SHELL_PAD_TOTAL = 20;
const SHELL_GAP = 10;

export function App() {
  const ready = useAppStore((s) => s.ready);
  const initialize = useAppStore((s) => s.initialize);
  const activeView = useAppStore((s) => s.activeView);
  const workspaces = useAppStore((s) => s.workspaces);
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);
  const sidebarWidth = useAppStore((s) => s.sidebarWidth);
  const inspectorOpen = useAppStore((s) => s.inspectorOpen);
  const inspectorWidth = useAppStore((s) => s.inspectorWidth);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const toggleInspector = useAppStore((s) => s.toggleInspector);
  const setSidebarWidth = useAppStore((s) => s.setSidebarWidth);
  const resetSidebarWidth = useAppStore((s) => s.resetSidebarWidth);
  const setInspectorWidth = useAppStore((s) => s.setInspectorWidth);
  const resetInspectorWidth = useAppStore((s) => s.resetInspectorWidth);
  const chatSearchOpen = useAppStore((s) => s.chatSearchOpen);
  const setChatSearchOpen = useAppStore((s) => s.setChatSearchOpen);
  const openCreateDialog = useAppStore((s) => s.openCreateDialog);

  const [windowWidth, setWindowWidth] = React.useState(() =>
    typeof window !== "undefined" ? window.innerWidth : 1440,
  );
  const [sidebarHoverOpen, setSidebarHoverOpen] = React.useState(false);
  const hoverCloseTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelHoverClose = React.useCallback(() => {
    if (hoverCloseTimer.current) {
      clearTimeout(hoverCloseTimer.current);
      hoverCloseTimer.current = null;
    }
  }, []);

  const scheduleHoverClose = React.useCallback(() => {
    cancelHoverClose();
    hoverCloseTimer.current = setTimeout(() => {
      setSidebarHoverOpen(false);
    }, 160);
  }, [cancelHoverClose]);

  React.useEffect(() => {
    if (!sidebarCollapsed) {
      cancelHoverClose();
      setSidebarHoverOpen(false);
    }
  }, [cancelHoverClose, sidebarCollapsed]);

  React.useEffect(() => {
    return () => cancelHoverClose();
  }, [cancelHoverClose]);

  React.useEffect(() => {
    void initialize();
  }, [initialize]);

  React.useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (chatSearchOpen) {
          setChatSearchOpen(false);
          return;
        }
        if (sidebarHoverOpen) {
          setSidebarHoverOpen(false);
          return;
        }
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "b") {
        e.preventDefault();
        toggleSidebar();
      } else if (key === "i") {
        e.preventDefault();
        toggleInspector();
      } else if (key === "f" && activeView.kind !== "workspace") {
        e.preventDefault();
        setChatSearchOpen(true);
      } else if (key === "n" && !e.shiftKey) {
        e.preventDefault();
        openCreateDialog(
          "pal",
          activeView.kind === "workspace" ? activeView.workspaceId : undefined,
        );
      } else if (
        e.key === "Enter" &&
        activeView.kind === "workspace" &&
        !(
          e.target instanceof HTMLElement &&
          (e.target.tagName === "TEXTAREA" ||
            e.target.tagName === "INPUT" ||
            e.target.isContentEditable)
        )
      ) {
        e.preventDefault();
        openCreateDialog("pal", activeView.workspaceId);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeView,
    chatSearchOpen,
    openCreateDialog,
    setChatSearchOpen,
    sidebarHoverOpen,
    toggleInspector,
    toggleSidebar,
  ]);

  const gapCount = (sidebarCollapsed ? 0 : 1) + (inspectorOpen ? 1 : 0);
  const availableWidth = Math.max(
    MIN_MAIN_WIDTH,
    windowWidth - SHELL_PAD_TOTAL - gapCount * SHELL_GAP,
  );
  const maxInspector = Math.max(
    MIN_INSPECTOR_WIDTH,
    availableWidth - (sidebarCollapsed ? 0 : sidebarWidth) - MIN_MAIN_WIDTH,
  );
  const effectiveInspectorWidth = Math.min(inspectorWidth, maxInspector);
  const maxSidebar = Math.min(
    MAX_SIDEBAR_WIDTH,
    Math.max(
      MIN_SIDEBAR_WIDTH,
      availableWidth - (inspectorOpen ? effectiveInspectorWidth : 0) - MIN_MAIN_WIDTH,
    ),
  );
  const effectiveSidebarWidth = Math.min(sidebarWidth, maxSidebar);

  const activeWorkspace =
    activeView.kind === "workspace"
      ? workspaces.find((w) => w.id === activeView.workspaceId)
      : undefined;

  if (!ready) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[var(--bg-chrome)]">
        <div className="flex flex-col items-center gap-3">
          <PaloMark size={40} />
          <p className="text-[13px] text-[var(--ink-tertiary)]">正在连接 Palo 工作台…</p>
        </div>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex h-full w-full flex-col gap-2 overflow-hidden bg-[var(--bg-chrome)] p-[var(--shell-pad)]">
        <TopBar />
        <div className="relative flex min-h-0 flex-1">
          {!sidebarCollapsed && (
            <>
              <Sidebar width={effectiveSidebarWidth} />
              <ShellResizeHandle
                side="left"
                value={effectiveSidebarWidth}
                min={MIN_SIDEBAR_WIDTH}
                max={maxSidebar}
                defaultValue={DEFAULT_SIDEBAR_WIDTH}
                label="调整左侧边栏宽度"
                onChange={setSidebarWidth}
                onReset={resetSidebarWidth}
              />
            </>
          )}

          {sidebarCollapsed && (
            <>
              <div
                data-slot="sidebar-hover-edge"
                aria-hidden="true"
                onMouseEnter={() => {
                  cancelHoverClose();
                  setSidebarHoverOpen(true);
                }}
                onMouseLeave={scheduleHoverClose}
                className="fixed top-[48px] bottom-0 left-0 z-40 w-2.5"
              />
              {sidebarHoverOpen && (
                <div
                  data-slot="sidebar-hover-overlay"
                  onMouseEnter={cancelHoverClose}
                  onMouseLeave={scheduleHoverClose}
                  className="fixed top-[50px] bottom-[10px] left-[10px] z-50 animate-in fade-in-0 slide-in-from-left-2 duration-150"
                >
                  <Sidebar
                    width={effectiveSidebarWidth}
                    floating
                    onNavigate={() => setSidebarHoverOpen(false)}
                  />
                </div>
              )}
            </>
          )}

          {activeWorkspace ? (
            <WorkspaceSplitView workspace={activeWorkspace} />
          ) : (
            <MainSheet />
          )}

          {inspectorOpen && (
            <>
              <ShellResizeHandle
                side="right"
                value={effectiveInspectorWidth}
                min={MIN_INSPECTOR_WIDTH}
                max={maxInspector}
                defaultValue={DEFAULT_INSPECTOR_WIDTH}
                label="调整右侧边栏宽度"
                onChange={setInspectorWidth}
                onReset={resetInspectorWidth}
              />
              <RightInspector width={effectiveInspectorWidth} />
            </>
          )}
        </div>
      </div>

      <WorkspaceDragCapsule />
      <CommandPalette />
      <SettingsDialog />
      <DevicesDialog />
      <CreateAgentDialog />
      <ArchivedDialog />
      <MemoryEditorDialog />
    </TooltipProvider>
  );
}
