import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userCreate: vi.fn(),
  orgFindUnique: vi.fn(),
  orgCreate: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/lib/db", () => {
  const tx = {
    user: { create: state.userCreate },
    organization: { findUnique: state.orgFindUnique, create: state.orgCreate },
  };
  state.transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
  return { getDb: () => ({ user: { findUnique: state.userFindUnique }, $transaction: state.transaction }) };
});

import { EmailTakenError, registerUser } from "@/services/auth/register";

const input = { name: "Ada Lovelace", email: "ada@example.com", password: "correct-horse-battery" };

beforeEach(() => {
  vi.clearAllMocks();
  state.orgFindUnique.mockResolvedValue(null);
});

describe("registerUser", () => {
  it("rejects an already-registered email", async () => {
    state.userFindUnique.mockResolvedValue({ id: "u1" });
    await expect(registerUser(input)).rejects.toBeInstanceOf(EmailTakenError);
    expect(state.transaction).not.toHaveBeenCalled();
  });

  it("creates the user with a hashed password and an owned workspace", async () => {
    state.userFindUnique.mockResolvedValue(null);
    state.userCreate.mockResolvedValue({ id: "u1" });
    state.orgCreate.mockResolvedValue({ id: "o1", name: "x", slug: "x" });

    const result = await registerUser(input);

    expect(result).toEqual({ userId: "u1", organizationId: "o1" });
    const userData = state.userCreate.mock.calls[0][0].data;
    expect(userData.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(userData.passwordHash).not.toContain(input.password);
    expect(state.orgCreate.mock.calls[0][0].data.members.create.role).toBe("OWNER");
  });

  it("normalizes email and name when called directly", async () => {
    state.userFindUnique.mockResolvedValue(null);
    state.userCreate.mockResolvedValue({ id: "u2" });
    state.orgCreate.mockResolvedValue({ id: "o2", name: "x", slug: "x" });

    await registerUser({ name: "  Ada Lovelace  ", email: "  ADA@Example.COM ", password: "correct-horse-battery" });

    expect(state.userFindUnique).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      select: { id: true },
    });
    expect(state.userCreate.mock.calls[0][0].data.email).toBe("ada@example.com");
    expect(state.userCreate.mock.calls[0][0].data.name).toBe("Ada Lovelace");
    expect(state.orgCreate.mock.calls[0][0].data.name).toBe("Ada Lovelace's workspace");
  });

  it("maps a unique-constraint race on email to EmailTakenError", async () => {
    state.userFindUnique.mockResolvedValue(null);
    state.transaction.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" }));
    await expect(registerUser(input)).rejects.toBeInstanceOf(EmailTakenError);
  });

  it("does not misclassify a slug P2002 collision as EmailTakenError", async () => {
    state.userFindUnique.mockResolvedValue(null);
    const slugCollision = Object.assign(new Error("slug dup"), {
      code: "P2002",
      meta: { target: ["slug"] },
    });
    state.transaction.mockRejectedValueOnce(slugCollision);
    await expect(registerUser(input)).rejects.toBe(slugCollision);
  });

  it("does not misclassify a Prisma 7 adapter slug constraint error as EmailTakenError", async () => {
    state.userFindUnique.mockResolvedValue(null);
    const slugCollision = Object.assign(new Error("slug dup"), {
      code: "P2002",
      meta: { driverAdapterError: { cause: { constraint: { fields: ["slug"] } } } },
    });
    state.transaction.mockRejectedValueOnce(slugCollision);
    await expect(registerUser(input)).rejects.toBe(slugCollision);
  });

  it("propagates transaction failures without returning a partial result", async () => {
    state.userFindUnique.mockResolvedValue(null);
    state.userCreate.mockResolvedValue({ id: "u3" });
    const boom = new Error("org insert failed");
    state.orgCreate.mockRejectedValueOnce(boom);
    await expect(registerUser(input)).rejects.toBe(boom);
  });
});
