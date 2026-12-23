import * as React from "react";
import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      className={cn(
        "flex h-10 w-full min-w-0 rounded-[10px] border border-input bg-card px-3 py-1 text-base shadow-[0_1px_2px_rgba(7,29,22,0.03)] transition-all duration-150 placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive user-invalid:border-destructive dark:bg-secondary/50 md:h-9 md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
