import { FormationMap } from "@/components/FormationMap";
import Link from "next/link";
import { AnalysisPanel } from "@/components/AnalysisPanel";
import { ConcededDiagnosis, TacticPanel } from "@/components/ConcededDiagnosis";
import { DiagnosisPanel, SquadUpgrade } from "@/components/DiagnosisPanel";
import { MatchList } from "@/components/MatchList";
import { ModeTabs } from "@/components/ModeTabs";
import { OfficialDiagnosis } from "@/components/OfficialDiagnosis";
import { Tabs } from "@/components/Tabs";
import { classifyLoss, type LossFactor } from "@/lib/loss-factors";
import { buildFindings, comparable, MIN_CONCEDED_BASE, MIN_CONCEDED_GAMES, recruitTargets, tacticAdvice } from "@/lib/conceded";
import { getAfterLossRecord, getCandidates, getManagerStyleRows, getConcededProfile, getControllerRecords, getLineupCards, getLossBaselines, getMatchRows, getPendingDetailCount, getPositionMistakes, getRoleStats, getShotZones, getStyleProfile, getTeamColorRules, getTraitDictionary, getUsedCards, MIN_POSITION_BASE } from "@/lib/official";
import { explainRecommendation, rankByEvidence } from "@/lib/recruit-explain";
import { judgeManagerStyle, managerStyleAdvice } from "@/lib/manager-style";
import { ManagerStyleDiagnosis } from "@/components/ManagerStyleDiagnosis";
import { activeTeamColors, canCompete, DEFAULT_SALARY_CAP, recommendForSlot, strongStyles } from "@/lib/recommendation";
import {
  MIN_SLOT_SAMPLE,
  getDivisionRecords,
  getGlobalFirstGoal,
  getGoalPeriods,
  getPeerComparison,
  getPlayStyle,
  getPlayerImpact,
  getSquadUpgrades,
  getTimeOfDay,
  getUserFirstGoal,
  getUserMatchups,
  getWinConditions,
  getWinLossProfile,
  type GoalPeriod,
} from "@/lib/analytics";
import { getPool } from "@/lib/db";
import { formatKst } from "@/lib/format";
import { parseMode } from "@/lib/modes";
import { getNexon } from "@/lib/nexon-server";
import { getRecentMatches, getRecentSummary, getUser } from "@/lib/queries";
import { getStoredUser, resolveUser, SYNC_INTERVAL_MINUTES, type ResolveStatus } from "@/lib/sync";
import { SyncStatus } from "@/components/SyncStatus";
import { peerBand, tierRangeLabel, type TierRange } from "@/lib/tiers";
import type { Pool } from "mysql2/promise";

const NOTICES: Partial<Record<ResolveStatus, string>> = {
  limit: "오늘 넥슨 API 호출 한도에 도달해 저장된 데이터를 표시합니다.",
  api_error: "넥슨 API에 연결하지 못해 저장된 데이터를 표시합니다.",
};

const NO_USER: Partial<Record<ResolveStatus, string>> = {
  limit: "오늘 넥슨 API 호출 한도에 도달해 새 유저를 조회할 수 없습니다.",
  api_error: "넥슨 API에 연결하지 못했고 저장된 데이터도 없습니다.",
};

const MIN_PLAYER_GAMES = 5;

const MIN_CONDITION_GAMES = 30;

/** 내 구간 기준 승리 조건. 표본이 모자라면 전 등급으로 대신하고 범위를 함께 돌려준다. */
async function conditionsForBand(pool: Pool, matchType: number, band: TierRange | null) {
  if (band) {
    const conditions = await getWinConditions(pool, matchType, band);
    if (conditions.some((row) => row.games >= MIN_CONDITION_GAMES)) return { conditions, scope: tierRangeLabel(band) };
  }
  return { conditions: await getWinConditions(pool, matchType), scope: tierRangeLabel(null) };
}

/** 내 구간 기준 스쿼드 비교. 한 자리도 비교할 수 없으면 전 등급으로 대신하고 범위를 함께 돌려준다. */
async function squadForBand(pool: Pool, userId: string, matchType: number, band: TierRange | null) {
  if (band) {
    const squad = await getSquadUpgrades(pool, userId, matchType, MIN_PLAYER_GAMES, MIN_SLOT_SAMPLE, band);
    if (squad.some((slot) => slot.gap !== null)) return { squad, scope: tierRangeLabel(band) };
  }
  return { squad: await getSquadUpgrades(pool, userId, matchType, MIN_PLAYER_GAMES), scope: tierRangeLabel(null) };
}

const DIAGNOSIS_MATCH_LIMIT = 100;
const MIN_CANDIDATE_APPEARANCES = 5;
const RECOMMEND_LIMIT = 3;
const RECOMMEND_POOL = 10;

function parseCap(value: string | string[] | undefined): number {
  const cap = typeof value === "string" ? Number(value) : NaN;
  return Number.isInteger(cap) && cap >= 1 && cap <= 999 ? cap : DEFAULT_SALARY_CAP;
}

/** 진단(실점·패인·미스)과, 그 결과에 맞춘 영입·전술 권유. 감독모드와 공식경기가 같은 흐름이다. */
async function loadDiagnosis(
  pool: Pool,
  userId: string,
  nickname: string,
  band: TierRange | null,
  cap: number,
  mode: { key: string; label: string; matchType: number },
  keepColor: boolean,
  periods: GoalPeriod[],
) {
  const matchType = mode.matchType;
  // 구간 기준 미스·실점 조회도 다른 조회를 기다리지 않고 함께 시작한다(서로 의존하지 않는다).
  const [rows, baselines, lineup, rules, profile, pendingGames, usedCards, shotZones, streaks, controllers, bandMistakes, bandConceded] = await Promise.all([
    getMatchRows(pool, userId, matchType, DIAGNOSIS_MATCH_LIMIT),
    getLossBaselines(pool, matchType),
    getLineupCards(pool, userId, matchType),
    getTeamColorRules(pool),
    getStyleProfile(pool, userId, matchType),
    getPendingDetailCount(pool, userId, matchType),
    getUsedCards(pool, userId, matchType),
    getShotZones(pool, userId, matchType),
    getAfterLossRecord(pool, userId, matchType),
    getControllerRecords(pool, userId, matchType),
    getPositionMistakes(pool, userId, matchType, band),
    getConcededProfile(pool, userId, matchType, band),
  ]);

  // 구간 기준이 모자라면 전 등급으로 대신하고 범위를 함께 쓴다.
  let mistakes = bandMistakes;
  let mistakeScope = tierRangeLabel(band);
  if (band && mistakes.every((row) => row.baseGames < MIN_POSITION_BASE)) {
    mistakes = await getPositionMistakes(pool, userId, matchType, null);
    mistakeScope = tierRangeLabel(null);
  }
  let conceded = bandConceded;
  let concededScope = tierRangeLabel(band);
  if (band && (conceded.base?.games ?? 0) < MIN_CONCEDED_BASE) {
    conceded = await getConcededProfile(pool, userId, matchType, null);
    concededScope = tierRangeLabel(null);
  }

  const findings = buildFindings(conceded, matchType);
  const colors = activeTeamColors(lineup, rules);
  const styles = profile ? strongStyles(profile) : [];
  const targets = recruitTargets(findings, mistakes, lineup);
  const [candidates, traitDictionary] = await Promise.all([
    getCandidates(
      pool,
      userId,
      matchType,
      targets.map(({ slot }) => slot.position),
      (candidate) => targets.some(({ slot }) => canCompete(slot, candidate)),
    ),
    getTraitDictionary(pool),
  ]);
  // 자리마다 추천 후보를 고른 뒤, 그 후보들의 실전 기록(같은 역할)을 불러 추천 이유·예상되는 변화·감수할 점을 만든다.
  const plans = await Promise.all(
    targets.map(async ({ slot, reason, focus }) => {
      // 후보를 넉넉히 뽑은 뒤 실전 근거로 다시 줄 세운다(rankByEvidence): 지금 카드보다 못한 같은 선수 다른 시즌 카드는 빼고,
      // 이 역할의 실전 기록이 없는 후보는 감점한다.
      const ranked = recommendForSlot({ slot, lineup, candidates, salaryCap: cap, color: keepColor ? colors[0] ?? null : null, styles, minAppearances: MIN_CANDIDATE_APPEARANCES, focus, limit: RECOMMEND_POOL });
      const spids = ranked.recommendations.map((recommendation) => recommendation.candidate.spid);
      const roleStats = spids.length > 0 ? await getRoleStats(pool, userId, matchType, slot, spids) : { cards: [], mine: null, base: null };
      const output = {
        ...ranked,
        recommendations: rankByEvidence(slot, ranked.recommendations, roleStats, RECOMMEND_LIMIT),
      };
      const explanations = Object.fromEntries(
        output.recommendations.map((recommendation) => [
          recommendation.candidate.spid,
          explainRecommendation({ slot, candidate: recommendation.candidate, focus: focus ?? null, styles, traits: traitDictionary, stats: roleStats, matchType }),
        ]),
      );
      return { slot, reason, focus: focus?.label ?? null, output, explanations };
    }),
  );
  // 감독모드는 전술 설정이 만드는 경기 방식(플레이 스타일)을 다른 감독모드 구단주와 비교해 전술 권유에 더한다.
  // 감독모드에서는 점유율이 높을수록 승률이 낮았으므로 상대 점유율의 "볼 점유" 규칙은 쓰지 않는다.
  const managerStyle = mode.key === "manager" ? judgeManagerStyle(userId, await getManagerStyleRows(pool, matchType)) : null;
  const advice = tacticAdvice(findings, mistakes, managerStyleAdvice(managerStyle), mode.key === "manager" ? ["oppPossession"] : []);

  const factors: Record<string, LossFactor[]> = {};
  for (const row of rows) if (row.result === "LOSE") factors[row.matchId] = classifyLoss(row, baselines);

  const props = {
    nickname,
    rows,
    baselines,
    mistakes,
    mistakeScope,
    lineup,
    plans,
    colors,
    styles,
    styleGames: profile?.games ?? 0,
    salaryCap: cap,
    mode: mode.key,
    modeLabel: mode.label,
    pendingGames,
    keepColor,
    usedCards,
    shotZones,
    streaks,
    controllers,
  };

  return {
    factors,
    concededShortage: comparable(conceded)
      ? null
      : `실점 진단: 내 경기 ${conceded.mine?.games ?? 0} (${MIN_CONCEDED_GAMES} 필요) · 비교 경기 ${conceded.base?.games ?? 0} (${MIN_CONCEDED_BASE} 필요)`,
    conceded: (
      <>
        <ConcededDiagnosis profile={conceded} findings={findings} periods={periods} zones={shotZones} scope={concededScope} />
        {mode.key === "manager" && <ManagerStyleDiagnosis style={managerStyle} games={rows.length} />}
      </>
    ),
    main: <OfficialDiagnosis {...props} />,
    more: <OfficialDiagnosis {...props} part="more" />,
    advice: (
      <>
        <OfficialDiagnosis {...props} part="recruit" />
        <TacticPanel profile={conceded} advice={advice} aiControlled={mode.key === "manager"} />
      </>
    ),
  };
}

function decodeNickname(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

interface PageProps {
  params: Promise<{ nickname: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function UserPage({ params, searchParams }: PageProps) {
  const nickname = decodeNickname((await params).nickname);
  const query = await searchParams;
  const mode = parseMode(query.mode);
  const pool = getPool();
  // 저장된 경기가 있는 구단주는 API를 부르지 않고 저장된 데이터를 먼저 보여 준다. 새 경기는 "동기화" 버튼으로 받는다.
  // 처음 검색하는 닉네임만 바로 API로 불러온다.
  const { status, userId, nextSyncAt } = (await getStoredUser(pool, nickname, mode.matchType)) ?? (await resolveUser(pool, getNexon(), nickname, mode.matchType));
  const user = userId ? await getUser(pool, userId, mode.matchType) : null;

  if (!user) {
    return (
      <div className="py-20 text-center">
        <h1 className="text-xl font-bold">{nickname}</h1>
        <p className="mt-2 text-muted">{NO_USER[status] ?? "해당 닉네임의 구단주를 찾을 수 없습니다."}</p>
      </div>
    );
  }

  const band = peerBand(user.currentDivision);
  // 진단은 득점 시간대(periods)만 있으면 되므로 아래 통계 조회를 기다리지 않고 바로 시작한다.
  const periodsPromise = getGoalPeriods(pool, user.userId, mode.matchType);
  const diagnosisPromise = periodsPromise.then((periods) => loadDiagnosis(pool, user.userId, user.nickname, band, parseCap(query.cap), mode, query.color !== "none", periods));
  const [summary, matches, timeOfDay, firstGoal, globalFirstGoal, playStyle, matchups, profile, periods, impact, squadResult, conditionResult, peers, divisions] = await Promise.all([
    getRecentSummary(pool, user.userId, mode.matchType),
    getRecentMatches(pool, user.userId, 20, mode.matchType),
    getTimeOfDay(pool, user.userId, mode.matchType),
    getUserFirstGoal(pool, user.userId, mode.matchType),
    getGlobalFirstGoal(pool, mode.matchType),
    getPlayStyle(pool, user.userId, mode.matchType),
    getUserMatchups(pool, user.userId, mode.matchType),
    getWinLossProfile(pool, user.userId, mode.matchType),
    periodsPromise,
    getPlayerImpact(pool, user.userId, mode.matchType, MIN_PLAYER_GAMES),
    squadForBand(pool, user.userId, mode.matchType, band),
    conditionsForBand(pool, mode.matchType, band),
    band ? getPeerComparison(pool, user.userId, mode.matchType, band) : null,
    getDivisionRecords(pool, user.userId, mode.matchType),
  ]);
  const notice = NOTICES[status];
  const totalGames = user.wins + user.draws + user.losses;
  const diagnosis = await diagnosisPromise;

  return (
    <div className="space-y-4">
      {notice && <p role="status" className="notice-warn">{notice}</p>}

      <section className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="break-all text-2xl font-bold leading-8 tracking-tight md:text-[28px] md:leading-9">{user.nickname}</h1>
          <dl className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <div className="flex gap-1.5">
              <dt className="text-muted">{mode.label} 현재 등급</dt>
              <dd className="font-semibold text-brand-ink">{user.currentTier ?? "정보 없음"}</dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="text-muted">역대 최고</dt>
              <dd className="font-medium text-fg">{user.highestTier ?? "정보 없음"}</dd>
            </div>
          </dl>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ModeTabs basePath={`/users/${encodeURIComponent(user.nickname)}`} current={mode.key} />
          <Link href={`/users/${encodeURIComponent(user.nickname)}/plans?mode=${mode.key}`} className="btn btn-secondary h-9">
            스쿼드 플래너
          </Link>
          <div className="flex flex-col items-end gap-0.5 text-[11px] text-faint">
            <SyncStatus nickname={user.nickname} mode={mode.key} nextSyncAt={nextSyncAt ?? null} intervalMinutes={SYNC_INTERVAL_MINUTES} />
            <p>마지막 동기화 {formatKst(user.lastSyncedAt)} (KST)</p>
          </div>
        </div>
      </section>

      {summary.games === 0 ? (
        <p className="panel py-12 text-center text-muted">수집된 {mode.label} 경기가 없습니다.</p>
      ) : (
        <>
          <section className="stat-strip stat-center md:grid-cols-3" aria-label="최근 경기 요약">
            <div>
              <p className="stat-label">최근 {summary.games}경기 승률</p>
              <div className="mt-1.5 flex flex-wrap items-baseline justify-center gap-x-3 gap-y-1">
                <p className="num text-[28px] text-fg">{summary.winRate.toFixed(1)}%</p>
                <p className="tabular text-sm text-muted" aria-label={`${summary.wins}승 ${summary.draws}무 ${summary.losses}패`}>
                  <span className="font-semibold text-win">{summary.wins}</span>승 <span className="font-semibold text-draw">{summary.draws}</span>무 <span className="font-semibold text-loss">{summary.losses}</span>패
                </p>
              </div>
              {totalGames > summary.games && <p className="stat-note mt-1">수집된 경기 통산 {user.wins}승 {user.draws}무 {user.losses}패</p>}
            </div>
            <div>
              <p className="stat-label">선호 포메이션</p>
              <div className="mt-1.5 flex items-center justify-center gap-3">
                {summary.preferredFormation && <FormationMap formation={summary.preferredFormation} width={26} />}
                <p className="num text-[28px] text-fg">{summary.preferredFormation ?? "-"}</p>
              </div>
            </div>
            <div className="col-span-2 md:col-span-1">
              <p className="stat-label">최근 폼 (최신순)</p>
              <p className="mt-2 flex justify-center gap-1">
                {matches.slice(0, 5).map((match) => (
                  <span key={match.matchId} className={`flex h-7 w-7 items-center justify-center rounded-md text-xs font-bold ${FORM_STYLE[match.result]}`}>
                    {FORM_LABEL[match.result]}
                  </span>
                ))}
              </p>
            </div>
          </section>

          <Tabs
            initial={query.tab === "diagnosis" ? 1 : query.tab === "analysis" ? 2 : 0}
            tabs={[
              { label: "최근 경기", content: <MatchList matches={matches} focusUserId={user.userId} lossFactors={diagnosis.factors} /> },
              {
                label: "진단",
                content: (
                  <DiagnosisPanel
                    modeLabel={mode.label}
                    aiControlled={mode.key === "manager"}
                    profile={profile}
                    impact={impact}
                    conditions={conditionResult.conditions}
                    conditionScope={conditionResult.scope}
                    peers={peers}
                    peerScope={tierRangeLabel(band)}
                    divisions={divisions}
                    conceded={diagnosis.conceded}
                    concededShortage={diagnosis.concededShortage}
                    official={diagnosis.main}
                    officialMore={diagnosis.more}
                  />
                ),
              },
              {
                label: "분석",
                content: (
                  <AnalysisPanel
                    nickname={user.nickname}
                    totalGames={user.wins + user.draws + user.losses}
                    modeLabel={mode.label}
                    aiControlled={mode.key === "manager"}
                    timeOfDay={timeOfDay}
                    firstGoal={firstGoal}
                    globalFirstGoal={globalFirstGoal}
                    playStyle={playStyle}
                    matchups={matchups}
                    advice={diagnosis.advice}
                    extra={mode.key === "manager" ? <SquadUpgrade squad={squadResult.squad} modeLabel={mode.label} scope={squadResult.scope} /> : undefined}
                  />
                ),
              },
            ]}
          />
        </>
      )}
    </div>
  );
}

const FORM_LABEL = { WIN: "승", DRAW: "무", LOSE: "패" } as const;
const FORM_STYLE = {
  WIN: "bg-win-fill text-white",
  DRAW: "bg-draw-fill text-white",
  LOSE: "bg-loss-fill text-white",
} as const;
