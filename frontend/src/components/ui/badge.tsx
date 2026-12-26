import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-[5px] px-1.5 py-0.5 text-xs font-medium tracking-wide whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "bg-accent-soft text-accent-fg",
        outline: "border border-ink-800 bg-ink-900 text-ink-300",
        primary: "bg-signal-500/12 text-signal-300",
        high: "bg-alert-soft text-alert-400",
        normal: "bg-warn-soft text-warn-fg",
        low: "bg-done-soft text-done-400",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}
