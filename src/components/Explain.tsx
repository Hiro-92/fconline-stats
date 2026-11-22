import type { ReactNode } from "react";

/**
 * 계산 기준·표본 조건 같은 부가 설명(ⓘ). 마우스를 올렸을 때만 떠서 보이고, 키보드(Tab)나 터치로 아이콘에 포커스가 가도 보인다.
 * 서버에서 그려지는 CSS 전용 툴팁이라 자바스크립트가 필요 없다. 패널 안에서는 패널 오른쪽 위에 놓인다(globals.css의 .explain).
 */
export function Explain({ children, label = "기준 보기", className = "" }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <div className={`explain inline-flex text-xs leading-5 text-muted ${className}`}>
      <button
        type="button"
        aria-label={label}
        className="explain-trigger inline-flex cursor-help items-center gap-1 rounded-md py-0.5 font-medium text-faint hover:text-fg-2 focus-visible:outline-2 focus-visible:outline-brand-ink"
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" className="explain-icon h-3.5 w-3.5" fill="none">
          <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 7.25v3.5M8 5.1v.1" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
        <span className="explain-label">{label}</span>
      </button>
      <div role="tooltip" className="explain-pop">
        <div className="space-y-1 rounded-lg p-3">{children}</div>
      </div>
    </div>
  );
}

/** 표나 차트처럼 덩어리가 큰 부가 정보. 제목을 눌러 펼친다. */
export function Section({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <details className={`group/section rounded-lg border border-line ${className}`}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-3 text-sm font-semibold text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden">
        {title}
        <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4 shrink-0 text-faint transition-transform group-open/section:rotate-180" fill="none">
          <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="border-t border-line p-3">{children}</div>
    </details>
  );
}
