import { CheckCircle2, FileText, Link2 } from "lucide-react";
import { Logo } from "@/components/layout/logo";
import { ThemeToggle } from "@/components/shared/theme-toggle";

const pillars = [
  {
    icon: Link2,
    title: "Connected Channels",
    description: "Link verified Facebook Pages and Instagram Professional accounts via OAuth.",
  },
  {
    icon: FileText,
    title: "Simple Publishing",
    description: "Create posts, attach media, preview content, and plan dates in one place.",
  },
  {
    icon: CheckCircle2,
    title: "Clear Approvals",
    description: "Review drafts before they go live, with honest status tracking.",
  },
] as const;

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-12">
      {/* Left Midnight Emerald panel (desktop) */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-[#071D16] p-10 text-[#EDF7F3] lg:col-span-6 lg:flex xl:col-span-7 xl:p-14">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 sf-auth-grid opacity-25"
        />

        <div className="relative z-10">
          <Logo inverted />
        </div>

        <div className="relative z-10 my-auto max-w-xl py-10">
          <h2 className="text-3xl leading-[1.15] font-semibold tracking-[-0.03em] text-white xl:text-[40px]">
            Plan, review, and publish social content with clarity.
          </h2>
          <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-[#B6D4C8]">
            One simple place to connect your channels, create content, and track your publishing
            activity.
          </p>

          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            {pillars.map(({ icon: Icon, title, description }) => (
              <div
                key={title}
                className="flex flex-col gap-2.5 rounded-2xl border border-[#D6F7E8]/12 bg-white/[0.04] p-4"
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
          SocialFusion · Social media publishing for your business
        </p>
      </aside>

      {/* Right auth form column */}
      <div className="flex flex-col justify-between px-5 py-6 sm:px-10 lg:col-span-6 xl:col-span-5">
        <header className="flex items-center justify-between gap-4">
          <div className="lg:hidden">
            <Logo />
          </div>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>

        <main className="sf-card-surface mx-auto my-8 w-full max-w-[400px] rounded-2xl border border-border bg-card p-7 sm:p-8">
          {children}
        </main>

        <footer className="text-center text-xs text-muted-foreground">
          Secure sign-in for your business account
        </footer>
      </div>
    </div>
  );
}
