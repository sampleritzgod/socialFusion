"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, ChevronDown, KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { logoutAction, startGoogleLinkAction } from "./actions";

export type UserAuthMethods = {
  hasPassword: boolean;
  googleLinked: boolean;
  googleEmail: string | null;
  googleConfigured: boolean;
};

function initials(name: string | null, email: string) {
  const source = (name ?? email).trim();
  const parts = source.split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : source.slice(0, 2);
  return letters.toUpperCase();
}

export function UserMenu({
  name,
  email,
  businessName,
  authMethods,
}: {
  name: string | null;
  email: string;
  businessName?: string | null;
  authMethods?: UserAuthMethods;
}) {
  const [securityOpen, setSecurityOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            aria-label="Account menu"
            className="h-9 gap-2.5 rounded-full px-1.5 hover:bg-secondary hover:text-foreground sm:rounded-[10px] sm:pr-2.5"
          >
            <Avatar className="size-7 ring-1 ring-border">
              <AvatarFallback className="bg-accent text-[11px] font-semibold text-accent-foreground dark:text-[#5EBE97]">
                {initials(name, email)}
              </AvatarFallback>
            </Avatar>
            <span className="hidden max-w-[140px] truncate text-[13px] font-medium text-foreground sm:inline">
              {name ?? email}
            </span>
            <ChevronDown className="hidden size-3.5 text-muted-foreground sm:block" aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60 rounded-xl p-1.5">
          <DropdownMenuLabel className="flex flex-col gap-0.5 py-2">
            <span className="truncate text-sm font-semibold text-foreground">{name ?? "Account"}</span>
            <span className="truncate text-xs font-normal text-muted-foreground">{email}</span>
            {businessName ? (
              <span className="mt-1 truncate border-t border-border pt-1.5 text-[11px] font-normal text-muted-foreground">
                {businessName}
              </span>
            ) : null}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {authMethods ? (
            <DropdownMenuItem
              className="gap-2.5 rounded-lg py-2"
              onSelect={() => setSecurityOpen(true)}
            >
              <ShieldCheck className="size-4 text-muted-foreground" aria-hidden />
              Account security
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            disabled={pending}
            className="gap-2.5 rounded-lg py-2 data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive"
            onSelect={(e) => {
              e.preventDefault();
              startTransition(() => {
                void logoutAction();
              });
            }}
          >
            <LogOut className="size-4" aria-hidden />
            {pending ? "Signing out…" : "Sign out"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {authMethods ? (
        <Dialog open={securityOpen} onOpenChange={setSecurityOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Account security</DialogTitle>
              <DialogDescription>
                Manage how you sign in to SocialFusion. Social account connections are managed
                separately in Channels.
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-3">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/40 px-3.5 py-3">
                <div className="flex items-center gap-2.5">
                  <KeyRound className="size-4 text-muted-foreground" aria-hidden />
                  <div>
                    <p className="text-[13px] font-semibold text-foreground">Email &amp; password</p>
                    <p className="text-xs text-muted-foreground">{email}</p>
                  </div>
                </div>
                <Badge variant={authMethods.hasPassword ? "success" : "muted"}>
                  {authMethods.hasPassword ? "Active" : "Not set"}
                </Badge>
              </div>

              <div className="flex flex-col gap-3 rounded-xl border border-border bg-secondary/40 px-3.5 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {authMethods.googleLinked ? (
                      <CheckCircle2 className="size-4 text-success" aria-hidden />
                    ) : (
                      <ShieldCheck className="size-4 text-muted-foreground" aria-hidden />
                    )}
                    <div>
                      <p className="text-[13px] font-semibold text-foreground">Google sign-in</p>
                      <p className="text-xs text-muted-foreground">
                        {authMethods.googleLinked
                          ? `Linked to ${authMethods.googleEmail ?? "Google account"}`
                          : "Explicitly link Google after verifying your session."}
                      </p>
                    </div>
                  </div>
                  <Badge variant={authMethods.googleLinked ? "success" : "muted"}>
                    {authMethods.googleLinked ? "Linked" : "Unlinked"}
                  </Badge>
                </div>

                {!authMethods.googleLinked ? (
                  authMethods.googleConfigured ? (
                    <form action={startGoogleLinkAction}>
                      <Button type="submit" variant="outline" size="sm" className="w-full">
                        Link Google account
                      </Button>
                    </form>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Google sign-in is not configured on this server.
                    </p>
                  )
                ) : null}
              </div>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
