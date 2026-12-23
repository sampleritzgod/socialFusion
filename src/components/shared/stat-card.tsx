import type { LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export type StatCardTone = "teal" | "neutral" | "success" | "warning";

const toneStyles: Record<StatCardTone, string> = {
  teal: "bg-accent text-accent-foreground ring-primary/15 dark:text-[#5EBE97] dark:ring-[#5EBE97]/25",
  neutral: "bg-secondary text-foreground/80 ring-border",
  success: "bg-success/10 text-success ring-success/25",
  warning: "bg-warning/10 text-warning ring-warning/25",
};

/** Value is `null` when no data source is connected yet; shows an em dash, never a fake number. */
export function StatCard({
  title,
  value,
  hint,
  icon: Icon,
  tone = "neutral",
  statusLabel,
  className,
}: {
  title: string;
  value: string | number | null;
  hint?: string;
  icon: LucideIcon;
  tone?: StatCardTone;
  statusLabel?: string;
  className?: string;
}) {
  return (
    <Card
      className={cn(
        "group h-full gap-4 p-5 hover:-translate-y-0.5 hover:border-primary/30 dark:hover:border-[#5EBE97]/30",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="pt-0.5 text-[13px] font-medium text-muted-foreground">{title}</span>
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-[10px] ring-1 ring-inset transition-transform duration-200 group-hover:scale-105",
            toneStyles[tone],
          )}
        >
          <Icon className="size-[18px]" aria-hidden />
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-2.5">
        <div className="flex items-center gap-2.5">
          <p className="text-[28px] leading-none font-semibold tracking-[-0.025em] text-foreground tabular-nums sm:text-[30px]">
            {value ?? "—"}
          </p>
          {statusLabel ? (
            <Badge variant="muted" className="px-2 py-0.5 text-[10px] font-medium">
              {statusLabel}
            </Badge>
          ) : null}
        </div>
        {hint ? (
          <p className="mt-auto border-t border-border pt-2.5 text-xs leading-relaxed text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
