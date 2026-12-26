import Link from "next/link";
import { connection } from "next/server";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Link2,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { LocalDateTime } from "@/components/shared/local-date-time";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PostStatusBadge } from "@/features/posts/post-status-badge";
import { PlatformIcon } from "@/features/social-accounts/platform-icon";
import { BusinessSetupCard } from "@/features/workspace/business-setup-card";
import { getCachedConnectedAccountCounts, getOrgContext } from "@/lib/dal";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { getWorkspacePostSummary, listWorkspacePosts } from "@/services/posts/post-service";

function postHeadline(title: string | null, content: string): string {
  const trimmedTitle = title?.trim();
  if (trimmedTitle) return trimmedTitle;
  const snippet = content.trim().replace(/\s+/g, " ");
  return snippet.length > 72 ? `${snippet.slice(0, 72)}…` : snippet;
}

/** Reads verified business-scoped counts and recent posts; render inside <Suspense>. */
export async function OverviewContent() {
  await connection();
  const { active } = await getOrgContext();

  if (!active) {
    return (
      <>
        <PageHeader
          title="Overview"
          description="Set up your business to get started."
        />
        <BusinessSetupCard />
      </>
    );
  }

  const db = getDb();
  const ctx = { organizationId: active.organization.id, role: active.role };
  const canCreate = can(active.role, "post:write");

  const [counts, summary, allPosts] = await Promise.all([
    getCachedConnectedAccountCounts(active.organization.id, active.role),
    getWorkspacePostSummary(db, ctx),
    listWorkspacePosts(db, ctx),
  ]);

  const recentPosts = allPosts.slice(0, 5);
  const showPendingApprovals = summary.pendingApprovalCount > 0;

  return (
    <>
      <PageHeader
        title="Overview"
        description="Track your connected channels and content activity."
        actions={
          canCreate ? (
            <Button asChild>
              <Link href="/posts?new=1">
                <Plus aria-hidden />
                Create post
              </Link>
            </Button>
          ) : null
        }
      />

      {counts.reauthRequired > 0 ? (
        <div
          role="status"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-foreground"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
            <p>
              <strong>{counts.reauthRequired}</strong>{" "}
              {counts.reauthRequired === 1 ? "channel needs" : "channels need"} attention before
              continuing.
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/accounts">Review in Channels</Link>
          </Button>
        </div>
      ) : null}

      <section
        aria-label="Key metrics"
        className={cn(
          "grid gap-4",
          showPendingApprovals ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3",
        )}
      >
        <Link
          href="/accounts"
          className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <StatCard
            title="Connected channels"
            value={counts.connected}
            icon={Link2}
            tone="teal"
            hint={
              counts.connected > 0
                ? `${counts.connected} verified Facebook or Instagram ${counts.connected === 1 ? "account" : "accounts"}`
                : "Connect Facebook or Instagram"
            }
          />
        </Link>

        <Link
          href="/posts?status=DRAFT"
          className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <StatCard
            title="Draft posts"
            value={summary.draftCount}
            icon={FileText}
            tone="neutral"
            hint={
              summary.draftCount > 0 ? "Saved drafts ready to edit or submit" : "No drafts yet"
            }
          />
        </Link>

        {showPendingApprovals ? (
          <Link
            href="/posts?status=PENDING_APPROVAL"
            className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <StatCard
              title="Pending approvals"
              value={summary.pendingApprovalCount}
              icon={ShieldCheck}
              tone="warning"
              hint="Waiting for review"
            />
          </Link>
        ) : null}

        <Link
          href={summary.failedCount > 0 ? "/posts?status=FAILED" : "/posts?status=PUBLISHED"}
          className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <StatCard
            title="Published posts"
            value={summary.publishedCount}
            icon={CheckCircle2}
            tone="success"
            statusLabel={summary.failedCount > 0 ? `${summary.failedCount} failed` : undefined}
            hint="Verified live publishes"
          />
        </Link>
      </section>

      {counts.connected === 0 ? (
        <Card className="mt-6 flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-foreground">Connect your first channel</h2>
            <p className="text-sm text-muted-foreground">
              Link a Facebook Page or Instagram Professional account so you can target posts.
            </p>
          </div>
          <Button asChild variant="outline" className="shrink-0">
            <Link href="/accounts">
              Go to Channels
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </Card>
      ) : null}

      <Card className="mt-6">
        <CardHeader className="flex-row items-center justify-between gap-4 border-b border-border pb-4">
          <div className="space-y-1">
            <CardTitle className="text-[17px] tracking-[-0.015em]">Recent posts</CardTitle>
            <CardDescription>Latest drafts, reviews, and publishing activity.</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm" className="shrink-0">
            <Link href="/posts">View all</Link>
          </Button>
        </CardHeader>

        <CardContent>
          {recentPosts.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No posts yet. Create a post to start drafting and reviewing content.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {recentPosts.map((post) => (
                <li
                  key={post.id}
                  className="flex flex-col gap-2.5 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <Link
                      href={`/posts?status=${post.status}`}
                      className="block truncate text-sm font-semibold text-foreground hover:text-primary hover:underline dark:hover:text-[#5EBE97]"
                    >
                      {postHeadline(post.title, post.content)}
                    </Link>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {post.targets.length > 0 ? (
                        <span className="inline-flex items-center gap-1.5">
                          {post.targets.slice(0, 3).map((target) => (
                            <PlatformIcon
                              key={target.id}
                              platform={target.platform}
                              className="size-3.5 text-foreground/80"
                            />
                          ))}
                          <span>
                            {post.targets.length === 1
                              ? post.targets[0].displayName
                              : `${post.targets.length} accounts`}
                          </span>
                        </span>
                      ) : (
                        <span>No target account</span>
                      )}
                      <span aria-hidden>·</span>
                      <span>
                        Updated <LocalDateTime iso={post.updatedAtIso} />
                      </span>
                    </div>
                  </div>
                  <PostStatusBadge status={post.status} className="w-fit shrink-0" />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
