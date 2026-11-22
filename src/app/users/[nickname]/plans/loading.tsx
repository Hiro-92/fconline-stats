// 스쿼드 플래너를 불러오는 동안의 스켈레톤: 계획 칩 줄 → 요약 줄 → 그라운드와 교체 패널
import { Bone, HeaderSkeleton, LoadingFrame, StatRowSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingFrame label="스쿼드 플래너를 불러오는 중">
      <HeaderSkeleton />
      <Bone className="h-8 w-72 max-w-full" />
      <div className="panel space-y-3">
        <Bone className="h-6 w-48" />
        <StatRowSkeleton />
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_23rem]">
          <Bone className="aspect-[2/3] sm:aspect-[4/5] lg:aspect-square" />
          <Bone className="h-48" />
        </div>
      </div>
    </LoadingFrame>
  );
}
