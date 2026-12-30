import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/public/public-shell";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: "Data Deletion",
  description:
    "How to disconnect social accounts, revoke Google sign-in access, and submit a manual data or account deletion request for SocialFusion.",
  alternates: { canonical: "/data-deletion" },
};

export default function DataDeletionPage() {
  return (
    <LegalPage
      title="Data Deletion Instructions"
      description="Self-service account and workspace deletion is currently unavailable in SocialFusion. This page explains the controls available today and how to request manual deletion."
    >
      <section>
        <h2 className="text-lg font-semibold text-foreground">1. Immediate self-service controls</h2>
        <p className="mt-2">
          While full self-service account deletion is not yet available, you can take the following
          actions directly at any time:
        </p>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>
            <strong className="font-semibold text-foreground">Disconnect a social account:</strong>{" "}
            inside {siteConfig.name} (under Channels / connected accounts), disconnecting a
            Facebook Page or Instagram Professional account immediately clears the stored encrypted
            OAuth tokens for that account. Disconnecting does not delete your {siteConfig.name}{" "}
            user account, workspace, posts, or media.
          </li>
          <li>
            <strong className="font-semibold text-foreground">Revoke Google sign-in access:</strong>{" "}
            you can remove {siteConfig.name} from the third-party apps list in your Google Account
            security settings at any time to prevent future Google sign-ins.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">2. Request manual account or data deletion</h2>
        <p className="mt-2">
          To request deletion of your {siteConfig.name} user account, Google sign-in link,
          workspace, or stored content, send an email to{" "}
          <a
            href={`mailto:${siteConfig.contactEmail}`}
            className="font-medium text-primary hover:underline dark:text-[#5EBE97]"
          >
            {siteConfig.contactEmail}
          </a>{" "}
          with the subject line <code>Data Deletion Request</code>.
        </p>
        <ol className="mt-3 list-decimal space-y-2 pl-5">
          <li>
            Send the email from the email address registered on your {siteConfig.name} account
            whenever possible so we can verify ownership.
          </li>
          <li>
            Include the registered email address, the name of any affected workspace, and whether
            you are requesting deletion of your personal user account, specific connected social
            account data, or an entire workspace.
          </li>
          <li>
            If you are an <code>OWNER</code> of a shared workspace with other members, we will
            confirm how workspace ownership and other members&apos; data should be handled before
            removing shared records.
          </li>
          <li>
            After verifying your identity and scope, we will carry out the manual deletion and
            reply to confirm what has been deleted.
          </li>
        </ol>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">3. Scope of stored records</h2>
        <p className="mt-2">
          Depending on your request, deletion review covers the relevant records maintained by{" "}
          {siteConfig.name}:
        </p>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>User authentication and profile records (<code>User</code> and <code>AuthAccount</code>).</li>
          <li>Workspace records and memberships (<code>Organization</code> and <code>OrganizationMember</code>).</li>
          <li>Connected social account metadata and any remaining encrypted OAuth tokens.</li>
          <li>Drafts, post targets, approval history, and publishing attempt logs.</li>
          <li>Uploaded media records, adapted derivatives, and associated stored media files.</li>
          <li>Workspace Brand Voice profiles and metadata-only AI usage/quota records.</li>
        </ul>
        <p className="mt-3">
          Posts already published to an external social platform (such as Facebook or Instagram)
          remain on that platform and must be removed directly through that platform&apos;s own
          controls.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">4. Timing and questions</h2>
        <p className="mt-2">
          We do not state a fixed deletion turnaround deadline or backup-retention period here. We
          will acknowledge your request and confirm status through{" "}
          <a
            href={`mailto:${siteConfig.contactEmail}`}
            className="font-medium text-primary hover:underline dark:text-[#5EBE97]"
          >
            {siteConfig.contactEmail}
          </a>
          . For more information about how {siteConfig.name} handles data, see our{" "}
          <Link
            href="/privacy"
            className="font-medium text-primary hover:underline dark:text-[#5EBE97]"
          >
            Privacy Policy
          </Link>
          .
        </p>
      </section>
    </LegalPage>
  );
}
