import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { SearchForm } from "@/components/SearchForm";
import { SiteNav } from "@/components/SiteNav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { THEME_KEY } from "@/lib/theme";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "FC Online 전적 분석",
  description: "FC Online 전적 검색 및 게임 데이터 분석",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  // .env.local의 MY_NICKNAME. 로그인 없이 내 구단으로 바로 가는 단축 링크이고, 다른 유저 검색은 그대로 열어 둔다.
  const myNickname = process.env.MY_NICKNAME?.trim();
  return (
    <html lang="ko" data-theme="dark" suppressHydrationWarning>
      <head>
        {/* 저장된 테마를 그리기 전에 적용해 첫 화면이 깜빡이지 않게 한다. */}
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem("${THEME_KEY}")==="light")document.documentElement.dataset.theme="light"}catch(e){}` }} />
      </head>
      <body className="flex min-h-screen flex-col bg-ink text-fg">
        <header className="sticky top-0 z-40 border-b border-line bg-ink/95 backdrop-blur-sm">
          <div className="mx-auto grid w-full max-w-6xl grid-cols-[1fr_auto] items-center gap-x-4 px-4 md:flex md:h-12 md:px-6">
            <Link href="/" className="flex h-11 items-center gap-2 md:h-full" aria-label="FC Online 전적 분석 홈">
              <svg aria-hidden="true" viewBox="0 0 32 32" className="h-7 w-7 shrink-0">
                <rect width="32" height="32" rx="7" className="fill-surface light:fill-fg" />
                <path d="M9 23V15M16 23V9M23 23v-5" className="stroke-brand" strokeWidth="4" strokeLinecap="round" />
              </svg>
              <span className="text-[15px] font-bold tracking-tight">
                FC Online <span className="font-medium text-muted">전적 분석</span>
              </span>
            </Link>
            <div className="flex items-center gap-1.5 md:order-last">
              <ThemeToggle />
              {myNickname && (
                <Link href={`/users/${encodeURIComponent(myNickname)}?mode=official`} className="btn btn-primary h-8">
                  내 구단
                </Link>
              )}
            </div>
            <div className="col-span-2 h-10 border-t border-line md:ml-4 md:h-full md:flex-1 md:border-t-0">
              <SiteNav />
            </div>
            <div className="col-span-2 pb-2.5 md:pb-0">
              <SearchForm />
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:px-6 md:py-5">{children}</main>
        <footer className="border-t border-line">
          <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-4 text-xs text-faint md:flex-row md:items-center md:justify-between md:px-6">
            <p className="font-semibold text-muted">Data based on NEXON Open API</p>
            <p>모든 통계는 이 서비스가 수집한 경기 기준입니다.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
