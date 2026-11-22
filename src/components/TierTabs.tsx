import Link from "next/link";
import { toneFill, toneText, type Tier } from "@/lib/grade-tone";
import type { ModeKey } from "@/lib/modes";
import { TIER_GROUPS, type TierKey } from "@/lib/tiers";

interface Props {
  basePath: string;
  mode: ModeKey;
  current: TierKey | null;
  extra?: Record<string, string>;
}

/** 등급 구간 색. 강화 단계 칸과 같은 색 단계(백금·금·은·동)로 높은 등급일수록 진하게 보인다. */
const TONES: Record<TierKey, Tier> = { master: "platinum", worldclass: "gold", pro: "silver", semipro: "bronze" };

/** 등급 구간 전환. 모드와 마찬가지로 URL 값으로 상태를 유지한다. 고른 칸은 등급 색으로 채우고, 나머지는 글자만 등급 색이다. */
export function TierTabs({ basePath, mode, current, extra }: Props) {
  const options: { key: TierKey | null; label: string }[] = [{ key: null, label: "전 등급" }, ...TIER_GROUPS];
  return (
    <nav aria-label="등급 구간" className="scroll-row -mx-4 flex gap-1.5 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
      {options.map((option) => {
        const query = new URLSearchParams({ ...extra, mode });
        if (option.key) query.set("tier", option.key);
        const active = option.key === current;
        const tone: Tier = option.key ? TONES[option.key] : "base";
        const look = active
          ? `${option.key ? toneFill(tone) : "bg-fg text-ink"} border-transparent`
          : `${option.key ? toneText(tone) : "text-fg-2"} border-line-strong hover:bg-raised`;
        return (
          <Link
            key={option.label}
            prefetch={false}
            href={`${basePath}?${query}`}
            aria-current={active ? "page" : undefined}
            className={`inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-md border px-2.5 text-[13px] font-semibold ${look}`}
          >
            {option.label}
          </Link>
        );
      })}
    </nav>
  );
}
