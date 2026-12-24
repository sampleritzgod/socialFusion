"use client";

import type { ComponentProps } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { POST_STATUS_LABELS, type PostStatusValue } from "@/schemas/post";

type BadgeVariant = NonNullable<ComponentProps<typeof Badge>["variant"]>;

export const POST_STATUS_BADGE_VARIANTS: Record<PostStatusValue, BadgeVariant> = {
  DRAFT: "muted",
  PENDING_APPROVAL: "warning",
  APPROVED: "success",
  REJECTED: "destructive",
  SCHEDULED: "default",
  PUBLISHING: "default",
  PUBLISHED: "success",
  PARTIALLY_FAILED: "warning",
  FAILED: "destructive",
  CANCELLED: "muted",
};

export const POST_STATUS_DOT_CLASSES: Record<PostStatusValue, string> = {
  DRAFT: "bg-muted-foreground/70",
  PENDING_APPROVAL: "bg-warning",
  APPROVED: "bg-success",
  REJECTED: "bg-destructive",
  SCHEDULED: "bg-primary dark:bg-[#5EBE97]",
  PUBLISHING: "bg-primary dark:bg-[#5EBE97]",
  PUBLISHED: "bg-success",
  PARTIALLY_FAILED: "bg-warning",
  FAILED: "bg-destructive",
  CANCELLED: "bg-muted-foreground/60",
};

export function PostStatusBadge({
  status,
  className,
  showDot = true,
}: {
  status: PostStatusValue;
  className?: string;
  showDot?: boolean;
}) {
  return (
    <Badge variant={POST_STATUS_BADGE_VARIANTS[status]} className={cn("gap-1.5", className)}>
      {showDot ? (
        <span
          aria-hidden
          className={cn("size-1.5 shrink-0 rounded-full", POST_STATUS_DOT_CLASSES[status])}
        />
      ) : null}
      <span>{POST_STATUS_LABELS[status]}</span>
    </Badge>
  );
}
