"use client";

import { ChevronDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PlatformIcon } from "./platform-icon";

/** Single primary connection action for Channels (no duplicate connect buttons). */
export function ConnectChannelMenu({
  facebookConfigured,
  instagramConfigured,
  hasFacebook,
  hasInstagram,
}: {
  facebookConfigured: boolean;
  instagramConfigured: boolean;
  hasFacebook: boolean;
  hasInstagram: boolean;
}) {
  if (!facebookConfigured && !instagramConfigured) {
    return null;
  }

  const facebookHref = `/api/integrations/facebook/start${hasFacebook ? "?intent=reconnect" : ""}`;
  const facebookLabel = hasFacebook
    ? "Connect or change Facebook Page"
    : "Connect Facebook Page";
  const instagramHref = `/api/integrations/instagram/start${hasInstagram ? "?intent=reconnect" : ""}`;
  const instagramLabel = hasInstagram
    ? "Connect or change Instagram"
    : "Connect Instagram";

  if (facebookConfigured && instagramConfigured) {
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
          <DropdownMenuItem asChild className="gap-2.5 rounded-lg py-2">
            <a href={facebookHref}>
              <PlatformIcon platform="FACEBOOK" className="size-4" />
              <span>{facebookLabel}</span>
            </a>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className="gap-2.5 rounded-lg py-2">
            <a href={instagramHref}>
              <PlatformIcon platform="INSTAGRAM" className="size-4" />
              <span>{instagramLabel}</span>
            </a>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  if (facebookConfigured) {
    return (
      <Button asChild>
        <a href={facebookHref}>
          <PlatformIcon platform="FACEBOOK" className="size-4" />
          {facebookLabel}
        </a>
      </Button>
    );
  }

  return (
    <Button asChild>
      <a href={instagramHref}>
        <PlatformIcon platform="INSTAGRAM" className="size-4" />
        {instagramLabel}
      </a>
    </Button>
  );
}
