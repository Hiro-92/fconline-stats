// 선수 카드 상세: 강화 단계·적응도·팀컬러를 고르면 자리별 OVR과 능력치가 그만큼 오른 값으로 바뀐다.
import Link from "next/link";
import { Explain } from "@/components/Explain";
import { AbilityControls } from "@/components/AbilityControls";
import { PlayerFace } from "@/components/PlayerFace";
import { SeasonSelect } from "@/components/SeasonSelect";
import { gradeRing, gradeText } from "@/lib/grade-tone";
import { getPool } from "@/lib/db";
import { formatBp, formatKst, positionName } from "@/lib/format";
import { gradeBonus } from "@/lib/inven-player";
import { ABILITY_GROUPS, getPlayerDetail, type PlayerDetail } from "@/lib/player-detail";
import { parseColorParam, parseTeamColorEffects } from "@/lib/team-color-bonus";

const MODE_LABELS: Record<number, string> = { 50: "공식경기", 52: "감독모드" };

// 인게임 자리 배치. null은 빈칸이다. 숫자는 spPosition 코드다.
const PITCH: (number | null)[][] = [
  [27, 26, 25, 24, 23],
  [null, 22, 21, 20, null],
  [null, 19, 18, 17, null],
  [16, 15, 14, 13, 12],
  [8, 11, 10, 9, 2],
  [7, 6, 5, 4, 3],
  [null, 1, 0, null, null],
];

interface PageProps {
  params: Promise<{ spid: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function intParam(value: string | string[] | undefined, min: number, max: number, fallback: number): number {
  const parsed = typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

/** 그 카드의 최고 OVR에 견준 칸 색. 높을수록 진하다. */
function tone(value: number, best: number): string {
  // 그라운드는 두 테마 모두 어두운 잔디색이라 글자색을 고정한다.
  if (value >= best - 2) return "bg-[#7fa6d9] text-[#0b1019]";
  if (value >= best - 6) return "bg-[#7fa6d9]/45 text-white";
  if (value >= best - 12) return "bg-[#7fa6d9]/20 text-white";
  return "bg-white/5 text-white/60";
}

export default async function PlayerPage({ params, searchParams }: PageProps) {
  const spid = Number((await params).spid);
  const query = await searchParams;
  const detail = Number.isSafeInteger(spid) && spid > 0 ? await getPlayerDetail(getPool(), spid) : null;

  if (!detail) {
    return (
      <div className="py-16 text-center">
        <h1 className="text-xl font-bold">선수를 찾을 수 없습니다</h1>
        <p className="mt-2 text-muted">카드 번호를 확인하거나 <Link className="link" href="/players">선수 검색</Link>에서 찾아보세요.</p>
      </div>
    );
  }

  const grade = intParam(query.grade, 1, 13, 1);
  const adaptation = intParam(query.adapt, 1, 5, 5);
  const gradePart = gradeBonus(grade) ?? 0;
  const adaptPart = adaptation - 1;
  // 팀컬러: 이 선수에게 해당하는 팀컬러와 단계만 고를 수 있다.
  const colorPick = parseColorParam(query.color);
  const pickedColor = colorPick ? detail.teamColors.find((color) => color.id === colorPick.id) : undefined;
  const pickedLevel = pickedColor?.levels.find((level) => level.level === colorPick?.level);
  const colorBonus = parseTeamColorEffects(pickedLevel?.effects ?? [], ABILITY_GROUPS);
  const colorValue = pickedColor && pickedLevel ? `${pickedColor.id}-${pickedLevel.level}` : "";
  const colorOptions = detail.teamColors.flatMap((color) =>
    color.levels.map((level) => ({
      value: `${color.id}-${level.level}`,
      label: `${color.name} ${level.level}단계 (${level.effects.join(", ") || "효과 정보 없음"})`,
    })),
  );
  const bonus = gradePart + adaptPart + colorBonus.all;
  const abilityBonus = (key: string) => bonus + (colorBonus.perAbility[key] ?? 0);
  const hasInfo = detail.infoUpdatedAt !== null;
  const ovrValues = Object.values(detail.positionOvr);
  const best = ovrValues.length > 0 ? Math.max(...ovrValues) + bonus : 0;

  return (
    <div className="space-y-4">
      <Header detail={detail} bonus={bonus} grade={grade} adaptation={adaptation} />

      {!hasInfo && (
        <p role="status" className="notice-warn">
          아직 선수 정보(능력치, 자리별 OVR, 급여)를 모으지 않은 카드입니다. 경기 기록만 보여 줍니다.
        </p>
      )}

      {hasInfo && (
        <section className="panel space-y-3" aria-label="강화, 적응도, 팀컬러">
          <AbilityControls grade={grade} adaptation={adaptation} color={colorValue} colorOptions={colorOptions} />
          {colorValue && (
            <p className="text-sm text-fg-2">
              <span className="mr-2 text-xs text-muted">팀컬러 효과</span>
              {colorBonus.applied.length > 0 ? <span className="font-semibold text-up">{colorBonus.applied.join(" · ")}</span> : "반영할 수 있는 효과가 없습니다."}
            </p>
          )}
          <Explain>
            <p>강화(+{gradePart})와 적응도(+{adaptPart})는 모든 능력치와 포지션 OVR에 더해 보여 줍니다. 집중훈련은 넣지 않았습니다.</p>
            <p>팀컬러는 &apos;전체 능력치&apos;만 포지션 OVR에 더하고, 개별 능력치 효과는 해당 능력치에만 더합니다. 능력치 옆 초록색 숫자가 팀컬러로 오른 값입니다.</p>
            {colorBonus.skipped.length > 0 && <p>어느 능력치인지 확정할 수 없어 반영하지 않은 효과: {colorBonus.skipped.join(", ")}</p>}
          </Explain>
        </section>
      )}

      {hasInfo && (
        <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
          <section className="panel" aria-label="포지션 OVR">
            <h2 className="panel-title mb-3">포지션 OVR</h2>
            <div className="grid grid-cols-5 gap-1.5 rounded-lg bg-turf p-2">
              {PITCH.flat().map((position, i) => {
                if (position === null) return <div key={i} />;
                const ovr = detail.positionOvr[position];
                const value = ovr === undefined ? null : ovr + bonus;
                return (
                  <div key={i} className={`rounded py-1.5 text-center ${value === null ? "bg-white/5 text-white/40" : tone(value, best)}`}>
                    <p className="text-[10px] font-semibold opacity-80">{positionName(position)}</p>
                    <p className="num text-lg">{value ?? "-"}</p>
                  </div>
                );
              })}
            </div>
            <Explain>
              <p>칸이 진할수록 이 카드의 최고 OVR에 가깝습니다.</p>
            </Explain>
          </section>

          <section className="panel" aria-label="능력치">
            <h2 className="panel-title mb-3">능력치</h2>
            <div className="gap-6 sm:columns-2 xl:columns-3">
              {ABILITY_GROUPS.map((group) => {
                const known = group.items.filter((item) => detail.abilities[item.key] !== undefined);
                const average = known.length > 0 ? Math.round(known.reduce((sum, item) => sum + detail.abilities[item.key]! + abilityBonus(item.key), 0) / known.length) : null;
                const colorGain = known.length > 0 ? Math.round(known.reduce((sum, item) => sum + colorBonus.all + (colorBonus.perAbility[item.key] ?? 0), 0) / known.length) : 0;
                return (
                  <div key={group.key} className="mb-4 break-inside-avoid">
                    <p className="mb-1.5 flex items-baseline justify-between border-b border-line pb-1.5">
                      <span className="text-[15px] font-bold">{group.label}</span>
                      <span>
                        <span className="num text-2xl text-fg">{average ?? "-"}</span>
                        {average !== null && colorGain > 0 && <span className="num ml-1 text-sm text-up">+{colorGain}</span>}
                      </span>
                    </p>
                    <ul className="space-y-1">
                      {group.items.map((item) => {
                        const raw = detail.abilities[item.key];
                        const value = raw === undefined ? null : raw + abilityBonus(item.key);
                        const colorPart = colorBonus.all + (colorBonus.perAbility[item.key] ?? 0);
                        return (
                          <li key={item.key} className="flex items-center gap-2 text-sm">
                            <span className="w-24 shrink-0 text-fg-2">{item.label}</span>
                            <span className="h-1 flex-1 rounded-full bg-raised">
                              <span className="block h-1 rounded-full bg-data" style={{ width: `${value === null ? 0 : Math.min(100, (value / 160) * 100)}%` }} />
                            </span>
                            <span className="tabular w-8 text-right font-semibold text-fg">{value ?? "-"}</span>
                            <span className={`tabular w-7 text-xs ${colorBonus.perAbility[item.key] ? "font-bold text-up" : "text-up/70"}`}>{value !== null && colorPart > 0 ? `+${colorPart}` : ""}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Usage detail={detail} />
        <Prices detail={detail} grade={grade} />
      </div>



      <p className="text-xs text-faint">
        선수 정보: FC 온라인 인벤(수집 {formatKst(detail.infoUpdatedAt)} KST). 경기 기록: 이 서비스가 수집한 경기 기준. Data based on NEXON Open API.
      </p>
    </div>
  );
}

function Header({ detail, bonus, grade, adaptation }: { detail: PlayerDetail; bonus: number; grade: number; adaptation: number }) {
  const stars = (count: number | null) => (count === null ? "-" : "★".repeat(count) + "☆".repeat(Math.max(0, 5 - count)));
  // 소속 이력은 오래된 순으로 한 줄에 둔다(팀컬러 판정의 근거).
  const clubs = [...detail.clubs].sort((a, b) => a.fromYear - b.fromYear);
  return (
    <section className="panel flex flex-wrap items-center gap-x-6 gap-y-4">
      <div className="relative shrink-0">
        <PlayerFace spid={detail.spid} name={detail.name} size={120} className="!rounded-2xl border border-line-strong" />
        <div className="absolute -bottom-2 -right-3 flex flex-col items-center rounded-lg border border-line-strong bg-surface px-2 py-1 shadow-sm">
          <p className="num text-[26px] text-brand-ink">{detail.mainOvr === null ? "-" : detail.mainOvr + bonus}</p>
          <p className="text-[11px] font-bold text-muted">{detail.mainPosition === null ? "?" : positionName(detail.mainPosition)}</p>
        </div>
      </div>
      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-2xl font-bold tracking-tight md:text-[28px] md:leading-9">{detail.name}</h1>
          {detail.otherSeasons.length > 0 ? (
            <SeasonSelect current={{ spid: detail.spid, season: detail.season, mainOvr: detail.mainOvr }} options={detail.otherSeasons} grade={grade} adaptation={adaptation} />
          ) : (
            detail.season && <span className="rounded-lg bg-raised px-2.5 py-1 text-sm font-semibold text-warn">{detail.season}</span>
          )}
        </div>
        <dl className="flex flex-wrap gap-x-5 gap-y-1.5 text-[15px]">
          <Fact label="급여" value={detail.salary === null ? "-" : String(detail.salary)} strong />
          <Fact label="국적" value={detail.nation ?? "-"} />
          <Fact label="키·몸무게" value={detail.heightCm ? `${detail.heightCm}cm · ${detail.weightKg ?? "-"}kg` : "-"} />
          <Fact label="개인기" value={stars(detail.skillMoves)} />
          <Fact label="주발" value={`왼 ${detail.leftFoot ?? "-"} · 오 ${detail.rightFoot ?? "-"}`} />
        </dl>
        {clubs.length > 0 && (
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
            <span className="text-xs text-faint">소속 이력</span>
            {clubs.map((club, index) => (
              <span key={`${club.club}-${club.fromYear}`} className="text-fg-2" title={`${club.fromYear}~${club.toYear ?? "현재"}${club.isLoan ? " (임대)" : ""}`}>
                {index > 0 && <span className="mr-2 text-faint">›</span>}
                {club.club}
                {club.isLoan && <span className="ml-0.5 text-xs text-warn">임대</span>}
              </span>
            ))}
          </div>
        )}
        {detail.traits.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="특성">
            {detail.traits.map((trait) => <li key={trait} className="rounded-md bg-raised px-2 py-0.5 text-xs text-fg">{trait}</li>)}
          </ul>
        )}
      </div>
    </section>
  );
}

function Fact({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-xs text-faint">{label}</dt>
      <dd className={strong ? "num text-xl text-fg" : "font-semibold text-fg"}>{value}</dd>
    </div>
  );
}

function Usage({ detail }: { detail: PlayerDetail }) {
  return (
    <section className="panel" aria-label="FC 온라인 출전 기록">
      <h2 className="panel-title mb-3">FC 온라인 출전 기록</h2>
      {detail.stats.length === 0 ? (
        <p className="text-sm text-muted">수집한 경기에서 선발로 뛴 기록이 없습니다.</p>
      ) : (
        <div className="scroll-row overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs text-muted">
              <tr><th className="py-1">모드</th><th className="text-right">출전</th><th className="text-right">사용 구단주</th><th className="text-right">평점</th><th className="text-right">경기당 골</th><th className="text-right">경기당 도움</th><th className="text-right">승률</th><th className="pl-4">주로 뛴 자리</th></tr>
            </thead>
            <tbody>
              {detail.stats.map((row) => (
                <tr key={row.matchType} className="border-t border-line">
                  <td className="py-1.5">{MODE_LABELS[row.matchType] ?? row.matchType}</td>
                  <td className="text-right">{row.appearances.toLocaleString()}</td>
                  <td className="text-right">{row.users.toLocaleString()}</td>
                  <td className="text-right">{row.avgRating?.toFixed(2) ?? "-"}</td>
                  <td className="text-right">{row.goalsPerGame?.toFixed(2) ?? "-"}</td>
                  <td className="text-right">{row.assistsPerGame?.toFixed(2) ?? "-"}</td>
                  <td className="text-right">{row.winRate === null ? "-" : `${row.winRate.toFixed(1)}%`}</td>
                  <td className="pl-4 text-fg-2">{row.positions.map((position) => `${positionName(position.position)} ${position.games}`).join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Explain>
        <p>이 서비스가 수집한 FC 온라인 경기에서 이 카드가 선발로 뛴 기록입니다. 몰수 경기와 교체 대기는 뺍니다.</p>
      </Explain>
    </section>
  );
}

function Prices({ detail, grade }: { detail: PlayerDetail; grade: number }) {
  return (
    <section className="panel" aria-label="시세">
      <h2 className="panel-title">강화 단계별 시세</h2>
      {detail.prices.length === 0 ? (
        <p className="mt-2 text-sm text-muted">시세 정보가 없습니다.</p>
      ) : (
        <ul className="stat-strip mt-2.5 sm:grid-cols-4 xl:grid-cols-3">
          {detail.prices.map((price) => (
            <li
              key={price.grade}
              aria-current={price.grade === grade ? "true" : undefined}
              className={`flex items-baseline justify-between !py-2.5 ${price.grade === grade ? `!bg-raised ring-1 ring-inset ${gradeRing(price.grade)}` : ""}`}
            >
              <span className={`tabular text-sm font-bold ${gradeText(price.grade)}`}>+{price.grade}</span>
              <span className="num text-xl text-fg">{formatBp(price.price)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
