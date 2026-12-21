import { cn } from "@/lib/utils";

// Placeholder wordmark until the official logo file is supplied.
// To swap: drop the SVG in public/brand/ and render it here.
export function Logo({ className, tone = "dark" }: { className?: string; tone?: "light" | "dark" }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span
        className={cn(
          "text-[20px] font-bold leading-none tracking-tight",
          tone === "light" ? "text-white" : "text-brand-teal"
        )}
      >
        Boldly
      </span>
      <span
        className={cn(
          "rounded px-1 py-0.5 text-[10px] font-semibold leading-none",
          tone === "light" ? "bg-white/15 text-white" : "bg-brand-teal text-white"
        )}
      >
        OS
      </span>
    </span>
  );
}
