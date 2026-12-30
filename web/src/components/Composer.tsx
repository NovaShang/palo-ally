import * as React from "react";
import { ArrowUp, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ComposerProps {
  placeholder?: string;
  variant?: "main" | "pane";
  disabled?: boolean;
  onSend: (text: string) => void | Promise<void>;
  className?: string;
}

/**
 * Editable concentric composer:
 * - main: R23 outer = R17 inner button + 6px padding; single-line height 46px, auto-grows multiline.
 * - pane: R16 outer = R12 inner button + 4px padding; compact split-pane composer.
 */
export function Composer({
  placeholder = "说点什么…",
  variant = "main",
  disabled = false,
  onSend,
  className,
}: ComposerProps) {
  const [value, setValue] = React.useState("");
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const isMain = variant === "main";

  const syncHeight = React.useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const maxH = isMain ? 168 : 112;
    const minH = isMain ? 30 : 28;
    el.style.height = `${Math.max(minH, Math.min(el.scrollHeight, maxH))}px`;
  }, [isMain]);

  React.useEffect(() => {
    syncHeight();
  }, [value, syncHeight]);

  const submit = React.useCallback(async () => {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    setValue("");
    await onSend(trimmed);
  }, [disabled, onSend, value]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };

  const canSend = value.trim().length > 0 && !disabled;

  return (
    <div
      className={cn(
        "flex items-end bg-[var(--bg-composer)] shadow-[var(--shadow-composer)] ring-1 ring-[var(--ring-subtle)] transition-[box-shadow,ring-color] duration-150 focus-within:ring-[var(--ring-focus)]",
        isMain
          ? "min-h-[var(--composer-single-h)] gap-1.5 rounded-[var(--r-composer)] p-[var(--composer-pad)]"
          : "min-h-[36px] gap-1 rounded-[var(--r-pane-comp)] p-[var(--pane-composer-pad)]",
        className,
      )}
    >
      {isMain && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          title="附件（Phase 2 接入）"
          aria-label="添加附件"
          disabled={disabled}
          className="h-[30px] w-[30px] shrink-0 rounded-[var(--r-composer-btn)] text-[var(--ink-tertiary)] hover:text-[var(--ink-secondary)]"
        >
          <Paperclip className="size-4" />
        </Button>
      )}

      <textarea
        ref={textareaRef}
        rows={1}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        className={cn(
          "soft-scroll flex-1 resize-none border-0 bg-transparent text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] outline-none",
          isMain
            ? "min-h-[30px] py-[4px] pl-1 text-[14px] leading-[22px]"
            : "min-h-[28px] py-[5px] pl-2.5 text-[13px] leading-[18px]",
        )}
      />

      <Button
        type="button"
        variant={canSend ? "default" : "secondary"}
        size="icon"
        aria-label="发送"
        disabled={!canSend}
        onClick={() => void submit()}
        className={cn(
          "shrink-0 transition-[color,background-color,transform,opacity] duration-150 ease-[var(--ease-soft)] disabled:opacity-100",
          isMain
            ? "h-[30px] w-[30px] rounded-[var(--r-composer-btn)]"
            : "h-[28px] w-[28px] rounded-[var(--r-pane-btn)]",
          !canSend && "bg-[var(--bg-hover)] text-[var(--ink-tertiary)]",
        )}
      >
        <ArrowUp className={isMain ? "size-4 stroke-[2.2]" : "size-3.5 stroke-[2.2]"} />
      </Button>
    </div>
  );
}
