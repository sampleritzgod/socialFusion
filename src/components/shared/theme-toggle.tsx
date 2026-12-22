"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/shared/theme-provider";
import { cn } from "@/lib/utils";

/** Tactile pill switch that toggles between light and dark themes with zero hydration mismatch. */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggleTheme, mounted } = useTheme();
  const isDark = mounted && theme === "dark";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      title={isDark ? "Switch to light theme" : "Switch to dark theme"}
      onClick={toggleTheme}
      className={cn(
        "relative inline-flex h-8 w-[60px] shrink-0 cursor-pointer items-center rounded-full border border-border bg-secondary/90 p-0.5 transition-[background-color,border-color,box-shadow] duration-200 hover:border-primary/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.97] dark:bg-secondary",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute top-0.5 left-0.5 size-[26px] rounded-full border border-border/80 bg-card shadow-[0_1px_3px_rgba(7,29,22,0.12)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] dark:border-[#5EBE97]/30 dark:bg-[#103227] dark:shadow-[0_0_12px_rgba(94,190,151,0.22)]",
          isDark ? "translate-x-7" : "translate-x-0",
        )}
      />
      <span className="relative z-10 flex size-[26px] items-center justify-center">
        <Sun
          aria-hidden
          className={cn(
            "size-3.5 transition-[color,transform] duration-200",
            !isDark ? "scale-100 text-primary" : "scale-90 text-muted-foreground/75",
          )}
        />
      </span>
      <span className="relative z-10 flex size-[26px] items-center justify-center">
        <Moon
          aria-hidden
          className={cn(
            "size-3.5 transition-[color,transform] duration-200",
            isDark ? "scale-100 text-[#5EBE97]" : "scale-90 text-muted-foreground/75",
          )}
        />
      </span>
    </button>
  );
}
