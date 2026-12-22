import { Suspense } from "react";
import Link from "next/link";
import { LoginForm } from "@/features/auth/login-form";
import { RedirectIfAuthenticated } from "@/features/auth/redirect-if-authenticated";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <>
      <Suspense>
        <RedirectIfAuthenticated />
      </Suspense>
      <div className="mb-6 space-y-2">
        <span className="inline-flex items-center rounded-full border border-primary/15 bg-accent px-2.5 py-0.5 text-[11px] font-medium text-accent-foreground dark:border-[#5EBE97]/25 dark:text-[#5EBE97]">
          Welcome back
        </span>
        <h1 id="login-heading" className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
          Sign in
        </h1>
        <p className="text-sm text-muted-foreground">Continue to your SocialFusion workspace.</p>
      </div>
      <LoginForm />
      <p className="mt-6 border-t border-border pt-5 text-center text-sm text-muted-foreground">
        New here?{" "}
        <Link href="/register" className="font-semibold text-primary hover:underline dark:text-[#5EBE97]">
          Create an account
        </Link>
      </p>
    </>
  );
}
