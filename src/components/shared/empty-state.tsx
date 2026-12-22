import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-xl border border-border bg-secondary/45 px-6 py-10 text-center",
        className,
      )}
    >
      <span className="flex size-11 items-center justify-center rounded-xl bg-accent text-primary ring-4 ring-accent/60">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="space-y-1.5">
        <h2 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{title}</h2>
        <p className="mx-auto max-w-sm text-[13px] leading-relaxed text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}
