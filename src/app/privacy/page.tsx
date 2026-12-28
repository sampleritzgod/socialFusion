import type { Metadata } from "next";
import { LegalPage } from "@/components/public/public-shell";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      description="Draft privacy notice for SocialFusion. Effective date: [ADD EFFECTIVE DATE]. Operator/legal entity: [ADD LEGAL NAME]. Contact: [ADD PRIVACY OR SUPPORT EMAIL]."
    >
      <section>
        <h2 className="text-lg font-semibold text-foreground">What SocialFusion handles</h2>
        <p className="mt-2">
          The application stores account identity details, workspace membership and role, social
          account metadata, drafts and approval history, and media that users add to a workspace.
          Connected provider credentials are stored as encrypted values on the server. Do not
          publish this draft until the operator verifies this description against deployed
          infrastructure and its current providers.
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold text-foreground">How information is used</h2>
        <p className="mt-2">
          Information is used to authenticate users, enforce workspace access, store and review
          content, connect social accounts, and carry out a user-confirmed publishing request.
          Optional AI tools send the selected prompt and relevant content to the AI provider
          configured by the operator when a user requests generation. The configured provider and
          its terms must be identified here before launch.
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold text-foreground">Service providers and social platforms</h2>
        <p className="mt-2">
          Deployment, database, media storage, AI, and social-network providers may process data
          needed to deliver enabled features. Facebook Page publishing uses Meta’s official API.
          Add the actual providers, purposes, locations, and applicable provider privacy links
          before launch. SocialFusion does not control how third-party platforms use information
          after it is sent to them.
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold text-foreground">Security and retention</h2>
        <p className="mt-2">
          Workspace access is checked by the application and social tokens are encrypted before
          storage. These measures do not guarantee that a system is risk-free. Retention periods,
          backup expiry, and incident contact: [DOCUMENT VERIFIED OPERATIONAL PRACTICES BEFORE
          LAUNCH].
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold text-foreground">Your choices and requests</h2>
        <p className="mt-2">
          Users can disconnect social accounts through the application where that control is
          available. Self-service account deletion is not implemented. The operator must establish
          and publish a working request channel and deletion process before launch. Contact:
          [ADD VERIFIED SUPPORT OR PRIVACY EMAIL].
        </p>
      </section>
    </LegalPage>
  );
}
