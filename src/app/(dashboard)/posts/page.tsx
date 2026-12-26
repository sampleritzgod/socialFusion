import { Suspense } from "react";
import { PostsView } from "@/features/posts/posts-view";
import PostsLoading from "./loading";

export const metadata = { title: "Publish" };

export default function PostsPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string; status?: string; tab?: string }>;
}) {
  return (
    <Suspense fallback={<PostsLoading />}>
      <PostsView searchParams={searchParams} />
    </Suspense>
  );
}
