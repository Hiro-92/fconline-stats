import Link from "next/link";
import { MODE_LIST, type ModeKey } from "@/lib/modes";

/**
 * 모드 전환 토글. 둥근 트랙 안에 두 모드 이름이 들어 있고, 노란 손잡이가 지금 모드 쪽에 놓인다.
 * URL의 mode 값으로 상태를 유지하므로 공유와 새로고침에도 그대로다.
 */
export function ModeTabs({ basePath, current, extra }: { basePath: string; current: ModeKey; extra?: Record<string, string> }) {
  const index = Math.max(0, MODE_LIST.findIndex((mode) => mode.key === current));
  return (
    <nav aria-label="게임 모드" className="relative inline-grid h-9 grid-cols-2 rounded-full border border-line-strong bg-raised p-1">
      <span
        aria-hidden="true"
        className="absolute bottom-1 top-1 w-[calc(50%-4px)] rounded-full bg-brand shadow-sm transition-[left] duration-200"
        style={{ left: index === 0 ? 4 : "50%" }}
      />
      {MODE_LIST.map((mode) => {
        const active = mode.key === current;
        return (
          <Link
            key={mode.key}
            prefetch={false}
            href={`${basePath}?${new URLSearchParams({ ...extra, mode: mode.key })}`}
            aria-current={active ? "page" : undefined}
            className={`relative z-10 flex min-w-[5.5rem] items-center justify-center rounded-full px-3 text-sm font-semibold transition-colors ${active ? "text-on-brand" : "text-muted hover:text-fg"}`}
          >
            {mode.label}
          </Link>
        );
      })}
    </nav>
  );
}
