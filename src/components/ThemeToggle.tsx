"use client";
// 다크·라이트 전환. 선택은 이 브라우저에만 저장하고, 첫 화면 깜빡임은 layout의 인라인 스크립트가 막는다.
import { useEffect, useState } from "react";
import { THEME_KEY } from "@/lib/theme";

type Theme = "dark" | "light";

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  }, []);

  function toggle() {
    const next: Theme = theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // 저장소를 쓸 수 없어도 이번 화면에서는 바뀐다.
    }
    setTheme(next);
  }

  const label = theme === "light" ? "다크 모드로 바꾸기" : "라이트 모드로 바꾸기";
  return (
    <button type="button" onClick={toggle} aria-label={label} title={label} className="btn btn-quiet h-8 w-8 px-0">
      {theme === "light" ? (
        <svg aria-hidden="true" viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none">
          <path d="M16.5 12.3A7 7 0 0 1 7.7 3.5a7 7 0 1 0 8.8 8.8Z" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
        </svg>
      ) : (
        <svg aria-hidden="true" viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none">
          <circle cx="10" cy="10" r="3.5" stroke="currentColor" strokeWidth="1.75" />
          <path d="M10 2.5v1.5M10 16v1.5M2.5 10H4M16 10h1.5M4.7 4.7l1 1M14.3 14.3l1 1M4.7 15.3l1-1M14.3 5.7l1-1" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      )}
    </button>
  );
}
