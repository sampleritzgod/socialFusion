import type { Metadata } from "next";
import { LegalPage } from "@/components/public/public-shell";

export const metadata: Metadata = { title: "Terms of Service" };

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      description="Draft terms for review. Effective date: [ADD EFFECTIVE DATE]. Contracting entity: [ADD LEGAL NAME AND JURISDICTION]. Contact: [ADD VERIFIED SUPPORT EMAIL]."
    >
      <section>
        <h2 className="text-lg font-semibold text-foreground">Using SocialFusion</h2>
        <p className="mt-2">
          SocialFusion provides workspaces for preparing social content, reviewing posts, and
          managing connected social accounts. Each user is responsible for protecting their sign-in
          credentials and using only workspaces and accounts they are authorized to access. Add the
          operator’s eligibility, account suspension, and support terms before launch.
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold text-foreground">Your content and connected accounts</h2>
        <p className="mt-2">
          Users retain responsibility for content they upload or submit, including its accuracy,
          rights, and compliance with applicable platform rules. Connecting a social account grants
          only the permissions shown by the provider. A live publish action sends the approved
          content and selected media to the connected platform; users should review the destination
          and content before confirming.
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold text-foreground">Optional AI features</h2>
        <p className="mt-2">
          Optional AI suggestions may be available when configured by the operator. Users should
          review generated text before using it. Identify the actual provider, data handling, and
          usage terms here before launch.
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold text-foreground">Third-party services</h2>
        <p className="mt-2">
          SocialFusion integrates with third-party services that have their own terms and privacy
          practices. Their availability, eligibility requirements, permissions, and platform rules
          can change. Insert the actual provider list and applicable links before launch.
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold text-foreground">Terms that must be completed</h2>
        <p className="mt-2">
          Governing law, dispute process, warranties, liability limits, termination, and any fees
          are intentionally not stated here. The operator must supply these business decisions and
          obtain legal review before making these terms effective.
        </p>
      </section>
    </LegalPage>
  );
}
