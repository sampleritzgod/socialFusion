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

  it("maps a unique-constraint race to EmailTakenError", async () => {
    state.userFindUnique.mockResolvedValue(null);
    state.transaction.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" }));
    await expect(registerUser(input)).rejects.toBeInstanceOf(EmailTakenError);
  });
});
