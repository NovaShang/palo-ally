import * as React from "react";
import { cn } from "@/lib/utils";

export interface ShellResizeHandleProps {
  side: "left" | "right";
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  label: string;
  onChange: (next: number, persist: boolean) => void;
  onReset: () => void;
  className?: string;
}

/**
 * Resizable gutter handle between shell columns (Sidebar | Main | RightInspector).
 * Occupies the exact `--shell-gap` gutter with zero visual border at rest;
 * reveals a soft pill grip on hover and tints with `--accent` while dragging.
 */
export function ShellResizeHandle({
  side,
  value,
  min,
  max,
  defaultValue,
  label,
  onChange,
  onReset,
  className,
}: ShellResizeHandleProps) {
  const [dragging, setDragging] = React.useState(false);
  const rafRef = React.useRef<number | null>(null);
  const latestRef = React.useRef(value);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  latestRef.current = value;

  const clamp = React.useCallback(
    (raw: number) => Math.round(Math.min(max, Math.max(min, raw))),
    [max, min],
  );

  React.useEffect(() => {
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture?.(e.pointerId);

    const startX = e.clientX;
    const startVal = latestRef.current;
    let pendingVal = startVal;
    let moved = false;

    setDragging(true);
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const flush = () => {
      rafRef.current = null;
      onChangeRef.current(pendingVal, false);
    };

    const onMove = (ev: PointerEvent) => {
      const delta = side === "left" ? ev.clientX - startX : startX - ev.clientX;
      pendingVal = clamp(startVal + delta);
      moved = true;
      if (rafRef.current == null) {
        rafRef.current = requestAnimationFrame(flush);
      }
    };

    const finish = (commit: boolean) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      setDragging(false);
      if (commit && moved) {
        onChangeRef.current(pendingVal, true);
      }
    };

    const onUp = () => finish(true);
    const onCancel = () => finish(false);

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const step = e.shiftKey ? 32 : 16;
      const dir = e.key === "ArrowRight" ? 1 : -1;
      const signed = side === "left" ? dir * step : -dir * step;
      onChange(clamp(value + signed), true);
    } else if (e.key === "Home" || e.key === "Enter") {
      e.preventDefault();
      onReset();
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      aria-valuetext={`${Math.round(value)}px（默认 ${defaultValue}px）`}
      data-slot="shell-resize-handle"
      data-side={side}
      data-dragging={dragging ? "true" : undefined}
      tabIndex={0}
      title={`${label}（双击恢复默认宽度）`}
      onPointerDown={handlePointerDown}
      onDoubleClick={(e) => {
        e.preventDefault();
        onReset();
      }}
      onKeyDown={handleKeyDown}
      className={cn(
        "group relative flex w-[var(--shell-gap)] shrink-0 cursor-col-resize items-center justify-center touch-none select-none outline-none focus-visible:ring-0",
        className,
      )}
    >
      <span
        className={cn(
          "h-11 w-[4px] rounded-full transition-[background-color,height,opacity] duration-150 ease-[var(--ease-soft)]",
          dragging
            ? "h-16 bg-[var(--accent)]"
            : "bg-transparent group-hover:bg-[var(--ink-tertiary)]/45 group-focus-visible:bg-[var(--accent)]/70",
        )}
      />
    </div>
  );
}
