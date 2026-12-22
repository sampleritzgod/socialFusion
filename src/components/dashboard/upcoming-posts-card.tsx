import { CalendarClock, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export type UpcomingPostItem = {
  id: string;
  title: string;
  accountName: string;
  platform: string;
  connectionMode: "LIVE" | "DEMO";
  scheduledAtLabel: string;
  statusLabel: string;
  isDemoPublished?: boolean;
};

const plannedChannels = [
  "YouTube",
  "Instagram",
  "Facebook Pages",
  "LinkedIn",
  "X",
] as const;

export function UpcomingPostsCard({ items = [] }: { items?: UpcomingPostItem[] }) {
  const hasItems = items.length > 0;

  return (
    <Card className="sf-enter sf-delay-3">
      <CardHeader className="flex-row items-start justify-between gap-4 border-b border-border pb-4">
        <div className="space-y-1">
          <CardTitle className="text-[17px] tracking-[-0.015em]">Upcoming posts</CardTitle>
          <CardDescription>Scheduled content queued across your workspace channels.</CardDescription>
        </div>
        <Badge variant={hasItems ? "default" : "muted"} className="shrink-0">
          {hasItems ? `${items.length} scheduled` : "Queue planned"}
        </Badge>
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        {!hasItems ? (
          <>
            <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-secondary/45 px-6 py-9 text-center">
              {/* Decorative scheduling motif conveying queue structure without mock post rows */}
              <div className="relative mb-5 flex w-full max-w-[260px] flex-col items-center" aria-hidden>
                <div className="w-[86%] rounded-lg border border-border bg-card/75 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-border" />
                    <span className="h-2 flex-1 rounded-full bg-secondary" />
                    <span className="h-2 w-10 rounded-full bg-secondary" />
                  </div>
                </div>
                <div className="-mt-2.5 flex size-13 items-center justify-center rounded-2xl border border-primary/20 bg-card text-primary shadow-[0_8px_20px_-6px_rgba(23,77,56,0.2)] ring-4 ring-accent dark:border-[#5EBE97]/30 dark:text-[#5EBE97] dark:shadow-[0_0_24px_rgba(94,190,151,0.18)]">
                  <CalendarClock className="size-6" />
                </div>
                <div className="-mt-2.5 w-full rounded-lg border border-border bg-card px-3 py-2 shadow-[0_2px_8px_-2px_rgba(7,29,22,0.06)] dark:shadow-[0_4px_12px_-4px_rgba(0,0,0,0.45)]">
                  <div className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-primary/55 dark:bg-[#5EBE97]/70" />
                    <span className="h-2 flex-1 rounded-full bg-secondary" />
                    <span className="h-2 w-14 rounded-full bg-accent" />
                  </div>
                </div>
              </div>

              <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                No scheduled posts yet
              </h3>
              <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-muted-foreground">
                Once social accounts, post drafting, and scheduling are enabled, your upcoming queue will
                appear here with target channels, scheduled times, and approval statuses.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-secondary/25 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-foreground">Planned channels</span>
                <span className="hidden text-border sm:inline" aria-hidden>
                  |
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {plannedChannels.map((channel) => (
                    <Badge key={channel} variant="outline" className="px-2 py-0.5 text-[11px] font-normal">
                      {channel}
                    </Badge>
                  ))}
                </div>
              </div>
              <span className="text-[11px] font-medium text-muted-foreground">Not connected</span>
            </div>
          </>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <p className="truncate text-sm font-semibold text-foreground">{item.title}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground/85">{item.accountName}</span>
                    <span aria-hidden>·</span>
                    <span>{item.platform}</span>
                    {item.connectionMode === "DEMO" ? (
                      <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                        Demo
                      </Badge>
                    ) : null}
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
                    <Clock className="size-3.5" aria-hidden />
                    {item.scheduledAtLabel}
                  </span>
                  <Badge variant={item.isDemoPublished ? "warning" : "secondary"}>
                    {item.isDemoPublished ? "Demo — not published" : item.statusLabel}
                  </Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
