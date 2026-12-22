"use client";

import { useState } from "react";
import { CalendarClock, Check, FileText, Info, Send, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const workflowStages = [
  {
    id: "planning",
    step: "01",
    label: "Planning",
    title: "Content Planning",
    description: "Draft base posts with per-channel overrides and validated media references before review.",
    icon: FileText,
    status: "Planned" as const,
    capabilities: [
      "Target one or more workspace social accounts per post",
      "Per-platform text overrides and character-limit validation",
      "Organization-scoped media library references",
    ],
  },
  {
    id: "approval",
    step: "02",
    label: "Approval",
    title: "Review & Approval",
    description: "Submit drafts for Owner or Admin review with auditable approval decisions and comments.",
    icon: ShieldCheck,
    status: "Planned" as const,
    capabilities: [
      "Server-enforced post:approve permission for Owner and Admin",
      "Rejection requires an actionable reviewer comment",
      "Material edits after approval automatically reset status",
    ],
  },
  {
    id: "scheduling",
    step: "03",
    label: "Scheduling",
    title: "Timezone Scheduling",
    description: "Schedule approved posts as unambiguous UTC instants while preserving local IANA timezones.",
    icon: CalendarClock,
    status: "Planned" as const,
    capabilities: [
      "Calendar and list views with account and status filters",
      "Reschedule and cancel controls aligned with queue state",
      "Daylight-saving safe UTC conversion and display",
    ],
  },
  {
    id: "publishing",
    step: "04",
    label: "Publishing",
    title: "Safe Publishing",
    description: "Execute targets independently through DemoAdapter first before wiring official live APIs.",
    icon: Send,
    status: "Demo first" as const,
    capabilities: [
      "Per-target status tracking with bounded transient retries",
      "Simulated runs persist as DEMO_PUBLISHED — never PUBLISHED",
      "No fake external post IDs, URLs, or silent live fallback",
    ],
  },
] as const;

export function WorkflowStageExplorer() {
  const [activeIndex, setActiveIndex] = useState(0);
  const active = workflowStages[activeIndex];
  const ActiveIcon = active.icon;

  return (
    <div className="flex flex-col gap-4">
      {/* Segmented interactive 4-stage bar (Transitions.dev / Bencho inspired) */}
      <div
        role="tablist"
        aria-label="Content workflow stages"
        className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-secondary/60 p-1.5 sm:grid-cols-4"
      >
        {workflowStages.map((stage, index) => {
          const Icon = stage.icon;
          const isSelected = index === activeIndex;

          return (
            <button
              key={stage.id}
              id={`workflow-tab-${stage.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`workflow-panel-${stage.id}`}
              onClick={() => setActiveIndex(index)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  setActiveIndex((index + 1) % workflowStages.length);
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  setActiveIndex((index - 1 + workflowStages.length) % workflowStages.length);
                }
              }}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-[10px] px-3 py-2 text-left transition-[background-color,color,box-shadow,border-color] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                isSelected
                  ? "border border-border bg-card text-foreground shadow-[0_1px_3px_rgba(7,29,22,0.08)] dark:border-[#5EBE97]/25 dark:bg-[#103227] dark:shadow-[0_0_16px_rgba(94,190,151,0.14)]"
                  : "border border-transparent text-muted-foreground hover:bg-card/50 hover:text-foreground dark:hover:bg-card/40",
              )}
            >
              <span
                className={cn(
                  "inline-flex size-6 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold tabular-nums transition-colors duration-200",
                  isSelected
                    ? "bg-primary text-primary-foreground dark:bg-[#5EBE97] dark:text-[#071D16]"
                    : "bg-secondary text-muted-foreground",
                )}
              >
                {stage.step}
              </span>
              <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{stage.label}</span>
              <Icon
                className={cn(
                  "hidden size-3.5 shrink-0 xl:block",
                  isSelected ? "text-primary dark:text-[#5EBE97]" : "text-muted-foreground/70",
                )}
                aria-hidden
              />
            </button>
          );
        })}
      </div>

      {/* Animated stage detail panel */}
      <div
        key={active.id}
        id={`workflow-panel-${active.id}`}
        role="tabpanel"
        aria-labelledby={`workflow-tab-${active.id}`}
        className="sf-stage-in rounded-xl border border-border bg-secondary/35 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground ring-1 ring-inset ring-primary/15 dark:text-[#5EBE97] dark:ring-[#5EBE97]/25">
              <ActiveIcon className="size-5" aria-hidden />
            </span>
            <div className="space-y-1">
              <p className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                Stage {active.step} of 04
              </p>
              <h4 className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">
                {active.title}
              </h4>
            </div>
          </div>

          <Badge variant={active.status === "Demo first" ? "warning" : "muted"}>
            {active.status}
          </Badge>
        </div>

        <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">{active.description}</p>

        <ul className="mt-4 grid gap-2 sm:grid-cols-3">
          {active.capabilities.map((item) => (
            <li
              key={item}
              className="flex items-start gap-2 rounded-lg border border-border/80 bg-card/80 px-3 py-2 text-xs leading-relaxed text-foreground/90 dark:bg-card/55"
            >
              <Check className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Demo Mode integrity callout */}
      <div className="flex items-start gap-2.5 rounded-xl border border-primary/15 bg-accent/60 px-3.5 py-2.5 text-xs leading-relaxed text-foreground dark:border-[#5EBE97]/20 dark:bg-[#103227]/60">
        <Info className="mt-0.5 size-4 shrink-0 text-primary dark:text-[#5EBE97]" aria-hidden />
        <p>
          <span className="font-semibold">Demo Mode transparency:</span> Simulated publishing runs will be
          recorded as <span className="font-semibold">“Demo — not published”</span> and kept strictly
          separate from real external publications.
        </p>
      </div>
    </div>
  );
}
