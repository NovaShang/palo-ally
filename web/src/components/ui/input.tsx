import * as React from "react"
import { cn } from "cn"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-8 w-full min-w-0 rounded-full border border-[var(--ring-subtle)] bg-[var(--bg-subtle)] px-3.5 py-1 text-[13px]/[20px] text-[var(--ink-primary)] transition-[color,background-color,border-color,box-shadow] duration-150 outline-none selection:bg-[var(--accent)] selection:text-[var(--ink-on-accent)] file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-[13px]/[20px] file:font-medium file:text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] hover:border-[var(--ring-hover)] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45",
        "focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)]",
        "aria-invalid:border-[var(--status-danger)] aria-invalid:ring-[var(--status-danger-bg)]",
        className
      )}
      {...props}
    />
  )
}

export { Input }
