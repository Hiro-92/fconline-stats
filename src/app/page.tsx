import { MoreRows } from "@/components/Disclosure";
import { Explain, Section } from "@/components/Explain";
import { FormationMap } from "@/components/FormationMap";
import { MatchupGrid } from "@/components/Matchups";
import { ModeTabs } from "@/components/ModeTabs";
import { TeamColorRanking, TierMetaSummary } from "@/components/TierMetaSection";
import { TierTabs } from "@/components/TierTabs";
import { WinConditions } from "@/components/WinConditions";
import { getFormationUsage, getGlobalFirstGoal, getGlobalMatchups, getTierMatchCount, getWinConditions } from "@/lib/analytics";
import { getPool } from "@/lib/db";
import { formatKst } from "@/lib/format";
import { parseMode } from "@/lib/modes";
import { getTierMetaCached } from "@/lib/meta";
import { getLeaderboards } from "@/lib/queries";
import { parseTier, tierRangeLabel } from "@/lib/tiers";

export const dynamic = "force-dynamic";

const MIN_SAMPLE_GAMES = 30;

export default async function HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const tier = parseTier(params.tier);
  const pool = getPool();
  const [boards, matchups, firstGoal, conditions, tierUsage, tierGames, meta] = await Promise.all([
    getLeaderboards(pool, 10, mode.matchType),
    getGlobalMatchups(pool, mode.matchType, tier),
    getGlobalFirstGoal(pool, mode.matchType, tier),
    getWinConditions(pool, mode.matchType, tier),
    tier ? getFormationUsage(pool, mode.matchType, tier) : null,
    tier ? getTierMatchCount(pool, mode.matchType, tier) : null,
    getTierMetaCached(pool, mode.matchType, tier),
  ]);
  // 리더보드 표는 전 등급으로 미리 집계해 둔 값이므로, 구간을 고르면 포메이션 표는 바로 계산한다.
  const metaFormations = tierUsage
    ? tierUsage.filter((row) => row.games >= MIN_SAMPLE_GAMES).slice(0, 10).map((row, index) => ({ ...row, rankNo: index + 1 }))
    : boards.formations;
  const scopeLabel = tier ? tierRangeLabel(tier) : "전 등급";

  const formationRows = metaFormations.map((row) => (
    <tr key={row.formation}>
      <td className="num text-base text-faint">{row.rankNo}</td>
      <td>
        <span className="flex items-center gap-2.5 font-semibold">
          <FormationMap formation={row.formation} width={15} />
          {row.formation}
        </span>
      </td>
      <td className="text-right text-fg-2">{row.games.toLocaleString()}</td>
      <td className="text-right font-semibold">{row.winRate.toFixed(1)}%</td>
    </tr>
  ));

  return (
    <div className="space-y-4">
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold leading-7 tracking-tight md:text-2xl">{mode.label} 메타 분석</h1>
            <p className="mt-1.5 text-sm text-muted">
              수집 <span className="tabular font-semibold text-fg-2">{boards.totalMatches.toLocaleString()}</span>경기 · 집계 {formatKst(boards.computedAt)} (KST)
            </p>
          </div>
          <ModeTabs basePath="/" current={mode.key} extra={tier ? { tier: tier.key } : undefined} />
        </div>
        <TierTabs basePath="/" mode={mode.key} current={tier?.key ?? null} />
        {tierGames !== null && (
          <Explain label={`${scopeLabel} 집계 기준`}>
            <p>{scopeLabel}: 두 팀 모두 이 구간인 {tierGames.toLocaleString()}경기를 집계합니다. 등급 기록이 없는 경기는 빠지고, 승률 리더보드는 전 등급 기준입니다.</p>
          </Explain>
        )}
      </section>

      <TierMetaSummary meta={meta} scopeLabel={scopeLabel} modeLabel={mode.label} />

      {/* 클럽 팀컬러 · 국가 팀컬러 · 메타 포메이션을 같은 폭으로 나란히 둔다(좌우 대칭). */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <TeamColorRanking kind="club" meta={meta} scopeLabel={scopeLabel} modeLabel={mode.label} />
        <TeamColorRanking kind="nation" meta={meta} scopeLabel={scopeLabel} modeLabel={mode.label} />
        <section className="panel flex flex-col">
          <h2 className="panel-title mb-3">메타 포메이션</h2>
          {metaFormations.length === 0 ? (
            <Empty />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col" className="w-12">순위</th>
                  <th scope="col">포메이션</th>
                  <th scope="col" className="text-right">경기</th>
                  <th scope="col" className="text-right">승률</th>
                </tr>
              </thead>
              <tbody>
                <MoreRows rows={formationRows} colSpan={4} />
              </tbody>
            </table>
          )}
          <Explain>
            <p>사용 횟수 순으로, {MIN_SAMPLE_GAMES}경기 이상인 포메이션만 셉니다. 집계 범위: {scopeLabel}.</p>
          </Explain>
        </section>

      </div>

      {/* 메타 핵심(팀컬러·포메이션·리더보드) 밖의 통계는 한 묶음으로 접어 둔다. */}
      <Section title="더 많은 통계" className="bg-surface">
        <div className="space-y-5">
          <div>
            <h3 className="mb-1 text-sm font-semibold text-fg">포메이션 상성</h3>
            <p className="mb-3 text-xs text-muted">내 포메이션(행)이 상대(열)를 만났을 때의 우위 · 파랑 우세, 빨강 열세</p>
            <MatchupGrid matchups={matchups} />
          </div>
          <div>
            <h3 className="mb-1 text-sm font-semibold text-fg">{mode.label} 승리 조건</h3>
            <p className="mb-3 text-xs text-muted">이 지표에서 앞서면 이만큼 이겼습니다</p>
            <WinConditions conditions={conditions} modeLabel={mode.label} scopeLabel={scopeLabel} bare />
          </div>
          <div>
            <h3 className="mb-3 text-sm font-semibold text-fg">선제골</h3>
            <div className="stat-strip stat-center md:grid-cols-2" aria-label="선제골 통계">
              <GoalStat label="선제 득점 시 승률" stat={firstGoal.scoredFirst} />
              <GoalStat label="선제 실점 시 역전 승률" stat={firstGoal.concededFirst} />
            </div>
          </div>
        </div>
      </Section>
    </div>
  );
}

function GoalStat({ label, stat }: { label: string; stat: { games: number; winRate: number } }) {
  const short = stat.games < MIN_SAMPLE_GAMES;
  return (
    <div>
      <p className="stat-label">{label}</p>
      <p className={`num mt-1.5 ${short ? "text-2xl text-faint" : "text-[28px] text-fg"}`}>{goalRate(stat)}</p>
      <p className="stat-note tabular mt-1">{stat.games.toLocaleString()}경기</p>
    </div>
  );
}

/** 등급 구간을 고르면 표본이 크게 줄 수 있어, 적은 표본의 승률은 숫자로 보여 주지 않는다. */
function goalRate(stat: { games: number; winRate: number }): string {
  return stat.games < MIN_SAMPLE_GAMES ? "표본 부족" : `${stat.winRate.toFixed(1)}%`;
}

function Empty() {
  return <p className="py-8 text-center text-sm text-muted">아직 집계된 데이터가 없습니다.</p>;
}
