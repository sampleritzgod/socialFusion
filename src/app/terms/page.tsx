import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/public/public-shell";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Terms governing use of SocialFusion, including account responsibility, workspace roles, content ownership, third-party platform rules, AI suggestions, and publishing authorization.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      description="These Terms of Service govern your access to and use of SocialFusion, operated by Abhay Maheta as an individual operator."
    >
      <section>
        <h2 className="text-lg font-semibold text-foreground">1. Service and operator</h2>
        <p className="mt-2">
          {siteConfig.name} ({siteConfig.url}) is operated by {siteConfig.operatorName}, an{" "}
          {siteConfig.operatorRole}, to help teams plan, review, preview, and publish social media
          content from shared workspaces. By accessing or using {siteConfig.name}, you agree to
          follow these Terms and our{" "}
          <Link
            href="/privacy"
            className="font-medium text-primary hover:underline dark:text-[#5EBE97]"
          >
            Privacy Policy
          </Link>
          .
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">2. Account responsibility</h2>
        <p className="mt-2">
          You must provide accurate account information and keep your sign-in credentials secure.
          You are responsible for activity performed through your account and for accessing only
          workspaces and connected social accounts that you are authorized to use. Notify{" "}
          <a
            href={`mailto:${siteConfig.contactEmail}`}
            className="font-medium text-primary hover:underline dark:text-[#5EBE97]"
          >
            {siteConfig.contactEmail}
          </a>{" "}
          if you suspect unauthorized access to your account.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">3. Workspace roles and permissions</h2>
        <p className="mt-2">
          Each {siteConfig.name} workspace uses role-based permissions (<code>OWNER</code>,{" "}
          <code>ADMIN</code>, <code>EDITOR</code>, and <code>VIEWER</code>). Workspace Owners and
          Admins are responsible for managing membership access, reviewing submitted content,
          approving posts, connecting authorized social accounts, and confirming live publishing
          actions.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">4. Content ownership and responsibility</h2>
        <p className="mt-2">
          You retain ownership of the text, images, videos, Brand Voice information, and other
          content you upload or create in {siteConfig.name}. You grant {siteConfig.name} a limited
          permission solely to store, process, adapt, preview, and transmit that content as needed
          to provide the service at your direction.
        </p>
        <p className="mt-3">
          You are solely responsible for ensuring that you have the rights, licenses, and approvals
          needed for all content and media you upload or publish, and that your content is accurate
          and lawful.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">5. Publishing authorization and third-party platform rules</h2>
        <p className="mt-2">
          Connecting a Google account or a social platform (such as a Facebook Page or Instagram
          Professional account) authorizes {siteConfig.name} to access only the permissions shown
          during the provider&apos;s consent flow. Live publishing sends approved content and
          selected media to the destination you explicitly confirm. Always review target accounts,
          captions, and media before authorizing publication.
        </p>
        <p className="mt-3">
          You must comply with the terms, policies, and community standards of every third-party
          platform you use with {siteConfig.name} (including Google and Meta). Third-party APIs,
          permission requirements, review rules, rate limits, and availability may change at any
          time and are outside {siteConfig.name}&apos;s control.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">6. Optional AI-generated content</h2>
        <p className="mt-2">
          Where optional AI caption generation is enabled and you choose to use it, generated
          suggestions are provided solely to assist your drafting process. Suggestions are never
          saved or published automatically. You are responsible for reviewing, verifying, and
          editing any AI-generated text for accuracy, originality, compliance, and suitability
          before saving or publishing it.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">7. Acceptable use</h2>
        <p className="mt-2">You agree not to use {siteConfig.name} to:</p>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>Violate any applicable law or infringe another person&apos;s rights.</li>
          <li>
            Attempt unauthorized access to another user&apos;s account, workspace, credentials, or
            data.
          </li>
          <li>
            Scrape social platforms, automate unauthorized browser sessions, or bypass official
            provider APIs, permission reviews, or rate limits.
          </li>
          <li>Distribute malware, spam, deceptive promotions, or abusive content.</li>
          <li>Interfere with the stability, security, or normal operation of the service.</li>
        </ul>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">8. Suspension and termination</h2>
        <p className="mt-2">
          {siteConfig.operatorName} may suspend, restrict, or terminate access to an account,
          workspace, or integration if reasonably necessary to protect security, prevent abuse,
          respond to violations of these Terms, or comply with third-party platform requirements.
        </p>
        <p className="mt-3">
          You may stop using {siteConfig.name} and disconnect social accounts at any time. Because
          self-service account deletion is currently unavailable, please follow our{" "}
          <Link
            href="/data-deletion"
            className="font-medium text-primary hover:underline dark:text-[#5EBE97]"
          >
            Data Deletion Instructions
          </Link>{" "}
          to request account or data deletion.
        </p>
      </section>

      <section>
        <h2 className="text-lg font-semibold text-foreground">9. Changes and contact</h2>
        <p className="mt-2">
          {siteConfig.name} and these Terms may be updated as the service evolves. Continued use of
          the service after updated Terms are published indicates acceptance of the updated Terms.
          For questions about these Terms, contact{" "}
          <a
            href={`mailto:${siteConfig.contactEmail}`}
            className="font-medium text-primary hover:underline dark:text-[#5EBE97]"
          >
            {siteConfig.contactEmail}
          </a>
          .
        </p>
      </section>
    </LegalPage>
  );
}
