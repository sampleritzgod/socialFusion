import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  requireTenantContext: vi.fn(),
  verifySocialAccountConnection: vi.fn(),
  disconnectSocialAccount: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  }),
}));

vi.mock("@/lib/dal", () => ({
  requireTenantContext: mocks.requireTenantContext,
}));

vi.mock("@/lib/db", () => ({
  getDb: () => ({}),
}));

vi.mock("@/services/social-accounts/social-account-service", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/services/social-accounts/social-account-service")>();
  return {
    ...actual,
    verifySocialAccountConnection: mocks.verifySocialAccountConnection,
    disconnectSocialAccount: mocks.disconnectSocialAccount,
  };
});

import {
  disconnectSocialAccountAction,
  verifySocialAccountAction,
} from "@/features/social-accounts/actions";
import { proxy } from "@/proxy";
import {
  confirmFacebookPageSchema,
  confirmInstagramAccountSchema,
  disconnectSocialAccountSchema,
  verifySocialAccountSchema,
} from "@/schemas/social-account";
import { TenantNotFoundError } from "@/lib/tenant";

function makeForm(entries: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
}

const OWNER_CTX = { userId: "user-owner", organizationId: "org_a", role: "OWNER" as const };
const EDITOR_CTX = { userId: "user-editor", organizationId: "org_a", role: "EDITOR" as const };
const VIEWER_CTX = { userId: "user-viewer", organizationId: "org_a", role: "VIEWER" as const };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("social account integration schemas", () => {
  it("validates numeric Facebook Page IDs, numeric Instagram account IDs, and safe account IDs", () => {
    expect(confirmFacebookPageSchema.safeParse({ pageId: "100200300400" }).success).toBe(true);
    expect(confirmFacebookPageSchema.safeParse({ pageId: "not-numeric!" }).success).toBe(false);
    expect(confirmInstagramAccountSchema.safeParse({ accountId: "17841400001" }).success).toBe(true);
    expect(confirmInstagramAccountSchema.safeParse({ accountId: "ig-bad!" }).success).toBe(false);
    expect(verifySocialAccountSchema.safeParse({ accountId: "acc_123" }).success).toBe(true);
    expect(disconnectSocialAccountSchema.safeParse({ accountId: "../org_b" }).success).toBe(false);
  });
});

describe("proxy route protection for /accounts", () => {
  it("redirects unauthenticated /accounts requests to /login", () => {
    const res = proxy(new NextRequest("http://localhost:3000/accounts"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/login");
  });

  it("allows authenticated session cookie on /accounts with no-store header", () => {
    const req = new NextRequest("http://localhost:3000/accounts", {
      headers: { cookie: "authjs.session-token=sample-token" },
    });
    const res = proxy(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(
      "private, no-store, no-cache, max-age=0, must-revalidate",
    );
  });
});

describe("social account server action authorization", () => {
  it("denies EDITOR and VIEWER on verify and disconnect", async () => {
    for (const ctx of [EDITOR_CTX, VIEWER_CTX]) {
      mocks.requireTenantContext.mockResolvedValueOnce(ctx);
      expect((await verifySocialAccountAction(makeForm({ accountId: "acc_1" }))).message).toContain(
        "permission",
      );

      mocks.requireTenantContext.mockResolvedValueOnce(ctx);
      expect(
        (await disconnectSocialAccountAction(makeForm({ accountId: "acc_1" }))).message,
      ).toContain("permission");
    }

    expect(mocks.verifySocialAccountConnection).not.toHaveBeenCalled();
    expect(mocks.disconnectSocialAccount).not.toHaveBeenCalled();
  });

  it("allows OWNER to verify and disconnect, revalidating /accounts and /dashboard", async () => {
    mocks.requireTenantContext.mockResolvedValueOnce(OWNER_CTX);
    mocks.verifySocialAccountConnection.mockResolvedValueOnce({ id: "acc_1" });
    expect(await verifySocialAccountAction(makeForm({ accountId: "acc_1" }))).toEqual({ ok: true });

    mocks.requireTenantContext.mockResolvedValueOnce(OWNER_CTX);
    mocks.disconnectSocialAccount.mockResolvedValueOnce({ id: "acc_1" });
    expect(await disconnectSocialAccountAction(makeForm({ accountId: "acc_1" }))).toEqual({
      ok: true,
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/accounts");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  it("maps foreign account TenantNotFoundError safely", async () => {
    mocks.requireTenantContext.mockResolvedValueOnce(OWNER_CTX);
    mocks.disconnectSocialAccount.mockRejectedValueOnce(new TenantNotFoundError("Social account"));
    expect(
      (await disconnectSocialAccountAction(makeForm({ accountId: "acc_foreign" }))).message,
    ).toContain("not found");
  });
});
