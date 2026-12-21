import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindUnique: vi.fn(),
  memberFindMany: vi.fn(),
  memberFindUnique: vi.fn(),
  cookieGet: vi.fn(),
  cookieSet: vi.fn(),
  cookieDelete: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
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

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

vi.mock("@/auth", () => ({
  auth: mocks.auth,
}));

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    user: { findUnique: mocks.userFindUnique },
    organizationMember: { findMany: mocks.memberFindMany, findUnique: mocks.memberFindUnique },
  }),
}));

import {
  ACTIVE_ORG_COOKIE,
  getOrgContext,
  requireOrganizationAccess,
  requireOrgPermission,
  requireTenantContext,
} from "@/lib/dal";
import {
  assertAffectedCount,
  assertTenantRecord,
  parseOrgPreferenceCookie,
  scopeByOrg,
  scopeRecordByOrg,
  TenantForbiddenError,
  TenantNotFoundError,
} from "@/lib/tenant";
import { switchWorkspaceAction } from "@/features/workspace/actions";

const USER_A = { id: "user-a", email: "a@example.com", name: "User A", image: null };
const ORG_A = { role: "OWNER" as const, organization: { id: "org_a", name: "Org A", slug: "org-a" } };
const ORG_B = { role: "VIEWER" as const, organization: { id: "org_b", name: "Org B", slug: "org-b" } };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("tenant helpers", () => {
  it("parseOrgPreferenceCookie accepts valid IDs and rejects malformed input", () => {
    expect(parseOrgPreferenceCookie("cm4abc123_def-456")).toBe("cm4abc123_def-456");
    expect(parseOrgPreferenceCookie("  org_a  ")).toBe("org_a");
    expect(parseOrgPreferenceCookie(undefined)).toBeUndefined();
    expect(parseOrgPreferenceCookie("")).toBeUndefined();
    expect(parseOrgPreferenceCookie("   ")).toBeUndefined();
    expect(parseOrgPreferenceCookie("../org-b")).toBeUndefined();
    expect(parseOrgPreferenceCookie("org b; DROP TABLE")).toBeUndefined();
    expect(parseOrgPreferenceCookie("x".repeat(65))).toBeUndefined();
  });

  it("scopeByOrg always overrides caller-supplied organizationId", () => {
    const forgedWhere = { status: "DRAFT", organizationId: "org_b" };
    expect(scopeByOrg({ organizationId: "org_a" }, forgedWhere)).toEqual({
      status: "DRAFT",
      organizationId: "org_a",
    });
    expect(scopeByOrg({ organizationId: "org_a" })).toEqual({ organizationId: "org_a" });
  });

  it("scopeRecordByOrg includes both id and organizationId", () => {
    expect(scopeRecordByOrg({ organizationId: "org_a" }, "post_1")).toEqual({
      id: "post_1",
      organizationId: "org_a",
    });
  });

  it("assertTenantRecord and assertAffectedCount throw TenantNotFoundError", () => {
    expect(() => assertTenantRecord(null, "Post")).toThrow(TenantNotFoundError);
    expect(() => assertTenantRecord(undefined, "Post")).toThrow(TenantNotFoundError);
    expect(assertTenantRecord({ id: "p1" }, "Post")).toEqual({ id: "p1" });

    expect(() => assertAffectedCount({ count: 0 }, "Post")).toThrow(TenantNotFoundError);
    expect(() => assertAffectedCount({ count: 1 }, "Post")).not.toThrow();
  });
});

describe("DAL tenant context", () => {
  it("redirects unauthenticated callers for getOrgContext, requireTenantContext, and requireOrganizationAccess", async () => {
    mocks.auth.mockResolvedValue(null);
    await expect(getOrgContext()).rejects.toThrow("NEXT_REDIRECT:/login");
    await expect(requireTenantContext()).rejects.toThrow("NEXT_REDIRECT:/login");
    await expect(requireOrganizationAccess("org_a")).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(mocks.memberFindMany).not.toHaveBeenCalled();
    expect(mocks.memberFindUnique).not.toHaveBeenCalled();
  });

  it("falls back safely when sf_active_org cookie references a foreign or invalid organization", async () => {
    mocks.auth.mockResolvedValue({ user: { id: USER_A.id } });
    mocks.userFindUnique.mockResolvedValue(USER_A);
    mocks.memberFindMany.mockResolvedValue([ORG_A]);

    mocks.cookieGet.mockReturnValueOnce({ value: "org_b" });
    expect((await getOrgContext()).active?.organization.id).toBe("org_a");

    mocks.cookieGet.mockReturnValueOnce({ value: "../invalid;cookie" });
    expect((await getOrgContext()).active?.organization.id).toBe("org_a");
  });

  it("requireTenantContext throws TenantNotFoundError when user has no memberships", async () => {
    mocks.auth.mockResolvedValue({ user: { id: USER_A.id } });
    mocks.userFindUnique.mockResolvedValue(USER_A);
    mocks.memberFindMany.mockResolvedValue([]);
    mocks.cookieGet.mockReturnValue(undefined);

    await expect(requireTenantContext()).rejects.toBeInstanceOf(TenantNotFoundError);
  });

  it("requireOrganizationAccess returns TenantNotFoundError for invalid ID or non-member org", async () => {
    mocks.auth.mockResolvedValue({ user: { id: USER_A.id } });
    mocks.userFindUnique.mockResolvedValue(USER_A);

    await expect(requireOrganizationAccess("../bad")).rejects.toBeInstanceOf(TenantNotFoundError);
    expect(mocks.memberFindUnique).not.toHaveBeenCalled();

    mocks.memberFindUnique.mockResolvedValueOnce(null);
    await expect(requireOrganizationAccess("org_b")).rejects.toBeInstanceOf(TenantNotFoundError);
  });

  it("requireOrganizationAccess enforces role permissions", async () => {
    mocks.auth.mockResolvedValue({ user: { id: USER_A.id } });
    mocks.userFindUnique.mockResolvedValue(USER_A);

    mocks.memberFindUnique.mockResolvedValueOnce({ role: "VIEWER" });
    await expect(requireOrganizationAccess("org_b", "post:write")).rejects.toBeInstanceOf(TenantForbiddenError);

    mocks.memberFindUnique.mockResolvedValueOnce({ role: "EDITOR" });
    await expect(requireOrganizationAccess("org_a", "post:write")).resolves.toMatchObject({
      userId: USER_A.id,
      organizationId: "org_a",
      role: "EDITOR",
    });
  });

  it("requireOrgPermission throws TenantForbiddenError on insufficient role", async () => {
    mocks.auth.mockResolvedValue({ user: { id: USER_A.id } });
    mocks.userFindUnique.mockResolvedValue(USER_A);
    mocks.memberFindMany.mockResolvedValue([ORG_B]);
    mocks.cookieGet.mockReturnValue({ value: "org_b" });

    await expect(requireOrgPermission("post:write")).rejects.toBeInstanceOf(TenantForbiddenError);

    mocks.memberFindMany.mockResolvedValueOnce([{ role: "ADMIN", organization: ORG_A.organization }]);
    mocks.cookieGet.mockReturnValueOnce({ value: "org_a" });
    await expect(requireOrgPermission("org:update")).rejects.toBeInstanceOf(TenantForbiddenError);
  });
});

describe("switchWorkspaceAction", () => {
  it("rejects malformed organizationId without querying the database", async () => {
    mocks.auth.mockResolvedValue({ user: { id: USER_A.id } });
    mocks.userFindUnique.mockResolvedValue(USER_A);

    const fd = new FormData();
    fd.set("organizationId", "../org_b");
    await switchWorkspaceAction(fd);

    expect(mocks.memberFindUnique).not.toHaveBeenCalled();
    expect(mocks.cookieSet).not.toHaveBeenCalled();
  });

  it("ignores unauthorized organizationId without updating the cookie", async () => {
    mocks.auth.mockResolvedValue({ user: { id: USER_A.id } });
    mocks.userFindUnique.mockResolvedValue(USER_A);
    mocks.memberFindUnique.mockResolvedValueOnce(null);

    const fd = new FormData();
    fd.set("organizationId", "org_b");
    await switchWorkspaceAction(fd);

    expect(mocks.cookieSet).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("sets sf_active_org cookie only for verified memberships", async () => {
    mocks.auth.mockResolvedValue({ user: { id: USER_A.id } });
    mocks.userFindUnique.mockResolvedValue(USER_A);
    mocks.memberFindUnique.mockResolvedValueOnce({ role: "VIEWER" });

    const fd = new FormData();
    fd.set("organizationId", "org_b");
    await switchWorkspaceAction(fd);

    expect(mocks.cookieSet).toHaveBeenCalledWith(
      ACTIVE_ORG_COOKIE,
      "org_b",
      expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/" }),
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/dashboard");
  });
});
