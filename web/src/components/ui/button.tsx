import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full text-[13px]/[20px] font-medium whitespace-nowrap transition-[color,background-color,box-shadow,transform,opacity] duration-150 ease-[var(--ease-soft)] outline-none select-none active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-[var(--ring-focus)] disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-destructive aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--accent)] text-[var(--ink-on-accent)] hover:bg-[var(--accent-hover)]",
        soft:
          "bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent-soft-strong)]",
        destructive:
          "bg-[var(--status-danger-bg)] text-[var(--status-danger)] hover:opacity-90 focus-visible:ring-destructive/25",
        outline:
          "bg-transparent border border-[var(--ring-subtle)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]",
        secondary:
          "bg-[var(--bg-subtle)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]",
        ghost:
          "bg-transparent text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]",
        link: "text-[var(--accent)] underline-offset-4 hover:underline active:scale-100",
      },
      size: {
        default: "h-8 px-3.5 rounded-full",
        xs: "h-6 gap-1 rounded-full px-2.5 text-[11px]/[16px] [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1.5 rounded-full px-3 text-[12px]/[16px]",
        lg: "h-9 rounded-full px-4",
        icon: "size-8 rounded-full",
        "icon-xs": "size-6 rounded-full [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-7 rounded-full [&_svg:not([class*='size-'])]:size-3.5",
        "icon-lg": "size-9 rounded-full",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
