import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/public/public-shell";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How SocialFusion collects, uses, stores, protects, and deletes account, Google sign-in, workspace, social platform, and content data.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      description="This Privacy Policy explains what information SocialFusion collects, how it is used and protected, and how you can manage or request deletion of your data."
    >
      <section>
        <h2 className="text-lg font-semibold text-foreground">1. Who operates SocialFusion</h2>
        <p className="mt-2">
          {siteConfig.name} ({siteConfig.url}) is operated by {siteConfig.operatorName}, an{" "}
          {siteConfig.operatorRole}. For privacy questions, access inquiries, or data deletion
          requests, contact{" "}
          <a
            href={`mailto:${siteConfig.contactEmail}`}
            className="font-medium text-primary hover:underline dark:text-[#5EBE97]"
          >
            {siteConfig.contactEmail}
          </a>
          .
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">2. Information SocialFusion collects</h2>
        <p className="mt-2">
          We collect only the information needed to operate {siteConfig.name} and deliver the
          features you choose to use:
        </p>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>
            <strong className="font-semibold text-foreground">Account data:</strong> name, email
            address (normalized to lowercase), password hash (for email/password accounts only),
            authentication identifiers (internal user ID and linked provider account ID), email
            verification status and timestamp, and profile image URL where available.
          </li>
          <li>
            <strong className="font-semibold text-foreground">Workspace data:</strong> organization
            name and slug, workspace memberships, assigned roles (<code>OWNER</code>,{" "}
            <code>ADMIN</code>, <code>EDITOR</code>, <code>VIEWER</code>), and workspace activity
            such as editorial planning, approval requests and decisions, and publishing records.
          </li>
          <li>
            <strong className="font-semibold text-foreground">Social platform data:</strong> when
            you connect a social channel, we store the platform account identifier, display name,
            handle, avatar URL, account type, connection status, requested and granted permissions
            (scopes), Page capability metadata (such as Facebook Page tasks), token expiration
            metadata, verification timestamps, sanitized error details, and encrypted OAuth tokens.
          </li>
          <li>
            <strong className="font-semibold text-foreground">Content and media data:</strong> post
            drafts, titles, captions, per-platform caption overrides, planning dates, scheduled
            timestamps, approval requests, decisions, reviewer comments, post targets, publishing
            attempt history (including provider-returned post IDs, permalinks, and sanitized error
            metadata), uploaded media files (images and videos), media metadata (name, tags, type,
            dimensions, size), and adapted image derivatives you save in the Media Library.
          </li>
          <li>
            <strong className="font-semibold text-foreground">Optional Brand Voice and AI usage metadata:</strong>{" "}
            if your workspace configures a Brand Voice profile (business description, industry,
            target audience, preferred tone, language, default call to action, preferred keywords,
            and words to avoid), we store that profile for your organization. When optional AI
            caption generation is used, we record metadata-only usage logs (organization, user,
            provider host, model identifier, date, request status, token counts where returned, and
            sanitized error code). We do not store raw AI prompts or raw AI responses in usage logs.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">3. Google Sign-In and Google user data</h2>
        <p className="mt-2">
          If you choose to sign in or link your account using Google OAuth, {siteConfig.name}{" "}
          requests only these basic identity scopes: <code>openid</code>, <code>email</code>, and{" "}
          <code>profile</code>.
        </p>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>
            <strong className="font-semibold text-foreground">Data received from Google:</strong>{" "}
            your Google account identifier, email address, email verification status, name, and
            profile image URL where available.
          </li>
          <li>
            <strong className="font-semibold text-foreground">How Google data is used:</strong>{" "}
            solely for account registration, authentication, initial profile creation, and
            explicitly authenticated account linking. {siteConfig.name} requires a verified Google
            email and does not automatically link Google sign-in to an existing email/password
            account based only on a matching email address.
          </li>
          <li>
            <strong className="font-semibold text-foreground">How Google data is stored:</strong>{" "}
            your Google identity details are stored in {siteConfig.name}&apos;s{" "}
            <code>User</code> and <code>AuthAccount</code> database records.
          </li>
          <li>
            <strong className="font-semibold text-foreground">What we do not access:</strong>{" "}
            {siteConfig.name} does <strong>not</strong> access Gmail, Google Drive, Google Calendar,
            or any other Google services beyond the basic sign-in scopes listed above.
          </li>
          <li>
            <strong className="font-semibold text-foreground">Restrictions on Google user data:</strong>{" "}
            Google user data is <strong>not</strong> sold, <strong>not</strong> used for
            advertising, and <strong>not</strong> sent to AI providers.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">4. Optional AI caption features</h2>
        <p className="mt-2">
          {siteConfig.name} includes an optional AI caption assistant that works only when
          configured by the operator and explicitly invoked by a user. When you request caption
          generation, your entered content idea or caption, the selected destination platform types
          (resolved server-side from your connected accounts), and your workspace&apos;s saved Brand
          Voice profile are sent to the OpenAI-compatible AI provider configured by the operator to
          produce draft suggestions. Suggestions are never saved or published automatically; you
          must review and apply them yourself.
        </p>
        <p className="mt-3">
          {siteConfig.name} does <strong>not</strong> send Google OAuth identity data, account
          passwords, or social platform OAuth tokens to AI providers.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">5. Third-party services and integrations</h2>
        <p className="mt-2">
          {siteConfig.name} distinguishes between core infrastructure required to run the service
          and optional integrations enabled by the operator or connected by users:
        </p>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>
            <strong className="font-semibold text-foreground">Core hosting (enabled):</strong> Vercel
            hosts the {siteConfig.name} web application at {siteConfig.url} and processes standard
            HTTP requests needed to serve pages and API routes.
          </li>
          <li>
            <strong className="font-semibold text-foreground">Core database (enabled):</strong>{" "}
            PostgreSQL via Vercel Marketplace Prisma Postgres stores application records (accounts,
            workspaces, content, approvals, metadata, and encrypted social tokens).
          </li>
          <li>
            <strong className="font-semibold text-foreground">Google OAuth (optional sign-in):</strong>{" "}
            used only when enabled by the operator and chosen by a user for authentication or
            explicit account linking, limited to <code>openid</code>, <code>email</code>, and{" "}
            <code>profile</code>.
          </li>
          <li>
            <strong className="font-semibold text-foreground">Cloudinary (optional media storage):</strong>{" "}
            used for storing uploaded media files and adapted image derivatives when configured by
            the operator in the deployment environment.
          </li>
          <li>
            <strong className="font-semibold text-foreground">Meta Platforms — Facebook &amp; Instagram (optional social connections):</strong>{" "}
            when you connect a Facebook Page or an eligible Instagram Professional account (Business
            or Creator) via official Meta OAuth, {siteConfig.name} communicates with Meta&apos;s
            official APIs to verify permissions and capabilities and, when you confirm a publish
            action, send your approved content and selected media. {siteConfig.name} does not
            control how Meta processes content after it is published.
          </li>
          <li>
            <strong className="font-semibold text-foreground">AI provider (optional feature):</strong>{" "}
            an operator-configured OpenAI-compatible Chat Completions endpoint, used only when
            configured and explicitly triggered by a user.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">6. How data is shared</h2>
        <p className="mt-2">
          {siteConfig.name} does not sell personal information. Information is shared only in these
          limited circumstances:
        </p>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>
            With core hosting, database, and configured media-storage providers strictly as needed
            to operate and maintain {siteConfig.name}.
          </li>
          <li>
            With a connected social platform (such as Meta for Facebook Pages or Instagram
            Professional accounts) when you connect an account, verify its status, or explicitly
            confirm a publishing action.
          </li>
          <li>
            With an operator-configured AI provider when you explicitly request caption generation
            (excluding Google OAuth identity data, passwords, and social OAuth tokens).
          </li>
          <li>
            With authorized members of the same workspace according to their assigned workspace
            roles (<code>OWNER</code>, <code>ADMIN</code>, <code>EDITOR</code>, <code>VIEWER</code>).
          </li>
          <li>
            When reasonably necessary to comply with applicable legal obligations, protect security,
            or prevent abuse.
          </li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">7. Security</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>
            Passwords for email/password accounts are stored as <code>bcrypt</code> hashes (cost
            factor 12), never in plaintext.
          </li>
          <li>
            Social platform OAuth tokens are encrypted server-side using AES-256-GCM before storage
            and are never returned to browser clients or written to application logs.
          </li>
          <li>
            Sessions use signed, HTTP-only JWT cookies, and every workspace operation enforces
            server-side organization membership and role-based permission checks.
          </li>
        </ul>
        <p className="mt-3">
          No online service or storage system can guarantee absolute security. If you believe your
          account or credentials may be compromised, contact{" "}
          <a
            href={`mailto:${siteConfig.contactEmail}`}
            className="font-medium text-primary hover:underline dark:text-[#5EBE97]"
          >
            {siteConfig.contactEmail}
          </a>{" "}
          promptly.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">8. Retention, disconnection, and deletion</h2>
        <p className="mt-2">
          Account, workspace, content, media, and metadata records are kept while your account or
          workspace remains active so {siteConfig.name} can provide the workspace features you use.
          You can disconnect connected social accounts inside {siteConfig.name} at any time, which
          clears stored encrypted OAuth tokens for that connection, and you can revoke{" "}
          {siteConfig.name}&apos;s sign-in access directly from your Google Account permissions
          settings.
        </p>
        <p className="mt-3">
          Self-service account and workspace deletion is currently unavailable inside the
          application. To request deletion of your account or personal data, send a verified
          request to{" "}
          <a
            href={`mailto:${siteConfig.contactEmail}`}
            className="font-medium text-primary hover:underline dark:text-[#5EBE97]"
          >
            {siteConfig.contactEmail}
          </a>{" "}
          following our{" "}
          <Link
            href="/data-deletion"
            className="font-medium text-primary hover:underline dark:text-[#5EBE97]"
          >
            Data Deletion Instructions
          </Link>
          . We do not publish a fixed deletion turnaround deadline or backup-expiration schedule at
          this time; we will confirm next steps and completion after verifying your request.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">9. Updates to this policy</h2>
        <p className="mt-2">
          This Privacy Policy may be updated as {siteConfig.name}&apos;s features, infrastructure,
          or integrations change. The effective date at the top of this page reflects the latest
          published version.
        </p>
      </section>
    </LegalPage>
  );
}
