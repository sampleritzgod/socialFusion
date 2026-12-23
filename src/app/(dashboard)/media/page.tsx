import { Suspense } from "react";
import { MediaView } from "@/features/media/media-view";
import MediaLoading from "./loading";

export const metadata = { title: "Media Library" };

export default function MediaPage() {
  return (
    <Suspense fallback={<MediaLoading />}>
      <MediaView />
    </Suspense>
  );
}
