// 선수 상세를 불러오는 동안 같은 배치의 스켈레톤을 보여 준다.
import { Bone, LoadingFrame } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingFrame label="선수 정보를 불러오는 중">
      <Bone className="h-36" />
      <Bone className="h-14" />
      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <Bone className="h-80" />
        <Bone className="h-80" />
      </div>
      <Bone className="h-32" />
    </LoadingFrame>
  );
}