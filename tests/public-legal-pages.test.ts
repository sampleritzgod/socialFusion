import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/auth/actions", () => ({
  googleSignInAction: vi.fn(),
}));

import DataDeletionPage, { metadata as dataDeletionMetadata } from "@/app/data-deletion/page";
import Home, { metadata as homeMetadata } from "@/app/page";
import PrivacyPage, { metadata as privacyMetadata } from "@/app/privacy/page";
import TermsPage, { metadata as termsMetadata } from "@/app/terms/page";
import { siteConfig } from "@/config/site";
import { GoogleSignInButton } from "@/features/auth/google-sign-in-button";
import { config as proxyConfig } from "@/proxy";

describe("public legal pages, canonical metadata, and Google disclosure", () => {
  it("uses confirmed canonical business details without invented legal entities", () => {
    expect(siteConfig.name).toBe("SocialFusion");
    expect(siteConfig.url).toBe("https://socialfusion.in");
    expect(siteConfig.operatorName).toBe("Abhay Maheta");
    expect(siteConfig.operatorRole).toBe("individual operator");
    expect(siteConfig.contactEmail).toBe("contact@socialfusion.in");
    expect(siteConfig.legalEffectiveDate).toBe("December 30, 2026");
  });

  it("keeps homepage and all three legal routes public and outside the auth proxy matcher", () => {
    const publicRoutes = ["/", "/privacy", "/terms", "/data-deletion"];
    for (const route of publicRoutes) {
      expect(proxyConfig.matcher.some((pattern) => pattern.startsWith(`${route}/`) || pattern === route)).toBe(false);
    }
    expect(homeMetadata.alternates?.canonical).toBe("/");
    expect(privacyMetadata.alternates?.canonical).toBe("/privacy");
    expect(termsMetadata.alternates?.canonical).toBe("/terms");
    expect(dataDeletionMetadata.alternates?.canonical).toBe("/data-deletion");
  });

  it("renders Privacy Policy without draft warnings or placeholders and includes required Google & security disclosures", () => {
    const html = renderToStaticMarkup(React.createElement(PrivacyPage));
    expect(html).not.toContain("Draft for review");
    expect(html).not.toMatch(/\[ADD |\[DOCUMENT /);
    expect(html).toContain("Abhay Maheta");
    expect(html).toContain("individual operator");
    expect(html).toContain("December 30, 2026");
    expect(html).toContain("https://socialfusion.in");
    expect(html).toContain("mailto:contact@socialfusion.in");
    expect(html).toContain("openid");
    expect(html).toContain("email");
    expect(html).toContain("profile");
    expect(html).toContain("User");
    expect(html).toContain("AuthAccount");
    expect(html).toContain("Gmail");
    expect(html).toContain("Google Drive");
    expect(html).toContain("Google Calendar");
    expect(html).toContain("not</strong> sold");
    expect(html).toContain("advertising");
    expect(html).toContain("AI providers");
    expect(html).toContain("bcrypt");
    expect(html).toContain("AES-256-GCM");
    expect(html).toContain("absolute security");
    expect(html).toContain("unavailable");
  });

  it("renders Terms of Service and Data Deletion without draft warnings or placeholders", () => {
    const termsHtml = renderToStaticMarkup(React.createElement(TermsPage));
    const deletionHtml = renderToStaticMarkup(React.createElement(DataDeletionPage));

    for (const html of [termsHtml, deletionHtml]) {
      expect(html).not.toContain("Draft for review");
      expect(html).not.toMatch(/\[ADD |\[DOCUMENT /);
      expect(html).toContain("Abhay Maheta");
      expect(html).toContain("December 30, 2026");
      expect(html).toContain("https://socialfusion.in");
      expect(html).toContain("mailto:contact@socialfusion.in");
    }
    expect(termsHtml).toContain("Content ownership");
    expect(termsHtml).toContain("Acceptable use");
    expect(termsHtml).toContain("Suspension and termination");
    expect(deletionHtml).toContain("Self-service account and workspace deletion is currently unavailable");
    expect(deletionHtml).toContain("Data Deletion Request");
  });

  it("keeps homepage footer links to Privacy, Terms, and Data deletion", () => {
    const homeHtml = renderToStaticMarkup(React.createElement(Home));
    expect(homeHtml).toContain('href="/privacy"');
    expect(homeHtml).toContain('href="/terms"');
    expect(homeHtml).toContain('href="/data-deletion"');
  });

  it("renders the exact Google privacy disclosure linking to /privacy when configured", () => {
    const html = renderToStaticMarkup(
      React.createElement(GoogleSignInButton, {
        configured: true,
        label: "Continue with Google",
      }),
    );
    expect(html).toContain(
      "When you continue with Google, SocialFusion receives your basic Google profile information (name, email and account identifier) to create or sign in to your account. SocialFusion does not access your Gmail, Google Drive, or Google Calendar. See our ",
    );
    expect(html).toContain('href="/privacy"');
    expect(html).toContain(">Privacy Policy</a>");
  });
});
