import { Suspense } from "react";
import Link from "next/link";
import { RegisterForm } from "@/features/auth/register-form";
import { RedirectIfAuthenticated } from "@/features/auth/redirect-if-authenticated";

export const metadata = { title: "Create account" };

export default function RegisterPage() {
  return (
    <>
      <Suspense>
        <RedirectIfAuthenticated />
      </Suspense>
      <div className="mb-6 space-y-1">
        <h1 id="register-heading" className="text-xl font-semibold tracking-tight">
          Create your account
        </h1>
        <p className="text-sm text-muted-foreground">We&apos;ll set up your first workspace automatically.</p>
      </div>
      <RegisterForm />
      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
