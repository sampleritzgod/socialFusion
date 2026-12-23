import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { isGoogleAuthConfigured } from "@/config/env";
import { GoogleSignInButton } from "@/features/auth/google-sign-in-button";
import { RegisterForm } from "@/features/auth/register-form";
import { RedirectIfAuthenticated } from "@/features/auth/redirect-if-authenticated";

export const metadata = { title: "Create account" };

async function GoogleButtonSection() {
  await connection();
  return <GoogleSignInButton configured={isGoogleAuthConfigured()} label="Sign up with Google" />;
}

export default function RegisterPage() {
  return (
    <>
      <Suspense>
        <RedirectIfAuthenticated />
      </Suspense>
      <div className="mb-6 space-y-2">
        <span className="inline-flex items-center rounded-full border border-primary/15 bg-accent px-2.5 py-0.5 text-[11px] font-medium text-accent-foreground dark:border-[#5EBE97]/25 dark:text-[#5EBE97]">
          Get started
        </span>
        <h1 id="register-heading" className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
          Create your account
        </h1>
        <p className="text-sm text-muted-foreground">We&apos;ll set up your first workspace automatically.</p>
      </div>

      <Suspense fallback={<div className="h-10 rounded-[10px] bg-muted/60" />}>
        <GoogleButtonSection />
      </Suspense>

      <div className="my-5 flex items-center gap-3 text-[11px] font-medium text-muted-foreground uppercase">
        <span className="h-px flex-1 bg-border" aria-hidden />
        <span>or register with email</span>
        <span className="h-px flex-1 bg-border" aria-hidden />
      </div>

      <RegisterForm />
      <p className="mt-6 border-t border-border pt-5 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-primary hover:underline dark:text-[#5EBE97]">
          Sign in
        </Link>
      </p>
    </>
  );
}
