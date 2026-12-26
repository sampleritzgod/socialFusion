"use client";

import { ChevronDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { SupportedPlatform } from "@/config/platforms";
import { PlatformIcon } from "./platform-icon";

export type ConnectablePlatformOption = {
  platform: SupportedPlatform;
  label: string;
  connectHref: string;
  isConnected: boolean;
};

/**
 * Single primary connection action for Channels driven purely by implemented
 * and configured platform capabilities. Never renders buttons for planned or
 * unconfigured platforms.
 */
export function ConnectChannelMenu({
  availablePlatforms,
}: {
  availablePlatforms: ConnectablePlatformOption[];
}) {
  if (availablePlatforms.length === 0) {
    return null;
  }

  if (availablePlatforms.length === 1) {
    const option = availablePlatforms[0];
    const label = option.isConnected
      ? `Connect or change ${option.label}`
      : `Connect ${option.label}`;

    return (
      <Button asChild>
        <a href={option.connectHref}>
          <PlatformIcon platform={option.platform} className="size-4" />
          {label}
        </a>
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button">
          <Plus className="size-4" aria-hidden />
          Connect channel
          <ChevronDown className="size-4 opacity-80" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 rounded-xl p-1.5">
        {availablePlatforms.map((option) => (
          <DropdownMenuItem key={option.platform} asChild className="gap-2.5 rounded-lg py-2">
            <a href={option.connectHref}>
              <PlatformIcon platform={option.platform} className="size-4" />
              <span>
                {option.isConnected
                  ? `Connect or change ${option.label}`
                  : `Connect ${option.label}`}
              </span>
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
