import Link from "next/link";
import { Layers } from "lucide-react";
import { siteConfig } from "@/config/site";
import { cn } from "@/lib/utils";

export function Logo({ inverted = false }: { inverted?: boolean }) {
  return (
    <Link
      href="/dashboard"
      className={cn(
        "group flex items-center gap-2.5 text-[15px] font-semibold tracking-[-0.02em]",
        inverted ? "text-[#EDF7F3]" : "text-foreground",
      )}
    >
      <span className="flex size-8 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#2E7D5B] to-[#0E3B2E] text-white shadow-[0_2px_6px_rgba(7,29,22,0.28)] ring-1 ring-inset ring-white/20 transition-transform duration-150 group-hover:scale-[1.04]">
        <Layers className="size-4" aria-hidden />
      </span>
      <span>{siteConfig.name}</span>
    </Link>
  );
}
