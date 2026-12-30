import Link from "next/link";
import { Layers } from "lucide-react";
import { siteConfig } from "@/config/site";

const footerLinks = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/data-deletion", label: "Data deletion" },
];

export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border/80">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link href="/" className="flex items-center gap-2.5 text-sm font-semibold tracking-tight">
            <span className="flex size-8 items-center justify-center rounded-[10px] bg-primary text-primary-foreground">
              <Layers className="size-4" aria-hidden />
            </span>
            {siteConfig.name}
          </Link>
          <nav aria-label="Account" className="flex items-center gap-2">
            <Link
              href="/login"
              className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Log in
            </Link>
            <Link
              href="/register"
              className="rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Create account
            </Link>
          </nav>
        </div>
      </header>
      {children}
      <footer className="border-t border-border/80">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-5 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{siteConfig.name}</span>
            <a
              href={`mailto:${siteConfig.contactEmail}`}
              className="hover:text-foreground hover:underline"
            >
              {siteConfig.contactEmail}
            </a>
          </div>
          <nav aria-label="Legal" className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {footerLinks.map((link) => (
              <Link key={link.href} href={link.href} className="hover:text-foreground">
                {link.label}
              </Link>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}

export function LegalPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <PublicShell>
      <main className="mx-auto w-full max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{description}</p>
        <dl className="mt-6 grid gap-3 rounded-xl border border-border bg-card p-4 text-xs sm:grid-cols-2">
          <div>
            <dt className="font-medium text-muted-foreground">Effective date</dt>
            <dd className="mt-0.5 font-medium text-foreground">{siteConfig.legalEffectiveDate}</dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">Operator</dt>
            <dd className="mt-0.5 font-medium text-foreground">
              {siteConfig.operatorName} ({siteConfig.operatorRole})
            </dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">Website</dt>
            <dd className="mt-0.5 font-medium text-foreground">
              <a href={siteConfig.url} className="hover:underline">
                {siteConfig.url}
              </a>
            </dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">Support &amp; privacy contact</dt>
            <dd className="mt-0.5 font-medium text-foreground">
              <a
                href={`mailto:${siteConfig.contactEmail}`}
                className="text-primary hover:underline dark:text-[#5EBE97]"
              >
                {siteConfig.contactEmail}
              </a>
            </dd>
          </div>
        </dl>
        <div className="mt-9 space-y-8 text-sm leading-7 text-foreground/90">{children}</div>
      </main>
    </PublicShell>
  );
}
