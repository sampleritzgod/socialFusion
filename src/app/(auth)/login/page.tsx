import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { FormAlert } from "@/components/shared/form-alert";
import { isGoogleAuthConfigured } from "@/config/env";
import { GoogleSignInButton } from "@/features/auth/google-sign-in-button";
import { LoginForm } from "@/features/auth/login-form";
import { RedirectIfAuthenticated } from "@/features/auth/redirect-if-authenticated";

export const metadata = { title: "Sign in" };

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  OAuthAccountNotLinked:
    "An email/password account already exists with that address. Sign in with your password first, then link Google from the Account Security menu.",
  GoogleEmailUnverified: "Your Google account email must be verified before signing in.",
  GoogleNotConfigured: "Google sign-in is not configured on this server yet.",
  AccessDenied: "Google sign-in was cancelled or denied.",
  OAuthCallbackError: "We couldn't complete Google sign-in. Please try again.",
};

async function AuthErrorBanner({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await connection();
  const params = await searchParams;
  const code = typeof params.error === "string" ? params.error : undefined;
  const message = code ? OAUTH_ERROR_MESSAGES[code] ?? "Sign-in failed. Please try again." : null;
  if (!message) return null;
  return (
    <div className="mb-4">
      <FormAlert>{message}</FormAlert>
    </div>
  );
}

async function GoogleButtonSection() {
  await connection();
  return <GoogleSignInButton configured={isGoogleAuthConfigured()} label="Continue with Google" />;
}

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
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

      <Suspense>
        <AuthErrorBanner searchParams={searchParams} />
      </Suspense>

      <Suspense fallback={<div className="h-10 rounded-[10px] bg-muted/60" />}>
        <GoogleButtonSection />
      </Suspense>

      <div className="my-5 flex items-center gap-3 text-[11px] font-medium text-muted-foreground uppercase">
        <span className="h-px flex-1 bg-border" aria-hidden />
        <span>or continue with email</span>
        <span className="h-px flex-1 bg-border" aria-hidden />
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
