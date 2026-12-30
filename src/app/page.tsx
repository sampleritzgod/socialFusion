import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check, Image, MessageSquareText, ShieldCheck } from "lucide-react";
import { PublicShell } from "@/components/public/public-shell";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

const steps = [
  {
    icon: Image,
    title: "Prepare a post",
    description: "Write a caption, attach workspace media, and choose a connected social account.",
  },
  {
    icon: ShieldCheck,
    title: "Review before publishing",
    description: "Submit content for approval so a workspace Owner or Admin can review it.",
  },
  {
    icon: MessageSquareText,
    title: "Publish with a clear result",
    description: "Publish eligible Facebook Page posts through Meta when the required account permissions are granted.",
  },
];

export default function Home() {
  return (
    <PublicShell>
      <main>
        <section className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-16 sm:px-8 sm:py-24 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary dark:text-[#8CD9B4]">
              <span className="size-1.5 rounded-full bg-primary dark:bg-[#5EBE97]" aria-hidden />
              Social publishing with review built in
            </p>
            <h1 className="mt-5 max-w-2xl text-4xl font-semibold leading-[1.08] tracking-[-0.04em] sm:text-6xl">
              Plan together. Review clearly. Publish with confidence.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-muted-foreground sm:text-lg">
              SocialFusion brings your social content, media, team approvals, and connected Pages
              into one workspace.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/register"
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Create your workspace <ArrowRight className="size-4" aria-hidden />
              </Link>
              <Link
                href="/login"
                className="inline-flex h-11 items-center rounded-xl border border-border bg-card px-5 text-sm font-semibold hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Log in
              </Link>
            </div>
          </div>

          <div className="sf-card-surface rounded-3xl border border-border bg-card p-5 sm:p-7">
            <div className="flex items-center justify-between gap-4 border-b border-border pb-4">
              <div>
                <p className="text-sm font-semibold">A clear path to publish</p>
                <p className="mt-1 text-xs text-muted-foreground">One post, reviewed by your team</p>
              </div>
              <span className="rounded-full border border-success/25 bg-success/10 px-2.5 py-1 text-[11px] font-medium text-success">
                Review first
              </span>
            </div>
            <ol className="mt-5 space-y-5">
              {steps.map((step, index) => {
                const Icon = step.icon;
                return (
                  <li key={step.title} className="flex gap-3.5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-primary dark:text-[#8CD9B4]">
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        <span className="mr-1.5 text-muted-foreground">0{index + 1}</span>
                        {step.title}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">{step.description}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="mt-6 flex items-start gap-2 rounded-xl border border-border bg-secondary/40 px-3.5 py-3 text-xs leading-5 text-muted-foreground">
              <Check className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
              Demo results are labeled “Demo — not published.” A real post is marked published only after the provider confirms it.
            </div>
          </div>
        </section>

        <section className="border-y border-border/80 bg-secondary/20">
          <div className="mx-auto grid w-full max-w-6xl gap-4 px-5 py-10 sm:grid-cols-3 sm:px-8 sm:py-14">
            {steps.map((step) => (
              <article key={step.title} className="rounded-2xl border border-border bg-card p-5">
                <step.icon className="size-5 text-primary dark:text-[#8CD9B4]" aria-hidden />
                <h2 className="mt-4 text-sm font-semibold">{step.title}</h2>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">{step.description}</p>
              </article>
            ))}
          </div>
        </section>
      </main>
    </PublicShell>
  );
}
