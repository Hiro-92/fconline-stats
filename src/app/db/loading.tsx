// DB 탐색기를 불러오는 동안의 스켈레톤
import { Bone, HeaderSkeleton, LoadingFrame, PanelSkeleton, StatRowSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingFrame label="DB 구조를 불러오는 중">
      <HeaderSkeleton withTabs={false} />
      <StatRowSkeleton count={5} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <PanelSkeleton rows={12} />
        <PanelSkeleton rows={12} />
      </div>
    </LoadingFrame>
  );
}