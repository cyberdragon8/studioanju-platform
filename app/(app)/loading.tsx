import { PageSkeleton } from "@/components/shell/page-skeleton";

// Shown inside the app shell while a screen loads its data: the side menu stays put and the screen's shape shows
// at once, so moving between screens answers straight away. Main sections have their own shape beside them.
export default function Loading() {
  return <PageSkeleton />;
}
