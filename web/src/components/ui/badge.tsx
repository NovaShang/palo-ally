import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slot } from "radix-ui"

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border border-transparent px-2 py-0.5 text-[11px]/[16px] font-medium whitespace-nowrap transition-[color,background-color,box-shadow] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "bg-[var(--accent-soft)] text-[var(--accent)]",
        solid: "bg-[var(--accent)] text-[var(--ink-on-accent)]",
        secondary:
          "bg-[var(--bg-subtle)] text-[var(--ink-secondary)]",
        warning:
          "bg-[var(--status-warning-bg)] text-[var(--status-waiting)]",
        success:
          "bg-[var(--status-done-bg)] text-[var(--status-done)]",
        destructive:
          "bg-[var(--status-danger-bg)] text-[var(--status-danger)]",
        outline:
          "border-[var(--ring-subtle)] text-[var(--ink-secondary)]",
        ghost: "text-[var(--ink-secondary)]",
        link: "text-[var(--accent)] underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
