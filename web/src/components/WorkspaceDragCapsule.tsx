import { FileCode2 } from "lucide-react";
import { PaloMark } from "@/components/PaloMark";
import { useAppStore } from "@/store/appStore";

export const WORKSPACE_DROP_EVENT = "palo:workspace-drop";

/**
 * Floating drag capsule mirroring macOS PaneCanvasController.makeCapsule.
 * Zero backdrop-filter / Liquid Glass — solid Soft Minimal surface with popover shadow.
 */
export function WorkspaceDragCapsule() {
  const drag = useAppStore((s) => s.workspaceDrag);
  if (!drag) return null;

  return (
    <div
      data-slot="workspace-drag-capsule"
      aria-hidden="true"
      className="pointer-events-none fixed top-0 left-0 z-[100] inline-flex h-[30px] max-w-[240px] items-center gap-2 rounded-full border border-[var(--ring-subtle)] bg-[var(--bg-sheet)] px-2.5 pr-3.5 text-[var(--ink-primary)] shadow-[var(--shadow-popover)] animate-in fade-in-0 zoom-in-95 duration-120"
      style={{
        transform: `translate3d(${Math.round(drag.clientX - 24)}px, ${Math.round(drag.clientY - 15)}px, 0)`,
      }}
    >
      {drag.isPalo ? (
        <PaloMark size={16} />
      ) : drag.isDoc ? (
        <FileCode2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
      ) : (
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: drag.dotColor || "var(--status-idle)" }}
        />
      )}
      <span className="truncate text-[12px]/[18px] font-semibold">{drag.label}</span>
    </div>
  );
}
