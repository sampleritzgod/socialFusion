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
