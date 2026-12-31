import * as React from "react";
import { ArchivedDialog } from "@/components/ArchivedDialog";
import { AuthLoginDialog } from "@/components/AuthLoginDialog";
import { CommandPalette } from "@/components/CommandPalette";
import { ConnectionBanner } from "@/components/ConnectionBanner";
import { CreateAgentDialog } from "@/components/CreateAgentDialog";
import { DevicesDialog } from "@/components/DevicesDialog";
import { MainSheet } from "@/components/MainSheet";
import { MemoryEditorDialog } from "@/components/MemoryEditorDialog";
import { PairingDialog } from "@/components/PairingDialog";
import { PaloMark } from "@/components/PaloMark";
import { RightInspector } from "@/components/RightInspector";
import { SettingsDialog } from "@/components/SettingsDialog";
import { ShortcutsDialog } from "@/components/ShortcutsDialog";
import { ShellResizeHandle } from "@/components/ShellResizeHandle";
import { Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/TopBar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { WorkspaceDragCapsule } from "@/components/WorkspaceDragCapsule";
import { WorkspaceSplitView } from "@/components/WorkspaceSplitView";
import { resolveLang, translate } from "@/i18n";
import { formatDocumentTitle } from "@/lib/notifications";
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
  const setInspectorTab = useAppStore((s) => s.setInspectorTab);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const shortcutsOpen = useAppStore((s) => s.shortcutsOpen);
  const setShortcutsOpen = useAppStore((s) => s.setShortcutsOpen);
  const openCreateDialog = useAppStore((s) => s.openCreateDialog);
  const settings = useAppStore((s) => s.settings);
  const hostName = useAppStore((s) => s.hostName);
  const pendingItems = useAppStore((s) => s.pendingItems);
  const pals = useAppStore((s) => s.pals);
  const fontScale = useAppStore((s) => s.fontScale);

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
    const lang = resolveLang(settings?.language);
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
  }, [settings?.language]);

  React.useEffect(() => {
    document.documentElement.dataset.fontScale = fontScale;
  }, [fontScale]);

  React.useEffect(() => {
    const openPending = pendingItems.filter((i) => i.status === "open").length;
    const donePals = pals.filter((p) => p.attention === "done").length;
    document.title = formatDocumentTitle({
      assistantName: settings?.assistantName || "Palo",
      hostName,
      unreadCount: openPending + donePals,
    });
  }, [hostName, pals, pendingItems, settings?.assistantName]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target != null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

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
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key === "?" && !inEditable) {
        e.preventDefault();
        setShortcutsOpen(!shortcutsOpen);
        return;
      }
      // Web-safe Alt shortcuts (avoids browser-captured Mod+1..4 / Mod+N / Mod+Shift+N)
      if (e.altKey && !e.metaKey && !e.ctrlKey) {
        if (e.code === "Digit1") {
          e.preventDefault();
          setInspectorTab("pending");
          return;
        }
        if (e.code === "Digit2") {
          e.preventDefault();
          setInspectorTab("library");
          return;
        }
        if (e.code === "Digit3") {
          e.preventDefault();
          setInspectorTab("backlog");
          return;
        }
        if (e.code === "Digit4") {
          e.preventDefault();
          setInspectorTab("files");
          return;
        }
        if (e.code === "KeyN") {
          e.preventDefault();
          openCreateDialog(e.shiftKey ? "workspace" : "pal");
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
      } else if (key === ",") {
        e.preventDefault();
        setSettingsOpen(!settingsOpen);
      } else if (key === "/") {
        e.preventDefault();
        setShortcutsOpen(!shortcutsOpen);
      } else if (key === "f") {
        e.preventDefault();
        setChatSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeView,
    chatSearchOpen,
    openCreateDialog,
    setChatSearchOpen,
    setInspectorTab,
    setSettingsOpen,
    setShortcutsOpen,
    settingsOpen,
    shortcutsOpen,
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

  const lang = resolveLang(settings?.language);

  if (!ready) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[var(--bg-chrome)]">
        <div className="flex flex-col items-center gap-3">
          <PaloMark size={40} />
          <p className="text-[13px]/[20px] text-[var(--ink-tertiary)]">
            {translate(lang, "app.connecting")}
          </p>
        </div>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex h-full w-full flex-col gap-2 overflow-hidden bg-[var(--bg-chrome)] p-[var(--shell-pad)]">
        <TopBar />
        <ConnectionBanner />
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
                label={translate(lang, "app.resizeLeft")}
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
                label={translate(lang, "app.resizeRight")}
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
      <ShortcutsDialog />
      <DevicesDialog />
      <CreateAgentDialog />
      <ArchivedDialog />
      <MemoryEditorDialog />
      <PairingDialog />
      <AuthLoginDialog />
    </TooltipProvider>
  );
}
