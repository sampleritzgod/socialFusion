import { describe, expect, it } from "vitest";
import { can, permissions } from "@/lib/permissions";

describe("role permissions", () => {
  it("owner can do everything", () => {
    for (const p of permissions) expect(can("OWNER", p)).toBe(true);
  });

  it("admin cannot update or delete the organization", () => {
    expect(can("ADMIN", "org:update")).toBe(false);
    expect(can("ADMIN", "member:manage")).toBe(true);
    expect(can("ADMIN", "post:approve")).toBe(true);
    expect(can("ADMIN", "post:publish")).toBe(true);
    expect(can("ADMIN", "post:manage")).toBe(true);
    expect(can("ADMIN", "media:write")).toBe(true);
    expect(can("ADMIN", "media:manage")).toBe(true);
    expect(can("ADMIN", "brand_voice:manage")).toBe(true);
  });

  it("editor can write content and upload media but not approve, publish, delete media/posts, or manage", () => {
    expect(can("EDITOR", "post:write")).toBe(true);
    expect(can("EDITOR", "post:manage")).toBe(false);
    expect(can("EDITOR", "media:write")).toBe(true);
    expect(can("EDITOR", "media:manage")).toBe(false);
    expect(can("EDITOR", "brand_voice:manage")).toBe(false);
    expect(can("EDITOR", "post:approve")).toBe(false);
    expect(can("EDITOR", "post:publish")).toBe(false);
    expect(can("EDITOR", "account:manage")).toBe(false);
    expect(can("EDITOR", "member:manage")).toBe(false);
  });

  it("viewer is read-only", () => {
    expect(can("VIEWER", "read")).toBe(true);
    for (const p of permissions.filter((x) => x !== "read")) expect(can("VIEWER", p)).toBe(false);
  });
});
