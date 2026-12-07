import { describe, expect, it } from "vitest";
import { burnPasswordCheck, hashPassword, verifyPassword } from "@/services/auth/password";

describe("password hashing", () => {
  it("verifies the right password and rejects the wrong one", async () => {
    const hash = await hashPassword("a-long-passphrase");
    expect(hash).not.toContain("a-long-passphrase");
    expect(await verifyPassword("a-long-passphrase", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });

  it("burnPasswordCheck always returns false", async () => {
    expect(await burnPasswordCheck("anything")).toBe(false);
  });
});
