// 홈(메타 분석)을 불러오는 동안의 스켈레톤
import { Bone, HeaderSkeleton, LoadingFrame, PanelSkeleton, StatRowSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingFrame label="메타 분석을 불러오는 중">
      <HeaderSkeleton />
      <div className="panel space-y-3">
        <Bone className="h-5 w-48" />
        <StatRowSkeleton />
        {Array.from({ length: 6 }, (_, i) => <Bone key={i} className="h-6" />)}
      </div>
      <PanelSkeleton rows={6} />
      <div className="grid gap-4 md:grid-cols-2">
        <PanelSkeleton rows={6} />
        <PanelSkeleton rows={6} />
      </div>
    </LoadingFrame>
  );
}