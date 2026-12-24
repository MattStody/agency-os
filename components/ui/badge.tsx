import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-brand text-white",
        secondary: "border-transparent bg-chip text-muted-foreground",
        outline: "border-control text-ink-2",
        // Status ("Active", "Primary", "Approved").
        status: "border-transparent bg-brand-tint text-brand",
        // In progress ("Awaiting client", "Published"): outlined brand, so it reads apart from done.
        pending: "border-brand/25 bg-surface text-brand",
        // Service tags: outlined neutral. Green is for status only.
        tag: "border-control bg-transparent px-3 py-1 text-[13px] font-medium text-ink-2",
        violet: "border-transparent bg-violet-bg text-violet-ink",
        muted: "border-transparent bg-chip font-medium text-muted-foreground",
        warn: "border-transparent bg-warn-bg text-warn-ink",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
