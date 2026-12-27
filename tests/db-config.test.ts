import { describe, expect, it } from "vitest";
import { SocialAccountStatus } from "@/generated/prisma/enums";
import {
  normalizeDatabaseUrl,
  selectRuntimeDatabaseUrl,
} from "@/lib/db";
import { summarizeConnectedSocialAccounts } from "@/services/social-accounts/social-account-service";

describe("normalizeDatabaseUrl", () => {
  it("rewrites prefer, require, and verify-ca to verify-full while preserving other query params", () => {
    for (const mode of ["prefer", "require", "verify-ca", "REQUIRE"]) {
      const normalized = normalizeDatabaseUrl(
        `postgresql://user:pass@ep-example.neon.tech/neondb?sslmode=${mode}&channel_binding=require`,
      );
      const parsed = new URL(normalized);
      expect(parsed.searchParams.get("sslmode")).toBe("verify-full");
      expect(parsed.searchParams.get("channel_binding")).toBe("require");
    }
  });

  it("preserves explicit verify-full, disable, uselibpqcompat, and local URLs without sslmode", () => {
    const verifyFull = "postgresql://user:pass@host/db?sslmode=verify-full&channel_binding=require";
    expect(normalizeDatabaseUrl(verifyFull)).toBe(verifyFull);

    const disabled = "postgresql://user:pass@localhost:5432/socialfusion?sslmode=disable";
    expect(normalizeDatabaseUrl(disabled)).toBe(disabled);

    const compat = "postgresql://user:pass@host/db?uselibpqcompat=true&sslmode=require";
    expect(normalizeDatabaseUrl(compat)).toBe(compat);

    const local = "postgresql://user:pass@localhost:5432/socialfusion_test?schema=public";
    expect(normalizeDatabaseUrl(local)).toBe(local);
  });

  it("returns invalid URLs unchanged", () => {
    expect(normalizeDatabaseUrl("not-a-valid-url")).toBe("not-a-valid-url");
  });
});

describe("selectRuntimeDatabaseUrl", () => {
  it("prefers the pooled URL for serverless runtime traffic", () => {
    expect(
      selectRuntimeDatabaseUrl(
        "postgresql://user:pass@db.prisma.io:5432/postgres?sslmode=require",
        "postgresql://user:pass@pooled.db.prisma.io:5432/postgres?sslmode=require",
      ),
    ).toContain("@pooled.db.prisma.io");
  });

  it("falls back to the direct URL when no pooled URL is configured", () => {
    const direct =
      "postgresql://user:pass@db.prisma.io:5432/postgres?sslmode=require";
    expect(selectRuntimeDatabaseUrl(direct)).toBe(direct);
    expect(selectRuntimeDatabaseUrl(direct, "  ")).toBe(direct);
  });
});

describe("summarizeConnectedSocialAccounts", () => {
  it("counts active verified, reauth-required, and disconnected accounts accurately", () => {
    const now = new Date();
    expect(
      summarizeConnectedSocialAccounts([
        { status: SocialAccountStatus.ACTIVE, lastVerifiedAt: now },
        { status: SocialAccountStatus.ACTIVE, lastVerifiedAt: null },
        { status: SocialAccountStatus.REAUTH_REQUIRED, lastVerifiedAt: now },
        { status: SocialAccountStatus.REVOKED, lastVerifiedAt: null },
        { status: SocialAccountStatus.DISABLED, lastVerifiedAt: now },
      ]),
    ).toEqual({
      connected: 1,
      reauthRequired: 1,
      disconnected: 2,
    });
  });

  it("returns zeros for an empty list", () => {
    expect(summarizeConnectedSocialAccounts([])).toEqual({
      connected: 0,
      reauthRequired: 0,
      disconnected: 0,
    });
  });
});
