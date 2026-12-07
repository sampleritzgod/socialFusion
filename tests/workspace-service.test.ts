import { describe, expect, it, vi } from "vitest";
import {
  createOrganizationWithOwner,
  getMembershipRole,
  pickActiveMembership,
} from "@/services/workspace/workspace-service";
import type { PrismaClient } from "@/generated/prisma/client";

// Minimal fake: the services only need these delegates. Cast is confined to tests.
function fakeDb(overrides: Record<string, unknown>) {
  return overrides as unknown as PrismaClient;
}

describe("getMembershipRole (tenant gate)", () => {
  it("returns null for users who are not members", async () => {
    const findUnique = vi.fn().mockResolvedValue(null);
    const db = fakeDb({ organizationMember: { findUnique } });
    expect(await getMembershipRole(db, "user-a", "org-of-b")).toBeNull();
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId_userId: { organizationId: "org-of-b", userId: "user-a" } } }),
    );
  });

  it("returns the role for members", async () => {
    const db = fakeDb({ organizationMember: { findUnique: vi.fn().mockResolvedValue({ role: "EDITOR" }) } });
    expect(await getMembershipRole(db, "u", "o")).toBe("EDITOR");
  });
});

describe("pickActiveMembership", () => {
  const m = [{ organization: { id: "a" } }, { organization: { id: "b" } }];
  it("honours a valid preference", () => expect(pickActiveMembership(m, "b")).toBe(m[1]));
  it("ignores a preference for an org the user isn't in", () => expect(pickActiveMembership(m, "zzz")).toBe(m[0]));
  it("returns null with no memberships", () => expect(pickActiveMembership([], "a")).toBeNull());
});

describe("createOrganizationWithOwner", () => {
  it("retries with a suffix when the slug is taken and makes the user OWNER", async () => {
    const findUnique = vi
      .fn()
      .mockResolvedValueOnce({ id: "existing" })
      .mockResolvedValueOnce(null);
    const create = vi.fn().mockResolvedValue({ id: "org1", name: "Acme", slug: "acme-xxxxx" });
    const db = fakeDb({ organization: { findUnique, create } });

    await createOrganizationWithOwner(db, "user1", "Acme");

    const data = create.mock.calls[0][0].data;
    expect(data.slug).toMatch(/^acme-[a-z0-9]{5}$/);
    expect(data.members.create).toEqual({ userId: "user1", role: "OWNER" });
  });
});
