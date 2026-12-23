import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  requireTenantContext: vi.fn(),
  createDemoSocialAccount: vi.fn(),
  updateSocialAccount: vi.fn(),
  setSocialAccountStatus: vi.fn(),
  deleteSocialAccount: vi.fn(),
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
    createDemoSocialAccount: mocks.createDemoSocialAccount,
    updateSocialAccount: mocks.updateSocialAccount,
    setSocialAccountStatus: mocks.setSocialAccountStatus,
    deleteSocialAccount: mocks.deleteSocialAccount,
  };
});

import { isDemoModeAllowed } from "@/config/env";
import {
  createDemoSocialAccountAction,
  deleteSocialAccountAction,
  toggleSocialAccountStatusAction,
  updateSocialAccountAction,
} from "@/features/social-accounts/actions";
import { proxy } from "@/proxy";
import {
  createDemoSocialAccountSchema,
  deleteSocialAccountSchema,
  toggleSocialAccountStatusSchema,
  updateSocialAccountSchema,
} from "@/schemas/social-account";
import {
  DemoModeDisabledError,
  DuplicateSocialAccountError,
  SocialAccountInUseError,
} from "@/services/social-accounts/social-account-service";
import { TenantNotFoundError } from "@/lib/tenant";

function makeForm(entries: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, v);
  return fd;
}

const OWNER_CTX = {
  userId: "user-owner",
  organizationId: "org_a",
  role: "OWNER" as const,
};

const ADMIN_CTX = {
  userId: "user-admin",
  organizationId: "org_a",
  role: "ADMIN" as const,
};

const EDITOR_CTX = {
  userId: "user-editor",
  organizationId: "org_a",
  role: "EDITOR" as const,
};

const VIEWER_CTX = {
  userId: "user-viewer",
  organizationId: "org_a",
  role: "VIEWER" as const,
};

const originalDemoMode = process.env.DEMO_MODE_ALLOWED;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  if (originalDemoMode === undefined) {
    delete process.env.DEMO_MODE_ALLOWED;
  } else {
    process.env.DEMO_MODE_ALLOWED = originalDemoMode;
  }
});

describe("isDemoModeAllowed (server env gate)", () => {
  it("fails closed when unset, false, or invalid, and allows only explicit 'true'", () => {
    delete process.env.DEMO_MODE_ALLOWED;
    expect(isDemoModeAllowed()).toBe(false);

    process.env.DEMO_MODE_ALLOWED = "false";
    expect(isDemoModeAllowed()).toBe(false);

    process.env.DEMO_MODE_ALLOWED = "yes";
    expect(isDemoModeAllowed()).toBe(false);

    process.env.DEMO_MODE_ALLOWED = "true";
    expect(isDemoModeAllowed()).toBe(true);
  });
});

describe("social account Zod schemas", () => {
  it("accepts valid demo account inputs, strips leading @, and converts blank handle to null", () => {
    expect(
      createDemoSocialAccountSchema.parse({
        platform: "INSTAGRAM",
        displayName: "  Acme Studio  ",
        handle: "  @acme.studio_1 ",
        organizationId: "org_forged",
        mode: "LIVE",
        accessTokenEnc: "should-be-stripped",
      }),
    ).toEqual({
      platform: "INSTAGRAM",
      displayName: "Acme Studio",
      handle: "acme.studio_1",
    });

    expect(
      createDemoSocialAccountSchema.parse({
        platform: "LINKEDIN",
        displayName: "Acme Company",
        handle: "   ",
      }),
    ).toEqual({
      platform: "LINKEDIN",
      displayName: "Acme Company",
      handle: null,
    });
  });

  it("rejects unsupported platforms, short display names, and invalid handles", () => {
    expect(
      createDemoSocialAccountSchema.safeParse({
        platform: "TIKTOK",
        displayName: "Acme",
        handle: "acme",
      }).success,
    ).toBe(false);

    expect(
      createDemoSocialAccountSchema.safeParse({
        platform: "X",
        displayName: "A",
        handle: "acme",
      }).success,
    ).toBe(false);

    expect(
      createDemoSocialAccountSchema.safeParse({
        platform: "X",
        displayName: "Acme",
        handle: "bad handle!",
      }).success,
    ).toBe(false);
  });

  it("validates update, status toggle, and delete schemas and rejects malformed IDs", () => {
    expect(
      updateSocialAccountSchema.safeParse({
        accountId: "../org_b",
        displayName: "Acme",
        handle: "",
      }).success,
    ).toBe(false);

    expect(
      toggleSocialAccountStatusSchema.safeParse({
        accountId: "acc_123",
        status: "REVOKED",
      }).success,
    ).toBe(false);

    expect(
      deleteSocialAccountSchema.safeParse({
        accountId: "acc_123",
      }).success,
    ).toBe(true);
  });
});

describe("proxy route protection for /accounts", () => {
  it("redirects unauthenticated /accounts and nested paths to /login", () => {
    const res1 = proxy(new NextRequest("http://localhost:3000/accounts"));
    expect(res1.status).toBe(307);
    expect(res1.headers.get("location")).toBe("http://localhost:3000/login");

    const res2 = proxy(new NextRequest("http://localhost:3000/accounts/acc_1"));
    expect(res2.status).toBe(307);
    expect(res2.headers.get("location")).toBe("http://localhost:3000/login");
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

describe("social account server actions", () => {
  it("redirects unauthenticated callers before touching services", async () => {
    mocks.requireTenantContext.mockRejectedValueOnce(new Error("NEXT_REDIRECT:/login"));
    await expect(
      createDemoSocialAccountAction(
        {},
        makeForm({ platform: "INSTAGRAM", displayName: "Acme", handle: "@acme" }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(mocks.createDemoSocialAccount).not.toHaveBeenCalled();
  });

  it("denies EDITOR and VIEWER on all mutations without calling services", async () => {
    for (const ctx of [EDITOR_CTX, VIEWER_CTX]) {
      mocks.requireTenantContext.mockResolvedValueOnce(ctx);
      const createRes = await createDemoSocialAccountAction(
        {},
        makeForm({ platform: "INSTAGRAM", displayName: "Acme", handle: "@acme" }),
      );
      expect(createRes.ok).toBeUndefined();
      expect(createRes.message).toContain("permission");

      mocks.requireTenantContext.mockResolvedValueOnce(ctx);
      const updateRes = await updateSocialAccountAction(
        {},
        makeForm({ accountId: "acc_1", displayName: "New", handle: "@new" }),
      );
      expect(updateRes.message).toContain("permission");

      mocks.requireTenantContext.mockResolvedValueOnce(ctx);
      const toggleRes = await toggleSocialAccountStatusAction(
        makeForm({ accountId: "acc_1", status: "DISABLED" }),
      );
      expect(toggleRes.message).toContain("permission");

      mocks.requireTenantContext.mockResolvedValueOnce(ctx);
      const deleteRes = await deleteSocialAccountAction(makeForm({ accountId: "acc_1" }));
      expect(deleteRes.message).toContain("permission");
    }

    expect(mocks.createDemoSocialAccount).not.toHaveBeenCalled();
    expect(mocks.updateSocialAccount).not.toHaveBeenCalled();
    expect(mocks.setSocialAccountStatus).not.toHaveBeenCalled();
    expect(mocks.deleteSocialAccount).not.toHaveBeenCalled();
  });

  it("allows OWNER and ADMIN to create accounts and ignores client-supplied organizationId", async () => {
    mocks.requireTenantContext.mockResolvedValueOnce(OWNER_CTX);
    mocks.createDemoSocialAccount.mockResolvedValueOnce({ id: "acc_1" });
    const ownerRes = await createDemoSocialAccountAction(
      {},
      makeForm({
        platform: "INSTAGRAM",
        displayName: "Acme Studio",
        handle: "@acmestudio",
        organizationId: "org_forged",
      }),
    );
    expect(ownerRes).toEqual({ ok: true });
    expect(mocks.createDemoSocialAccount).toHaveBeenCalledWith(
      expect.anything(),
      OWNER_CTX,
      { platform: "INSTAGRAM", displayName: "Acme Studio", handle: "acmestudio" },
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/accounts");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/dashboard");

    mocks.requireTenantContext.mockResolvedValueOnce(ADMIN_CTX);
    mocks.createDemoSocialAccount.mockResolvedValueOnce({ id: "acc_2" });
    const adminRes = await createDemoSocialAccountAction(
      {},
      makeForm({ platform: "YOUTUBE", displayName: "Acme Channel", handle: "acmechannel" }),
    );
    expect(adminRes).toEqual({ ok: true });
  });

  it("returns field errors on invalid input and safe messages on domain errors", async () => {
    mocks.requireTenantContext.mockResolvedValueOnce(OWNER_CTX);
    const invalidRes = await createDemoSocialAccountAction(
      {},
      makeForm({ platform: "TIKTOK", displayName: "A", handle: "x" }),
    );
    expect(invalidRes.fieldErrors?.platform).toBeDefined();
    expect(invalidRes.fieldErrors?.displayName).toBeDefined();
    expect(invalidRes.fieldErrors?.handle).toBeDefined();

    mocks.requireTenantContext.mockResolvedValueOnce(OWNER_CTX);
    mocks.createDemoSocialAccount.mockRejectedValueOnce(new DemoModeDisabledError());
    expect(
      (
        await createDemoSocialAccountAction(
          {},
          makeForm({ platform: "X", displayName: "Acme X", handle: "acmex" }),
        )
      ).message,
    ).toContain("Demo Mode is disabled");

    mocks.requireTenantContext.mockResolvedValueOnce(OWNER_CTX);
    mocks.createDemoSocialAccount.mockRejectedValueOnce(new DuplicateSocialAccountError());
    expect(
      (
        await createDemoSocialAccountAction(
          {},
          makeForm({ platform: "X", displayName: "Acme X", handle: "acmex" }),
        )
      ).message,
    ).toContain("already exists");

    mocks.requireTenantContext.mockResolvedValueOnce(OWNER_CTX);
    mocks.deleteSocialAccount.mockRejectedValueOnce(new SocialAccountInUseError());
    expect((await deleteSocialAccountAction(makeForm({ accountId: "acc_1" }))).message).toContain(
      "Deactivate it instead",
    );

    mocks.requireTenantContext.mockRejectedValueOnce(new TenantNotFoundError("Workspace"));
    expect(
      (
        await createDemoSocialAccountAction(
          {},
          makeForm({ platform: "X", displayName: "Acme X", handle: "acmex" }),
        )
      ).message,
    ).toContain("workspace");
  });
});
