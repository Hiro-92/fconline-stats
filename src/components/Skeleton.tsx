import type { ReactNode } from "react";

// 로딩 중 스켈레톤. 화면마다 실제 배치와 비슷한 모양을 보여 주어, 데이터가 들어와도 위치가 크게 흔들리지 않게 한다.
export function Bone({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-raised ${className}`} />;
}

/** 페이지 제목 줄 */
export function HeaderSkeleton({ withTabs = true }: { withTabs?: boolean }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Bone className="h-9 w-56" />
        {withTabs && <Bone className="h-9 w-48" />}
      </div>
      <Bone className="h-4 w-80 max-w-full" />
    </div>
  );
}

/** 숫자 카드 줄 */
export function StatRowSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {Array.from({ length: count }, (_, i) => <Bone key={i} className="h-24" />)}
    </div>
  );
}

/** 표가 들어가는 패널 */
export function PanelSkeleton({ rows = 5, className = "" }: { rows?: number; className?: string }) {
  return (
    <div className={`panel space-y-3 ${className}`}>
      <Bone className="h-5 w-40" />
      {Array.from({ length: rows }, (_, i) => <Bone key={i} className="h-6" />)}
    </div>
  );
}

/** 화면 전체를 감싸 스크린 리더에 불러오는 중임을 알린다. */
export function LoadingFrame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite" aria-label={label}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}
