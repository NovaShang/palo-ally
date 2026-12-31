import * as React from "react";
import { FileCode2, Pin, Trash2 } from "lucide-react";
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
import { Card } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { Artifact } from "@/protocol/types";
import { contextKeyOf, useAppStore } from "@/store/appStore";

export function LibraryTab() {
  const activeView = useAppStore((s) => s.activeView);
  const pals = useAppStore((s) => s.pals);
  const workspaces = useAppStore((s) => s.workspaces);
  const artifacts = useAppStore((s) => s.artifacts);
  const openArtifactPreview = useAppStore((s) => s.openArtifactPreview);
  const togglePinArtifact = useAppStore((s) => s.togglePinArtifact);
  const removeArtifact = useAppStore((s) => s.removeArtifact);

  const contextKey = contextKeyOf(activeView);
  const isScopedContext =
    activeView.kind === "pal" || activeView.kind === "workspace";
  const [scopeOnly, setScopeOnly] = React.useState(isScopedContext);
  const [pendingRemove, setPendingRemove] = React.useState<Artifact | null>(null);

  React.useEffect(() => {
    setScopeOnly(activeView.kind === "pal" || activeView.kind === "workspace");
  }, [contextKey, activeView.kind]);

  const activeScopeSources = React.useMemo(() => {
    if (activeView.kind === "pal") {
      const pal = pals.find((p) => p.id === activeView.palId);
      const sources = new Set<string>([activeView.palId]);
      const folders = new Set<string>();
      if (pal) {
        folders.add(pal.name);
        const dir = pal.cwd.split("/").filter(Boolean).pop();
        if (dir) folders.add(dir);
      }
      return { sources, folders };
    }
    if (activeView.kind === "workspace") {
      const ws = workspaces.find((w) => w.id === activeView.workspaceId);
      const sources = new Set<string>(ws?.memberIds ?? []);
      const folders = new Set<string>();
      if (ws?.name) folders.add(ws.name);
      for (const id of ws?.memberIds ?? []) {
        const pal = pals.find((p) => p.id === id);
        if (pal) {
          folders.add(pal.name);
          const dir = pal.cwd.split("/").filter(Boolean).pop();
          if (dir) folders.add(dir);
        }
      }
      return { sources, folders };
    }
    return null;
  }, [activeView, pals, workspaces]);

  const filtered = React.useMemo(() => {
    if (!isScopedContext || !scopeOnly || !activeScopeSources) return artifacts;
    return artifacts.filter((art) => {
      if (art.source && activeScopeSources.sources.has(art.source)) return true;
      if (art.folder && activeScopeSources.folders.has(art.folder)) return true;
      return false;
    });
  }, [artifacts, isScopedContext, scopeOnly, activeScopeSources]);

  const { t } = useI18n();
  const grouped = React.useMemo(() => {
    const groups = new Map<string, Artifact[]>();
    for (const art of filtered) {
      const key = art.folder || t("library.ungrouped");
      const list = groups.get(key);
      if (list) list.push(art);
      else groups.set(key, [art]);
    }
    const entries = Array.from(groups.entries()).map(([folder, items]) => {
      const sorted = [...items].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
      const hasPinned = sorted.some((i) => i.pinned);
      const latest = sorted[0]?.updatedAt ?? 0;
      return { folder, items: sorted, hasPinned, latest };
    });
    entries.sort((a, b) => {
      if (a.hasPinned !== b.hasPinned) return a.hasPinned ? -1 : 1;
      return b.latest - a.latest;
    });
    return entries;
  }, [filtered, t]);

  const scopeLabel =
    activeView.kind === "workspace"
      ? t("pendingTab.scopeWorkspace")
      : t("pendingTab.scopePal");

  return (
    <div className="flex flex-col gap-3 p-3">
      {isScopedContext && (
        <ToggleGroup
          type="single"
          variant="soft"
          size="sm"
          data-slot="library-scope-toggle"
          value={scopeOnly ? "scope" : "all"}
          onValueChange={(val) => {
            if (val === "scope" || val === "all") setScopeOnly(val === "scope");
          }}
          className="w-full justify-start gap-1"
        >
          <ToggleGroupItem value="scope" className="rounded-full px-2.5 text-[12px]/[16px]">
            {scopeLabel}
          </ToggleGroupItem>
          <ToggleGroupItem value="all" className="rounded-full px-2.5 text-[12px]/[16px]">
            {t("library.all", { n: artifacts.length })}
          </ToggleGroupItem>
        </ToggleGroup>
      )}

      {grouped.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-[16px] bg-[var(--bg-subtle)]/70 p-6 text-center text-[12px]/[18px] text-[var(--ink-tertiary)]">
          <p>
            {isScopedContext && scopeOnly
              ? t("library.scopeEmpty", { scope: scopeLabel })
              : t("library.empty")}
          </p>
          {isScopedContext && scopeOnly && artifacts.length > 0 && (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              data-slot="library-view-all-btn"
              onClick={() => setScopeOnly(false)}
              className="mt-1"
            >
              {t("library.viewAll")}
            </Button>
          )}
        </div>
      ) : (
        grouped.map((group) => (
          <section key={group.folder} data-slot="library-folder-group" className="space-y-1.5">
            <p className="px-1 text-[11px]/[16px] font-semibold text-[var(--ink-tertiary)]">
              {group.folder} ({group.items.length})
            </p>
            <div className="flex flex-col gap-1.5">
              {group.items.map((art) => (
                <Card
                  key={art.id}
                  className="group flex-row items-center gap-1.5 p-2.5 transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <button
                    type="button"
                    onClick={() => void openArtifactPreview(art)}
                    className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 rounded-[8px] text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]"
                  >
                    <div className="flex w-full items-center gap-1.5">
                      <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span className="truncate text-[13px]/[20px] font-medium text-[var(--ink-primary)]">
                        {art.title}
                      </span>
                    </div>
                    <span className="pl-5 text-[11px]/[16px] text-[var(--ink-tertiary)]">
                      {art.mainFile}
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5">
                    <Button
                      variant={art.pinned ? "soft" : "ghost"}
                      size="icon-sm"
                      aria-label={art.pinned ? t("library.unpin") : t("library.pin")}
                      onClick={() => void togglePinArtifact(art.id, !art.pinned)}
                      className={cn(
                        "transition-opacity",
                        !art.pinned &&
                          "text-[var(--ink-tertiary)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                      )}
                    >
                      <Pin className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("library.remove")}
                      onClick={() => setPendingRemove(art)}
                      className="text-[var(--ink-tertiary)] opacity-0 transition-opacity hover:text-[var(--status-danger)] group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          </section>
        ))
      )}

      <AlertDialog
        open={Boolean(pendingRemove)}
        onOpenChange={(open) => {
          if (!open) setPendingRemove(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              移除成果「{pendingRemove?.title}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              这只会把条目从「成果」列表移出，不会删除磁盘上的原始文件。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pendingRemove) void removeArtifact(pendingRemove.id);
                setPendingRemove(null);
              }}
            >
              确认移除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
