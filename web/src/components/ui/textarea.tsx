import * as React from "react"
import { cn } from "cn"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-[16px] border border-[var(--ring-subtle)] bg-[var(--bg-subtle)] px-3 py-2 text-[13px]/[20px] text-[var(--ink-primary)] transition-[color,background-color,border-color,box-shadow] duration-150 outline-none placeholder:text-[var(--ink-tertiary)] hover:border-[var(--ring-hover)] focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] disabled:cursor-not-allowed disabled:opacity-45 aria-invalid:border-[var(--status-danger)] aria-invalid:ring-[var(--status-danger-bg)]",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
