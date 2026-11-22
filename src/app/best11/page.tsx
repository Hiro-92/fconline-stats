import { PlayerFace } from "@/components/PlayerFace";
import { Explain, Section } from "@/components/Explain";
import Link from "next/link";
import { ModeTabs } from "@/components/ModeTabs";
import { TierTabs } from "@/components/TierTabs";
import { getBestEleven, getFormationUsage } from "@/lib/analytics";
import { PITCH_SLOT_WIDTH, pitchPosition, type BestSlot } from "@/lib/best-eleven";
import { getPool } from "@/lib/db";
import { positionName } from "@/lib/format";
import { parseMode } from "@/lib/modes";
import { parseTier, tierRangeLabel } from "@/lib/tiers";

export const dynamic = "force-dynamic";

const MIN_APPEARANCES = 5;
const MAX_FORMATIONS = 8;

export default async function BestElevenPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const tier = parseTier(params.tier);
  const pool = getPool();

  const usage = await getFormationUsage(pool, mode.matchType, tier);
  const options = usage.slice(0, MAX_FORMATIONS);
  const requested = typeof params.formation === "string" ? usage.find((row) => row.formation === params.formation) : undefined;
  const selected = requested ?? options[0];
  const best = selected ? await getBestEleven(pool, mode.matchType, selected.formation, MIN_APPEARANCES, tier) : null;
  const filled = best?.slots.flatMap((slot) => (slot.player ? [slot.player] : [])) ?? [];
  const scopeLabel = tier ? tierRangeLabel(tier) : "전 등급";
  const tierQuery: Record<string, string> = tier ? { tier: tier.key } : {};

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold leading-7 tracking-tight md:text-2xl">베스트 11</h1>
        <ModeTabs basePath="/best11" current={mode.key} extra={{ ...tierQuery, ...(selected ? { formation: selected.formation } : {}) }} />
      </div>
      <TierTabs basePath="/best11" mode={mode.key} current={tier?.key ?? null} extra={selected ? { formation: selected.formation } : undefined} />

      {!selected ? (
        <p className="panel py-10 text-center text-sm text-muted">
          {tier ? `${mode.label} ${scopeLabel} 구간의 등급 기록이 있는 경기가 없습니다.` : `${mode.label} 경기가 아직 수집되지 않았습니다.`}
        </p>
      ) : (
        <>
          <nav aria-label="포메이션" className="scroll-row -mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:flex-wrap md:px-0">
            {options.map((row) => {
              const active = row.formation === selected.formation;
              return (
                <Link
                  key={row.formation}
                  prefetch={false}
                  href={`/best11?${new URLSearchParams({ mode: mode.key, ...tierQuery, formation: row.formation })}`}
                  aria-current={active ? "page" : undefined}
                  className="chip gap-1.5"
                >
                  {row.formation}
                </Link>
              );
            })}
          </nav>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <section aria-label={`${selected.formation} 그라운드`} className="relative aspect-[4/5] overflow-hidden rounded-xl border border-line bg-turf bg-[repeating-linear-gradient(180deg,var(--color-turf)_0_10%,var(--color-turf-2)_10%_20%)] lg:aspect-square">
              <div aria-hidden="true" className="absolute inset-3 rounded-sm border border-white/20" />
              <div aria-hidden="true" className="absolute left-3 right-3 top-1/2 h-px bg-white/20" />
              <div aria-hidden="true" className="absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20" />
              <div aria-hidden="true" className="absolute left-1/2 top-3 h-[13%] w-1/2 -translate-x-1/2 border-x border-b border-white/20" />
              <div aria-hidden="true" className="absolute bottom-3 left-1/2 h-[13%] w-1/2 -translate-x-1/2 border-x border-t border-white/20" />
              {best?.slots.map((slot) => <PitchPlayer key={slot.position} slot={slot} />)}
            </section>

            <aside className="space-y-3">
              <dl className="stat-strip stat-center">
                <Stat label="이 포메이션 승률" value={`${selected.winRate.toFixed(1)}%`} detail={`${selected.games.toLocaleString()}경기`} />
                <Stat
                  label="평균 평점"
                  value={filled.length ? (filled.reduce((sum, player) => sum + player.avgRating, 0) / filled.length).toFixed(2) : "-"}
                  detail={`${filled.length}/11자리`}
                />
              </dl>
              <Section title="표로 보기">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted">
                  <tr>
                    <th scope="col" className="py-1 font-normal">자리</th>
                    <th scope="col" className="py-1 font-normal">선수</th>
                    <th scope="col" className="py-1 pl-2 text-right font-normal">평점</th>
                    <th scope="col" className="py-1 pl-2 text-right font-normal">출전</th>
                  </tr>
                </thead>
                <tbody>
                  {best?.slots.map((slot) => (
                    <tr key={slot.position} className="border-t border-line">
                      <td className="py-1 text-xs text-muted">{positionName(slot.position)}</td>
                      <td className="py-1">
                        {slot.player ? (
                          <Link href={`/players/${slot.player.spid}`} className="hover:text-brand-ink hover:underline">
                            {slot.player.name ?? `#${slot.player.spid}`}
                            {slot.player.season && <span className="ml-1 text-xs text-muted">{slot.player.season}</span>}
                          </Link>
                        ) : (
                          <span className="text-faint">표본 부족</span>
                        )}
                      </td>
                      <td className="py-1 pl-2 text-right">{slot.player?.avgRating.toFixed(2) ?? "-"}</td>
                      <td className="py-1 pl-2 text-right">{slot.player?.appearances ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </Section>
              <Explain>
                <p>{mode.label} {scopeLabel}에서 {selected.formation}의 가장 흔한 배치({best?.lineupGames ?? 0}경기) 기준입니다. 자리별로 {MIN_APPEARANCES}회 이상 선발 출전한 선수 중 평균 평점이 가장 높은 선수를 고릅니다.
                한 선수는 한 자리에만 넣습니다. 몰수 경기는 제외합니다. 평점은 카드 등급과 강화 수준의 영향도 받으므로 "이 선수를 쓰면 이긴다"는 뜻은 아닙니다.</p>
              </Explain>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

function PitchPlayer({ slot }: { slot: BestSlot }) {
  const { x, y } = pitchPosition(slot.position);
  return (
    <div data-pitch-slot className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center px-0.5 text-center" style={{ left: `${x}%`, top: `${y}%`, width: `${PITCH_SLOT_WIDTH}%` }}>
      {slot.player ? (
        <PlayerFace spid={slot.player.spid} name={slot.player.name} size={44} className="border-2 border-white/30 bg-black/30" />
      ) : (
        <span className="h-11 w-11 rounded-full border-2 border-dashed border-white/25" />
      )}
      <span className="-mt-1.5 rounded bg-black/70 px-1.5 text-[10px] font-bold text-brand">{positionName(slot.position)}</span>
      <span className="mt-0.5 block w-full truncate text-xs font-semibold text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">{slot.player ? (slot.player.name ?? `#${slot.player.spid}`) : "-"}</span>
      <span className="tabular block w-full truncate text-[10px] text-white/70">{slot.player ? slot.player.avgRating.toFixed(2) : "표본 부족"}</span>
    </div>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div>
      <dt className="stat-label">{label}</dt>
      <dd className="num mt-1.5 text-[21px] text-fg">{value}</dd>
      {detail && <dd className="stat-note mt-1">{detail}</dd>}
    </div>
  );
}
