"use client";
// 선수 상세의 강화·적응도·팀컬러 선택. 고르면 URL 값을 바꿔 서버가 능력치와 자리별 OVR을 다시 계산한다.
import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";

export interface ColorOption {
  /** "팀컬러ID-단계" */
  value: string;
  label: string;
}

interface Props {
  grade: number;
  adaptation: number;
  color: string;
  colorOptions: ColorOption[];
}

const SELECT = "input w-full appearance-none pr-8 font-semibold";

function Chevron() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" fill="none">
      <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function AbilityControls({ grade, adaptation, color, colorOptions }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  function update(next: { grade?: number; adapt?: number; color?: string }) {
    const query = new URLSearchParams({ grade: String(next.grade ?? grade), adapt: String(next.adapt ?? adaptation) });
    const nextColor = next.color ?? color;
    if (nextColor) query.set("color", nextColor);
    startTransition(() => router.replace(`${pathname}?${query}`, { scroll: false }));
  }

  return (
    <div className={`grid gap-2 grid-cols-2 sm:grid-cols-[7rem_7rem_minmax(0,1fr)] ${pending ? "opacity-60" : ""}`} aria-busy={pending}>
      <label className="flex flex-col gap-1 text-xs text-muted">
        강화
        <span className="relative">
          <select value={grade} onChange={(event) => update({ grade: Number(event.target.value) })} className={SELECT}>
            {Array.from({ length: 13 }, (_, i) => i + 1).map((value) => (
              <option key={value} value={value}>
                +{value}
              </option>
            ))}
          </select>
          <Chevron />
        </span>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted">
        적응도
        <span className="relative">
          <select value={adaptation} onChange={(event) => update({ adapt: Number(event.target.value) })} className={SELECT}>
            {[1, 2, 3, 4, 5].map((value) => (
              <option key={value} value={value}>
                Lv.{value}
              </option>
            ))}
          </select>
          <Chevron />
        </span>
      </label>
      <label className="col-span-2 flex flex-col gap-1 text-xs text-muted sm:col-span-1">
        팀컬러
        <span className="relative">
          <select value={color} onChange={(event) => update({ color: event.target.value })} className={SELECT} disabled={colorOptions.length === 0}>
            <option value="">{colorOptions.length === 0 ? "해당하는 팀컬러 없음" : "적용 안 함"}</option>
            {colorOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <Chevron />
        </span>
      </label>
    </div>
  );
}
