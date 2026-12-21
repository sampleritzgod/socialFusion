import { describe, expect, it } from "vitest";
import { loginSchema, registerSchema } from "@/schemas/auth";
import { createWorkspaceSchema } from "@/schemas/workspace";
import { slugify, withSuffix } from "@/services/workspace/slug";

describe("auth schemas", () => {
  it("normalises email casing and whitespace", () => {
    const r = loginSchema.parse({ email: "  Ada@Example.COM ", password: "x" });
    expect(r.email).toBe("ada@example.com");
  });

  it("rejects short passwords on register but not on login", () => {
    expect(registerSchema.safeParse({ name: "Ada", email: "a@b.co", password: "short" }).success).toBe(false);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "short" }).success).toBe(true);
  });

  it("rejects invalid email", () => {
    expect(registerSchema.safeParse({ name: "Ada", email: "nope", password: "longenough1" }).success).toBe(false);
  });

  it("rejects missing required fields on register", () => {
    expect(registerSchema.safeParse({ email: "a@b.co", password: "longenough1" }).success).toBe(false);
    expect(registerSchema.safeParse({ name: "Ada", password: "longenough1" }).success).toBe(false);
    expect(registerSchema.safeParse({ name: "Ada", email: "a@b.co" }).success).toBe(false);
    expect(registerSchema.safeParse({ name: "   ", email: "", password: "" }).success).toBe(false);
  });

  it("enforces password bounds on register (10..128 chars)", () => {
    expect(registerSchema.safeParse({ name: "Ada", email: "a@b.co", password: "123456789" }).success).toBe(false);
    expect(registerSchema.safeParse({ name: "Ada", email: "a@b.co", password: "1234567890" }).success).toBe(true);
    expect(registerSchema.safeParse({ name: "Ada", email: "a@b.co", password: "x".repeat(129) }).success).toBe(false);
  });

  it("trims name and normalizes email on valid registration", () => {
    const parsed = registerSchema.parse({
      name: "  Ada Lovelace  ",
      email: "  ADA@Example.COM  ",
      password: "correct-horse-battery",
    });
    expect(parsed).toEqual({
      name: "Ada Lovelace",
      email: "ada@example.com",
      password: "correct-horse-battery",
    });
  });
});

describe("workspace schema", () => {
  it("trims and bounds the name", () => {
    expect(createWorkspaceSchema.parse({ name: "  Acme  " }).name).toBe("Acme");
    expect(createWorkspaceSchema.safeParse({ name: "A" }).success).toBe(false);
    expect(createWorkspaceSchema.safeParse({ name: "x".repeat(61) }).success).toBe(false);
  });
});

describe("slugify", () => {
  it("produces url-safe slugs", () => {
    expect(slugify("Ada's Workspace!")).toBe("ada-s-workspace");
    expect(slugify("Café Déjà Vu")).toBe("cafe-deja-vu");
  });
  it("falls back when nothing usable remains", () => {
    expect(slugify("!!!")).toBe("workspace");
  });
  it("adds a 5-char suffix", () => {
    expect(withSuffix("acme", () => 0.5)).toMatch(/^acme-[a-z0-9]{5}$/);
  });
});
