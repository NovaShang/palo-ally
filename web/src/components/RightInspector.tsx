import * as React from "react";
import { FileCode2, FileText, Globe, Plus, X } from "lucide-react";
import { BacklogTab } from "@/components/inspector/BacklogTab";
import { FilePreviewPane } from "@/components/inspector/FilePreviewPane";
import { FilesTab } from "@/components/inspector/FilesTab";
import { LibraryTab } from "@/components/inspector/LibraryTab";
import { PendingTab } from "@/components/inspector/PendingTab";
import { WebTabPane } from "@/components/inspector/WebTabPane";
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
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { FileScope, PaneTab } from "@/protocol/types";
import {
  contextKeyOf,
  makeDefaultTabsState,
  PINNED_TAB_COUNT,
  previewKeyOf,
  useAppStore,
} from "@/store/appStore";

function dynamicTabLabel(
  tab: PaneTab,
  newWebLabel: string,
  previewLabel: string,
): string {
  if (tab.kind === "web" || tab.kind === "preview" || tab.kind === "artifact") {
    if (typeof tab.title === "string" && tab.title.trim()) return tab.title.trim();
  }
  if (tab.kind === "web") {
    const url = typeof tab.url === "string" ? tab.url.trim() : "";
    if (!url) return newWebLabel;
    try {
      return new URL(url).hostname || url;
    } catch {
      return url;
    }
  }
  if ((tab.kind === "preview" || tab.kind === "artifact") && typeof tab.path === "string" && tab.path) {
    return tab.path.split("/").pop() || tab.path;
  }
  return previewLabel;
}

function dynamicTabIcon(kind: PaneTab["kind"]) {
  if (kind === "web") return Globe;
  if (kind === "artifact") return FileText;
  return FileCode2;
}

/**
 * Right Inspector panel controlled by the 4 pinned icon switches in TopBar.
 * Renders a compact dynamic capsule tab strip ONLY when preview/artifact/web
 * tabs are open, and keeps all WebTab iframes mounted so switching never reloads.
 */
export function RightInspector({ width }: { width?: number }) {
  const activeView = useAppStore((s) => s.activeView);
  const workbenchTabs = useAppStore((s) => s.workbenchTabs);
  const dirtyFiles = useAppStore((s) => s.dirtyFiles);
  const previewCache = useAppStore((s) => s.previewCache);
  const activateContextTab = useAppStore((s) => s.activateContextTab);
  const closeContextTab = useAppStore((s) => s.closeContextTab);
  const openWebTab = useAppStore((s) => s.openWebTab);
  const updateWebTab = useAppStore((s) => s.updateWebTab);
  const saveFileDraft = useAppStore((s) => s.saveFileDraft);
  const { t } = useI18n();

  const contextKey = contextKeyOf(activeView);
  const tabsState = workbenchTabs[contextKey] ?? makeDefaultTabsState();
  const { tabs, active } = tabsState;
  const activeTab = tabs[active] ?? tabs[0];
  const dynamicTabs = tabs.slice(PINNED_TAB_COUNT);

  const [dirtyCloseTarget, setDirtyCloseTarget] = React.useState<{
    index: number;
    tab: PaneTab;
    cacheKey: string;
  } | null>(null);
  const [savingClose, setSavingClose] = React.useState(false);

  const getTabDirtyKey = (tab: PaneTab): string | null => {
    if (tab.kind !== "preview" || typeof tab.path !== "string") return null;
    const key = previewKeyOf("file", tab.path, tab.scope as FileScope | undefined);
    return dirtyFiles[key] ? key : null;
  };

  const requestCloseTab = (e: React.MouseEvent, index: number, tab: PaneTab) => {
    e.stopPropagation();
    const dirtyKey = getTabDirtyKey(tab);
    if (dirtyKey) {
      setDirtyCloseTarget({ index, tab, cacheKey: dirtyKey });
      return;
    }
    closeContextTab(index);
  };

  const handleSaveAndClose = async () => {
    if (!dirtyCloseTarget || savingClose) return;
    const { index, tab, cacheKey } = dirtyCloseTarget;
    const draft = dirtyFiles[cacheKey];
    const cached = previewCache[cacheKey];
    if (!draft || tab.kind !== "preview" || typeof tab.path !== "string") {
      setDirtyCloseTarget(null);
      closeContextTab(index);
      return;
    }
    setSavingClose(true);
    try {
      const scope = (tab.scope as FileScope | undefined) ?? { kind: "palo" };
      await saveFileDraft(
        scope,
        tab.path,
        draft.content,
        draft.baseVersion ?? cached?.version,
      );
      setDirtyCloseTarget(null);
      closeContextTab(index);
    } catch {
      // Keep dialog open so the user can choose discard or cancel
      setDirtyCloseTarget(null);
      activateContextTab(index);
    } finally {
      setSavingClose(false);
    }
  };

  const webEntries = React.useMemo(
    () =>
      tabs
        .map((tab, index) => ({ tab, index }))
        .filter((entry) => entry.tab.kind === "web"),
    [tabs],
  );

  const isWebActive = activeTab?.kind === "web";

  return (
    <aside
      data-slot="right-inspector"
      style={width != null ? { width } : undefined}
      className={cn(
        "flex h-full shrink-0 flex-col overflow-hidden rounded-[var(--r-sheet)] bg-[var(--bg-sheet)] shadow-[var(--shadow-sheet)]",
        width == null && "w-[var(--inspector-width)]",
      )}
    >
      {/* Dynamic tab strip (hidden when no preview/artifact/web tabs are open) */}
      {dynamicTabs.length > 0 && (
        <div
          data-slot="inspector-dynamic-tabs"
          className="flex shrink-0 items-center gap-1 px-2.5 pt-2.5 pb-1"
        >
          <div className="soft-scroll flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {dynamicTabs.map((tab, offset) => {
              const index = PINNED_TAB_COUNT + offset;
              const isSelected = active === index;
              const Icon = dynamicTabIcon(tab.kind);
              const isDirty = Boolean(getTabDirtyKey(tab));
              const tabKey =
                tab.kind === "web"
                  ? String(tab.id || `web-${index}`)
                  : tab.kind === "preview" || tab.kind === "artifact"
                    ? `${tab.kind}-${String(tab.path)}-${index}`
                    : `${tab.kind}-${index}`;
              return (
                <div
                  key={tabKey}
                  role="tab"
                  aria-selected={isSelected}
                  data-slot="inspector-dynamic-tab"
                  onClick={() => activateContextTab(index)}
                  className={cn(
                    "group/dtab inline-flex h-7 max-w-[152px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full pr-1 pl-2.5 text-[12px]/[16px] font-medium transition-colors select-none",
                    isSelected
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "bg-[var(--bg-subtle)]/80 text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]",
                  )}
                >
                  <Icon className="size-3 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">
                    {dynamicTabLabel(tab, t("inspector.newWeb"), t("inspector.preview"))}
                  </span>
                  {isDirty && (
                    <span
                      data-slot="inspector-tab-dirty-dot"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
                    />
                  )}
                  <button
                    type="button"
                    aria-label={`关闭 ${dynamicTabLabel(tab, t("inspector.newWeb"), t("inspector.preview"))}`}
                    onClick={(e) => requestCloseTab(e, index, tab)}
                    className={cn(
                      "flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-[var(--ink-primary)]/10",
                      isSelected
                        ? "text-[var(--accent)]"
                        : "text-[var(--ink-tertiary)] group-hover/dtab:text-[var(--ink-primary)]",
                    )}
                  >
                    <X className="size-2.5" />
                  </button>
                </div>
              );
            })}
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="新网页标签"
                onClick={() => openWebTab()}
                className="shrink-0 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]"
              >
                <Plus className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">新网页标签</TooltipContent>
          </Tooltip>
        </div>
      )}

      {/* Body */}
      <div className="relative min-h-0 flex-1">
        {/* Keep all WebTab iframes mounted so switching tabs never reloads them */}
        {webEntries.map(({ tab, index }) => {
          const isShown = active === index;
          const webId = tab.kind === "web" ? String(tab.id || `web-${index}`) : `web-${index}`;
          const webUrl = tab.kind === "web" && typeof tab.url === "string" ? tab.url : "";
          return (
            <div
              key={`${contextKey}:${webId}`}
              className={cn("h-full min-h-0", !isShown && "hidden")}
            >
              <WebTabPane
                url={webUrl}
                tabIndex={index}
                onNavigate={updateWebTab}
              />
            </div>
          );
        })}

        {/* Non-web active tab */}
        {!isWebActive && activeTab && (
          <div
            key={`${contextKey}:${activeTab.kind}:${active}`}
            className="h-full min-h-0 animate-in fade-in-0 duration-150"
          >
            {activeTab.kind === "pending" && (
              <div className="soft-scroll h-full overflow-y-auto pt-1">
                <PendingTab />
              </div>
            )}
            {activeTab.kind === "library" && (
              <div className="soft-scroll h-full overflow-y-auto pt-1">
                <LibraryTab />
              </div>
            )}
            {activeTab.kind === "backlog" && <BacklogTab />}
            {activeTab.kind === "files" && (
              <div className="soft-scroll h-full overflow-y-auto pt-1">
                <FilesTab />
              </div>
            )}
            {(activeTab.kind === "preview" || activeTab.kind === "artifact") && (
              <FilePreviewPane tab={activeTab} />
            )}
          </div>
        )}
      </div>

      <AlertDialog
        open={Boolean(dirtyCloseTarget)}
        onOpenChange={(open) => {
          if (!open) setDirtyCloseTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>有未保存修改</AlertDialogTitle>
            <AlertDialogDescription>
              「{dirtyCloseTarget ? dynamicTabLabel(dirtyCloseTarget.tab, t("inspector.newWeb"), t("inspector.preview")) : ""}」还有尚未保存的改动，关闭前要保存吗？
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (dirtyCloseTarget) closeContextTab(dirtyCloseTarget.index);
                setDirtyCloseTarget(null);
              }}
            >
              不保存
            </Button>
            <AlertDialogAction
              disabled={savingClose}
              onClick={(e) => {
                e.preventDefault();
                void handleSaveAndClose();
              }}
            >
              保存并关闭
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
  );
}
