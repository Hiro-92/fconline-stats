// 구단주 화면을 불러오는 동안의 스켈레톤. 처음 검색하는 닉네임은 넥슨 API로 경기를 받느라 몇 초 걸릴 수 있다.
import { Bone, LoadingFrame, PanelSkeleton, StatRowSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingFrame label="구단주 전적을 불러오는 중">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <Bone className="h-8 w-40" />
          <Bone className="h-4 w-64" />
        </div>
        <div className="space-y-2">
          <Bone className="h-4 w-44" />
          <Bone className="h-7 w-28" />
        </div>
      </div>
      <Bone className="h-10 w-64" />
      <StatRowSkeleton />
      <div className="flex gap-2">
        <Bone className="h-9 w-24" />
        <Bone className="h-9 w-16" />
        <Bone className="h-9 w-16" />
      </div>
      <PanelSkeleton rows={8} />
    </LoadingFrame>
  );
}