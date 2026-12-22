import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(),
  signOut: vi.fn(),
  auth: vi.fn(),
  connection: vi.fn().mockResolvedValue(undefined),
  registerUser: vi.fn(),
  userFindUnique: vi.fn(),
  cookieGet: vi.fn(),
  cookieSet: vi.fn(),
  cookieDelete: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  orgCreate: vi.fn(),
  memberFindUnique: vi.fn(),
  memberFindMany: vi.fn(),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, cache: <T extends (...args: never[]) => unknown>(fn: T) => fn };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: mocks.cookieGet,
    set: mocks.cookieSet,
    delete: mocks.cookieDelete,
  }),
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: mocks.connection };
});

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

vi.mock("next-auth", () => {
  class MockAuthError extends Error {
    type: string;
    constructor(type = "CredentialsSignin") {
      super(type);
      this.name = "AuthError";
      this.type = type;
    }
  }
  return { AuthError: MockAuthError };
});

vi.mock("@/auth", () => ({
  signIn: mocks.signIn,
  signOut: mocks.signOut,
  auth: mocks.auth,
}));

vi.mock("@/services/auth/register", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/auth/register")>();
  return {
    ...actual,
    registerUser: mocks.registerUser,
  };
});

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    user: { findUnique: mocks.userFindUnique },
    organization: { findUnique: vi.fn().mockResolvedValue(null), create: mocks.orgCreate },
    organizationMember: { findUnique: mocks.memberFindUnique, findMany: mocks.memberFindMany },
  }),
}));

import { AuthError } from "next-auth";
import { loginAction, logoutAction, registerAction } from "@/features/auth/actions";
import { RedirectIfAuthenticated } from "@/features/auth/redirect-if-authenticated";
import { createWorkspaceAction, switchWorkspaceAction } from "@/features/workspace/actions";
import { ACTIVE_ORG_COOKIE, getCurrentUser, requireUser } from "@/lib/dal";
import { proxy } from "@/proxy";
import { EmailTakenError } from "@/services/auth/register";

function makeForm(entries: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("loginAction", () => {
  it("returns fieldErrors without echoing password on invalid input", async () => {
    const res = await loginAction({}, makeForm({ email: "not-an-email", password: "" }));
    expect(res.fieldErrors?.email).toBeDefined();
    expect(res.fieldErrors?.password).toBeDefined();
    expect(res.values).toEqual({ email: "not-an-email" });
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  it("returns the exact generic error on AuthError", async () => {
    mocks.signIn.mockRejectedValueOnce(new AuthError("CredentialsSignin"));
    const res = await loginAction({}, makeForm({ email: "ada@example.com", password: "wrong-password" }));
    expect(res.message).toBe("Invalid email or password.");
    expect(res.values).toEqual({ email: "ada@example.com" });
  });

  it("calls signIn with normalized email on valid credentials", async () => {
    mocks.signIn.mockResolvedValueOnce(undefined);
    const res = await loginAction({}, makeForm({ email: "  ADA@Example.COM ", password: "secret-password" }));
    expect(mocks.signIn).toHaveBeenCalledWith("credentials", {
      email: "ada@example.com",
      password: "secret-password",
      redirectTo: "/dashboard",
    });
    expect(res).toEqual({ ok: true });
  });
});

describe("registerAction", () => {
  it("returns fieldErrors without echoing password on invalid input", async () => {
    const res = await registerAction({}, makeForm({ name: "A", email: "bad", password: "short" }));
    expect(res.fieldErrors?.name).toBeDefined();
    expect(res.fieldErrors?.email).toBeDefined();
    expect(res.fieldErrors?.password).toBeDefined();
    expect(res.values).toEqual({ name: "A", email: "bad" });
    expect(mocks.registerUser).not.toHaveBeenCalled();
  });

  it("returns an email field error when email is already registered", async () => {
    mocks.registerUser.mockRejectedValueOnce(new EmailTakenError());
    const res = await registerAction(
      {},
      makeForm({ name: "Ada Lovelace", email: "ada@example.com", password: "correct-horse-battery" }),
    );
    expect(res.fieldErrors?.email).toEqual(["An account with this email already exists."]);
    expect(res.values).toEqual({ name: "Ada Lovelace", email: "ada@example.com" });
    expect(mocks.signIn).not.toHaveBeenCalled();
  });

  it("returns a safe generic message and logs sanitized metadata on unexpected DB error", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const dbErr = Object.assign(new Error("password authentication failed for postgres://secret"), {
      code: "ECONNREFUSED",
    });
    mocks.registerUser.mockRejectedValueOnce(dbErr);

    const res = await registerAction(
      {},
      makeForm({ name: "Ada Lovelace", email: "ada@example.com", password: "correct-horse-battery" }),
    );

    expect(res.message).toBe("We couldn't create your account. Please try again.");
    expect(res.message).not.toContain("postgres://");
    expect(errSpy).toHaveBeenCalledWith("registerUser failed", { name: "Error", code: "ECONNREFUSED" });
    errSpy.mockRestore();
  });

  it("registers the user and immediately signs them in", async () => {
    mocks.registerUser.mockResolvedValueOnce({ userId: "u1", organizationId: "o1" });
    mocks.signIn.mockResolvedValueOnce(undefined);

    const res = await registerAction(
      {},
      makeForm({ name: "Ada Lovelace", email: "  ADA@Example.COM ", password: "correct-horse-battery" }),
    );

    expect(mocks.registerUser).toHaveBeenCalledWith({
      name: "Ada Lovelace",
      email: "ada@example.com",
      password: "correct-horse-battery",
    });
    expect(mocks.signIn).toHaveBeenCalledWith("credentials", {
      email: "ada@example.com",
      password: "correct-horse-battery",
      redirectTo: "/dashboard",
    });
    expect(res).toEqual({ ok: true });
  });
});

describe("logoutAction", () => {
  it("clears the active org cookie and calls signOut redirecting to /login", async () => {
    mocks.signOut.mockResolvedValueOnce(undefined);
    await logoutAction();
    expect(mocks.cookieDelete).toHaveBeenCalledWith(ACTIVE_ORG_COOKIE);
    expect(mocks.signOut).toHaveBeenCalledWith({ redirectTo: "/login" });
  });
});

describe("proxy route protection", () => {
  it("redirects unauthenticated /dashboard requests to /login", () => {
    const res = proxy(new NextRequest("http://localhost:3000/dashboard"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
  });

  it("redirects unauthenticated nested /dashboard paths to /login", () => {
    const res = proxy(new NextRequest("http://localhost:3000/dashboard/settings"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
  });

  it("allows session cookie and sets no-store Cache-Control header", () => {
    const req = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: "authjs.session-token=sample-token" },
    });
    const res = proxy(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store, no-cache, max-age=0, must-revalidate");
  });

  it("recognizes chunked .0 session cookies and sets no-store Cache-Control header", () => {
    const req = new NextRequest("http://localhost:3000/dashboard", {
      headers: { cookie: "__Secure-authjs.session-token.0=chunk0" },
    });
    const res = proxy(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store, no-cache, max-age=0, must-revalidate");
  });
});

describe("DAL & RedirectIfAuthenticated", () => {
  it("returns null when there is no session", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    expect(await getCurrentUser()).toBeNull();
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
  });

  it("revalidates session user against DB and drops deleted users", async () => {
    mocks.auth.mockResolvedValueOnce({ user: { id: "deleted-id" } });
    mocks.userFindUnique.mockResolvedValueOnce(null);
    expect(await getCurrentUser()).toBeNull();
    expect(mocks.userFindUnique).toHaveBeenCalledWith({
      where: { id: "deleted-id" },
      select: { id: true, email: true, name: true, image: true },
    });
  });

  it("redirects unauthenticated callers in requireUser", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    await expect(requireUser()).rejects.toThrow("NEXT_REDIRECT:/login");
  });

  it("redirects authenticated visitors away from auth pages", async () => {
    mocks.auth.mockResolvedValueOnce({ user: { id: "u1" } });
    mocks.userFindUnique.mockResolvedValueOnce({ id: "u1", email: "ada@example.com", name: "Ada", image: null });
    await expect(RedirectIfAuthenticated()).rejects.toThrow("NEXT_REDIRECT:/dashboard");
    expect(mocks.connection).toHaveBeenCalledTimes(1);
  });

  it("allows unauthenticated visitors to view auth pages", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    expect(await RedirectIfAuthenticated()).toBeNull();
    expect(mocks.connection).toHaveBeenCalledTimes(1);
  });
});

describe("protected server actions", () => {
  it("createWorkspaceAction blocks unauthenticated callers before touching DB", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    await expect(createWorkspaceAction({}, makeForm({ name: "Acme" }))).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(mocks.orgCreate).not.toHaveBeenCalled();
  });

  it("switchWorkspaceAction blocks unauthenticated callers before touching DB", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    await expect(switchWorkspaceAction(makeForm({ organizationId: "org-1" }))).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(mocks.memberFindUnique).not.toHaveBeenCalled();
  });
});
