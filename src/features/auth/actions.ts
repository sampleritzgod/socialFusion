"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AuthError } from "next-auth";
import { signIn, signOut } from "@/auth";
import { isGoogleAuthConfigured } from "@/config/env";
import { ACTIVE_ORG_COOKIE, requireUser } from "@/lib/dal";
import { loginSchema, registerSchema } from "@/schemas/auth";
import { createGoogleLinkToken, GOOGLE_LINK_COOKIE } from "@/services/auth/google-account";
import { EmailTakenError, registerUser } from "@/services/auth/register";
import type { FormState } from "@/types/form";

const GENERIC_LOGIN_ERROR = "Invalid email or password.";

function field(formData: FormData, name: string) {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = { email: field(formData, "email"), password: field(formData, "password") };
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors, values: { email: raw.email } };
  }

  try {
    await signIn("credentials", { ...parsed.data, redirectTo: "/dashboard" });
  } catch (err) {
    // signIn throws a redirect on success; only translate real auth failures.
    if (err instanceof AuthError) {
      return { message: GENERIC_LOGIN_ERROR, values: { email: raw.email } };
    }
    throw err;
  }
  return { ok: true };
}

export async function registerAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const raw = {
    name: field(formData, "name"),
    email: field(formData, "email"),
    password: field(formData, "password"),
  };
  const values = { name: raw.name, email: raw.email };

  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors, values };
  }

  try {
    await registerUser(parsed.data);
  } catch (err) {
    if (err instanceof EmailTakenError) {
      return { fieldErrors: { email: ["An account with this email already exists."] }, values };
    }
    console.error("registerUser failed", {
      name: err instanceof Error ? err.name : "UnknownError",
      code: typeof err === "object" && err !== null && "code" in err ? err.code : undefined,
    });
    return { message: "We couldn't create your account. Please try again.", values };
  }

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: "/dashboard",
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return { message: "Account created. Please sign in.", values };
    }
    throw err;
  }
  return { ok: true };
}

export async function googleSignInAction() {
  if (!isGoogleAuthConfigured()) {
    redirect("/login?error=GoogleNotConfigured");
  }
  try {
    await signIn("google", { redirectTo: "/dashboard" });
  } catch (err) {
    if (err instanceof AuthError) {
      redirect("/login?error=OAuthCallbackError");
    }
    throw err;
  }
}

/**
 * Initiates an explicit, authenticated Google account-linking flow for an existing
 * email/password user. Sets a 5-minute HMAC-signed HttpOnly cookie bound to the
 * verified session User ID so the Auth.js callback never auto-links unauthenticated users.
 */
export async function startGoogleLinkAction() {
  const user = await requireUser();
  if (!isGoogleAuthConfigured()) {
    redirect("/dashboard?error=GoogleNotConfigured");
  }
  const linkToken = createGoogleLinkToken(user.id);
  (await cookies()).set(GOOGLE_LINK_COOKIE, linkToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 5,
  });
  try {
    await signIn("google", { redirectTo: "/dashboard?linked=google" });
  } catch (err) {
    if (err instanceof AuthError) {
      redirect("/dashboard?error=OAuthCallbackError");
    }
    throw err;
  }
}

export async function logoutAction() {
  const cookieStore = await cookies();
  cookieStore.delete(ACTIVE_ORG_COOKIE);
  cookieStore.delete(GOOGLE_LINK_COOKIE);
  await signOut({ redirectTo: "/login" });
}
