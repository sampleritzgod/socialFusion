import { Logo } from "@/components/layout/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-8 px-4 py-10">
      <Logo />
      <main className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-xs sm:p-8">{children}</main>
    </div>
  );
}
