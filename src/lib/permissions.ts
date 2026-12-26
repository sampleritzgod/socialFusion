    import type { OrgRole } from "@/generated/prisma/enums";

/**
 * Single source of truth for role-based access. Server code must call
 * `can()` — hiding UI elements is cosmetic only.
 */
export const permissions = [
  "org:update",
  "member:manage",
  "account:manage",
  "post:write",
  "post:manage",
  "post:approve",
  "post:publish",
  "media:write",
  "media:manage",
  "brand_voice:manage",
  "read",
] as const;

export type Permission = (typeof permissions)[number];

const matrix: Record<OrgRole, readonly Permission[]> = {
  OWNER: permissions,
  ADMIN: [
    "member:manage",
    "account:manage",
    "post:write",
    "post:manage",
    "post:approve",
    "post:publish",
    "media:write",
    "media:manage",
    "brand_voice:manage",
    "read",
  ],
  EDITOR: ["post:write", "media:write", "read"],
  VIEWER: ["read"],
};

export function can(role: OrgRole, permission: Permission): boolean {
  return matrix[role].includes(permission);
}
