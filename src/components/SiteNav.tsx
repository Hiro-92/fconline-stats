"use client";
// 상단 내비게이션. 지금 보고 있는 메뉴를 밑줄로 표시한다.
import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/", label: "메타" },
  { href: "/best11", label: "베스트 11" },
  { href: "/players", label: "선수" },
  { href: "/db", label: "DB" },
] as const;

export function SiteNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="주요 메뉴" className="scroll-row -mb-px flex h-full items-stretch gap-1 overflow-x-auto">
      {ITEMS.map((item) => {
        const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`flex shrink-0 items-center border-b-2 px-3 text-sm font-medium transition-colors ${
              active ? "border-brand-ink text-fg" : "border-transparent text-muted hover:text-fg"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
