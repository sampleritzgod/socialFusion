"use client";

import { useState } from "react";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Logo } from "./logo";
import { SidebarFoundationFooter } from "./sidebar";
import { SidebarNav } from "./sidebar-nav";

export function MobileNav() {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
          <Menu />
        </Button>
      </DialogTrigger>
      <DialogContent side="left" className="gap-0 bg-sidebar p-0">
        <DialogTitle className="sr-only">Navigation</DialogTitle>
        <DialogDescription className="sr-only">Primary application navigation</DialogDescription>
        <div className="flex h-16 shrink-0 items-center border-b border-border px-5">
          <Logo />
        </div>
        <SidebarNav onNavigate={() => setOpen(false)} />
        <SidebarFoundationFooter />
      </DialogContent>
    </Dialog>
  );
}
