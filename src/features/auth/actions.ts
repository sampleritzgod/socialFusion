"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { AuthError } from "next-auth";
import { signIn, signOut } from "@/auth";
import { ACTIVE_ORG_COOKIE } from "@/lib/dal";
import { loginSchema, registerSchema } from "@/schemas/auth";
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

export async function logoutAction() {
  (await cookies()).delete(ACTIVE_ORG_COOKIE);
  await signOut({ redirectTo: "/login" });
}
