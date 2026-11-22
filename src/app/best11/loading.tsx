// 베스트 11을 불러오는 동안의 스켈레톤
import { Bone, HeaderSkeleton, LoadingFrame, PanelSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingFrame label="베스트 11을 불러오는 중">
      <HeaderSkeleton />
      <div className="grid gap-4 lg:grid-cols-2">
        <Bone className="h-[420px]" />
        <PanelSkeleton rows={11} />
      </div>
    </LoadingFrame>
  );
}