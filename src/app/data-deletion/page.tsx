import type { Metadata } from "next";
import { LegalPage } from "@/components/public/public-shell";

export const metadata: Metadata = { title: "Data Deletion" };

export default function DataDeletionPage() {
  return (
    <LegalPage
      title="Data Deletion Instructions"
      description="Draft instructions. A verified request channel and operational deletion process must be added before public launch."
    >
      <section>
        <h2 className="text-lg font-semibold text-foreground">Current application controls</h2>
        <p className="mt-2">
          SocialFusion currently does not provide self-service deletion of a user account or
          workspace. Disconnecting a social account is a separate action and does not delete the
          user account, posts, media, or workspace.
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold text-foreground">Request channel to configure</h2>
        <p className="mt-2">
          Contact: [ADD A MONITORED SUPPORT OR PRIVACY EMAIL]. Before publishing this page, the
          operator must document how requests are verified, how workspace ownership and other
          members’ data are protected, what records are removed, and how completion is confirmed.
        </p>
      </section>
      <section>
        <h2 className="text-lg font-semibold text-foreground">Deletion process to define</h2>
        <p className="mt-2">
          The data model includes user authentication records, workspaces, memberships, connected
          social credentials, posts and publishing history, media files, and optional AI usage
          records. No deletion time or retention promise is made here. Define ownership transfer,
          provider disconnection, database cleanup, file cleanup, backup handling, and audit needs
          before offering account deletion.
        </p>
      </section>
    </LegalPage>
  );
}
