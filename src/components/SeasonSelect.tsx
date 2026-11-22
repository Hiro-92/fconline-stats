"use client";
// 같은 선수의 다른 시즌 카드로 바꾸는 드롭다운. 강화·적응도 선택은 그대로 넘긴다(팀컬러는 카드마다 달라 넘기지 않는다).
import { useRouter } from "next/navigation";
import { useTransition } from "react";

interface Option {
  spid: number;
  season: string | null;
  mainOvr: number | null;
}

export function SeasonSelect({ current, options, grade, adaptation }: { current: Option; options: Option[]; grade: number; adaptation: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const all = [current, ...options];

  return (
    <span className={`relative inline-block ${pending ? "opacity-60" : ""}`}>
      <select
        aria-label="시즌 선택"
        value={current.spid}
        onChange={(event) => startTransition(() => router.push(`/players/${event.target.value}?grade=${grade}&adapt=${adaptation}`))}
        className="h-8 appearance-none rounded-lg border border-line-strong bg-raised pl-2.5 pr-8 text-sm font-semibold text-warn focus:border-brand-ink focus:outline-none"
      >
        {all.map((option) => (
          <option key={option.spid} value={option.spid}>
            {option.season ?? "시즌 미상"}
          </option>
        ))}
      </select>
      <svg aria-hidden="true" viewBox="0 0 16 16" className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" fill="none">
        <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
