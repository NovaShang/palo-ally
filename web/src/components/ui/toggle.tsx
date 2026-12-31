"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Toggle as TogglePrimitive } from "radix-ui"

const toggleVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full text-[12px]/[16px] font-medium whitespace-nowrap text-[var(--ink-secondary)] transition-[color,background-color,box-shadow,transform] duration-150 ease-[var(--ease-soft)] outline-none select-none hover:text-[var(--ink-primary)] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
  {
    variants: {
      variant: {
        default:
          "bg-transparent hover:bg-[var(--bg-hover)] data-[state=on]:bg-[var(--bg-sheet)] data-[state=on]:text-[var(--ink-primary)] data-[state=on]:shadow-[var(--shadow-tab)]",
        soft:
          "bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] data-[state=on]:bg-[var(--accent-soft)] data-[state=on]:text-[var(--accent)]",
        outline:
          "border border-[var(--ring-subtle)] bg-transparent hover:bg-[var(--bg-hover)] data-[state=on]:border-[var(--accent)] data-[state=on]:bg-[var(--accent-soft)] data-[state=on]:text-[var(--accent)]",
      },
      size: {
        default: "h-7 min-w-7 px-3",
        sm: "h-6 min-w-6 px-2.5 text-[11px]/[16px]",
        lg: "h-8 min-w-8 px-3.5 text-[13px]/[20px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Toggle({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<typeof TogglePrimitive.Root> &
  VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive.Root
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Toggle, toggleVariants }
