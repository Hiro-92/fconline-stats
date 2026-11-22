"use client";
// 화면을 그리다 오류가 나면 보여 준다. 문구는 "오류가 발생했습니다."로 통일한다.
// 개발 중에는 MySQL이 꺼져 있는 경우가 가장 흔해서 확인 방법을 작게 덧붙인다.
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="py-16 text-center">
      <h1 className="text-xl font-bold">오류가 발생했습니다.</h1>
      <p className="mt-2 text-xs text-faint">
        계속되면 MySQL이 켜져 있는지 확인하세요(<code className="text-fg-2">npm.cmd run db:start</code>).
      </p>
      <button onClick={reset} className="btn btn-primary mt-4">
        다시 시도
      </button>
    </div>
  );
}