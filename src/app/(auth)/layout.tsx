import { Building2, ShieldCheck, Workflow } from "lucide-react";
import { Logo } from "@/components/layout/logo";
import { ThemeToggle } from "@/components/shared/theme-toggle";

const showcasePillars = [
  {
    icon: Building2,
    title: "Multi-Tenant Workspaces",
    description: "Server-verified isolation with Owner, Admin, Editor, and Viewer roles.",
  },
  {
    icon: Workflow,
    title: "Structured Workflow",
    description: "Plan → Review → Schedule → Publish with clear state transitions.",
  },
  {
    icon: ShieldCheck,
    title: "Verified OAuth Security",
    description: "AES-256-GCM encrypted credentials for Facebook Pages and Instagram.",
  },
] as const;

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="sf-ambient-canvas grid min-h-dvh bg-background lg:grid-cols-12">
      {/* Left Midnight Emerald showcase panel (desktop) */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-[#071D16] p-10 text-[#EDF7F3] lg:col-span-6 lg:flex xl:col-span-7 xl:p-14">
        {/* Ambient Midnight Emerald depth layers */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 sf-auth-grid opacity-35"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -left-20 size-[420px] rounded-full bg-[#2E7D5B]/30 blur-[110px]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute right-[-100px] bottom-[-120px] size-[460px] rounded-full bg-[#5EBE97]/18 blur-[120px]"
        />

        <div className="relative z-10">
          <Logo inverted />
        </div>

        <div className="relative z-10 my-auto max-w-xl py-10">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#D6F7E8]/15 bg-[#0E3B2E]/65 px-3 py-1 text-xs font-medium text-[#D6F7E8]">
            <span className="size-1.5 rounded-full bg-[#5EBE97]" aria-hidden />
            Social Media Planning SaaS
          </p>

          <h2 className="text-3xl leading-[1.15] font-semibold tracking-[-0.03em] text-white xl:text-[42px]">
            Plan, review, and ship social content with clarity.
          </h2>
          <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-[#B6D4C8]">
            One calm, multi-tenant workspace for managing YouTube, Instagram, Facebook Pages, LinkedIn, and X
            content workflows — built with truthful status tracking from day one.
          </p>

          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            {showcasePillars.map(({ icon: Icon, title, description }) => (
              <div
                key={title}
                className="flex flex-col gap-2.5 rounded-2xl border border-[#D6F7E8]/12 bg-white/[0.045] p-4 backdrop-blur-md transition-[border-color,background-color,transform] duration-200 hover:-translate-y-0.5 hover:border-[#5EBE97]/30 hover:bg-white/[0.07]"
              >
                <span className="flex size-8 items-center justify-center rounded-lg bg-[#2E7D5B]/35 text-[#5EBE97] ring-1 ring-inset ring-[#5EBE97]/25">
                  <Icon className="size-4" aria-hidden />
                </span>
                <p className="text-[13px] font-semibold leading-snug text-white">{title}</p>
                <p className="text-xs leading-relaxed text-[#A7C7BA]">{description}</p>
              </div>
            ))}
          </div>
        </div>

        <p className="relative z-10 text-xs text-[#8FAEA2]">
          SocialFusion · Multi-Tenant Social Planning Workspace
        </p>
      </aside>

      {/* Right auth form column */}
      <div className="relative flex flex-col justify-between px-5 py-6 sm:px-10 lg:col-span-6 xl:col-span-5">
        <header className="flex items-center justify-between gap-4">
          <div className="lg:hidden">
            <Logo />
          </div>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>

        <main className="sf-enter sf-card-surface mx-auto my-8 w-full max-w-[400px] rounded-2xl border border-border bg-card/95 p-7 backdrop-blur-sm sm:p-8">
          {children}
        </main>

        <footer className="text-center text-xs text-muted-foreground">
          Server-validated sessions · Tenant-isolated workspaces
        </footer>
      </div>
    </div>
  );
}
