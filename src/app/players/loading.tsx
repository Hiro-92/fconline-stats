// 선수 지표를 불러오는 동안의 스켈레톤
import { Bone, HeaderSkeleton, LoadingFrame, PanelSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingFrame label="선수 지표를 불러오는 중">
      <HeaderSkeleton />
      <Bone className="h-16" />
      <div className="grid gap-4 md:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => <PanelSkeleton key={i} rows={6} />)}
      </div>
      <PanelSkeleton rows={10} />
    </LoadingFrame>
  );
}