// 분석 SQL(sql/analytics)을 실행하고 화면에 쓸 형태로 바꾼다. 모든 지표는 모드(matchType)별로 집계한다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { selectBestEleven, type BestSlot } from "./best-eleven";
import { meanOf, sampleSdOf, subtractSums, toSums, type Sums } from "./moments";
import { cachedRows, sameVersion } from "./query-cache";
import type { TierRange } from "./tiers";

const cache = new Map<string, string>();

function sql(name: string): string {
  let text = cache.get(name);
  if (text === undefined) {
    text = readFileSync(join(process.cwd(), "sql", "analytics", `${name}.sql`), "utf8");
    cache.set(name, text);
  }
  return text;
}

async function run(pool: Pool, name: string, params: unknown[] = []): Promise<RowDataPacket[]> {
  // 무거운 집계는 데이터가 바뀌지 않았으면 저장된 결과를 쓴다(query-cache.ts).
  return cachedRows(pool, name, params, async () => {
    const [rows] = await pool.query<RowDataPacket[]>(sql(name), params);
    return rows;
  });
}

function percent(part: number, total: number): number {
  return total === 0 ? 0 : (100 * part) / total;
}

/** `(? IS NULL OR d.division BETWEEN ? AND ?)`의 인자. 구간이 없으면 조건이 항상 참이다. */
function oneTeam(range: TierRange | null): (number | null)[] {
  return range ? [range.from, range.from, range.to] : [null, null, null];
}

/** `(? IS NULL OR (a.division BETWEEN ? AND ? AND b.division BETWEEN ? AND ?))`의 인자. */
function bothTeams(range: TierRange | null): (number | null)[] {
  return range ? [range.from, range.from, range.to, range.from, range.to] : [null, null, null, null, null];
}

/** 두 팀 모두 등급 구간 안인 경기 수 */
export async function getTierMatchCount(pool: Pool, matchType: number, range: TierRange): Promise<number> {
  const [row] = await run(pool, "tier_match_count", [matchType, range.from, range.to, range.from, range.to]);
  return Number(row.games);
}

export interface Matchup {
  myFormation: string;
  oppFormation: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  /** 승률 − 패율. 무승부가 있어도 0이 중립이고, 상대 시점의 값과 부호만 반대다. */
  advantage: number;
}

function toMatchup(row: RowDataPacket): Matchup {
  const games = Number(row.games);
  const wins = Number(row.wins);
  const losses = Number(row.losses);
  return {
    myFormation: row.my_formation,
    oppFormation: row.opp_formation,
    games,
    wins,
    draws: Number(row.draws),
    losses,
    winRate: percent(wins, games),
    advantage: percent(wins - losses, games),
  };
}

export async function getGlobalMatchups(pool: Pool, matchType: number, range: TierRange | null = null): Promise<Matchup[]> {
  return (await run(pool, "formation_matchup_global", [matchType, ...bothTeams(range)])).map(toMatchup);
}

export async function getUserMatchups(pool: Pool, userId: string, matchType: number): Promise<Matchup[]> {
  return (await run(pool, "formation_matchup_user", [userId, matchType])).map(toMatchup);
}

export type TimeBand = "DAWN" | "MORNING" | "AFTERNOON" | "NIGHT";

export interface WinRateBar<K> {
  key: K;
  games: number;
  wins: number;
  winRate: number;
}

export interface TimeOfDay {
  bands: WinRateBar<TimeBand>[];
  /** 1(일요일) ~ 7(토요일) */
  days: WinRateBar<number>[];
  /** 표본이 충분한 시간대가 2개 이상일 때 승률이 가장 높은 곳. 아니면 null. */
  goldenBand: TimeBand | null;
}

export const MIN_BAND_GAMES = 5;
const BANDS: TimeBand[] = ["DAWN", "MORNING", "AFTERNOON", "NIGHT"];
const DAYS = [1, 2, 3, 4, 5, 6, 7];

export async function getTimeOfDay(pool: Pool, userId: string, matchType: number): Promise<TimeOfDay> {
  const rows = await run(pool, "time_of_day", [userId, matchType]);

  function summarize<K>(key: K, match: (row: RowDataPacket) => boolean): WinRateBar<K> {
    const selected = rows.filter(match);
    const games = selected.reduce((sum, row) => sum + Number(row.games), 0);
    const wins = selected.reduce((sum, row) => sum + Number(row.wins), 0);
    return { key, games, wins, winRate: percent(wins, games) };
  }

  const bands = BANDS.map((band) => summarize(band, (row) => row.time_band === band));
  const days = DAYS.map((day) => summarize(day, (row) => Number(row.day_of_week) === day));
  // 비교 대상이 하나뿐이면 그 시간대가 "가장 좋다"고 말할 수 없다.
  const candidates = bands.filter((band) => band.games >= MIN_BAND_GAMES);
  const golden = candidates.length < 2
    ? null
    : candidates.reduce((best, band) => (band.winRate > best.winRate ? band : best));
  return { bands, days, goldenBand: golden?.key ?? null };
}

export interface GoalStat {
  games: number;
  wins: number;
  winRate: number;
}

export interface FirstGoal {
  scoredFirst: GoalStat;
  concededFirst: GoalStat;
}

function toFirstGoal(rows: RowDataPacket[]): FirstGoal {
  function stat(kind: string): GoalStat {
    const row = rows.find((candidate) => candidate.first_goal === kind);
    const games = Number(row?.games ?? 0);
    const wins = Number(row?.wins ?? 0);
    return { games, wins, winRate: percent(wins, games) };
  }
  return { scoredFirst: stat("SCORED"), concededFirst: stat("CONCEDED") };
}

export async function getUserFirstGoal(pool: Pool, userId: string, matchType: number): Promise<FirstGoal> {
  return toFirstGoal(await run(pool, "first_goal_user", [userId, matchType]));
}

export async function getGlobalFirstGoal(pool: Pool, matchType: number, range: TierRange | null = null): Promise<FirstGoal> {
  return toFirstGoal(await run(pool, "first_goal_global", [matchType, ...oneTeam(range)]));
}

export type StyleAxis = "dominance" | "attack" | "buildUp" | "pressing" | "defense" | "tempo";

export interface PlayStyle {
  games: number;
  /** 0~100. 50이 같은 모드의 수집 경기 평균이고 ±3 표준편차를 양 끝으로 한다. */
  axes: Record<StyleAxis, number>;
}

/** Z-Score를 0~100으로 바꾼다. 값이 없으면 평균(50)으로 둔다. */
export function zToScore(z: number | null): number {
  if (z === null || Number.isNaN(z)) return 50;
  return Math.min(100, Math.max(0, 50 + (z / 3) * 50));
}

export async function getPlayStyle(pool: Pool, userId: string, matchType: number): Promise<PlayStyle | null> {
  const [row] = await run(pool, "play_style", [matchType, userId]);
  const games = Number(row.games);
  if (games === 0) return null;
  const score = (value: unknown) => zToScore(value === null ? null : Number(value));
  return {
    games,
    axes: {
      dominance: score(row.dominance),
      attack: score(row.attack),
      buildUp: score(row.build_up),
      pressing: score(row.pressing),
      defense: score(row.defense),
      tempo: score(row.tempo),
    },
  };
}

export interface PlayerStat {
  spid: number;
  name: string | null;
  season: string | null;
  salary: number | null;
  appearances: number;
  avgRating: number;
}

function toPlayerStat(row: RowDataPacket): PlayerStat {
  return {
    spid: Number(row.spid),
    name: row.name,
    season: row.season,
    salary: row.salary,
    appearances: Number(row.appearances),
    avgRating: Number(row.avg_rating),
  };
}

export async function getPlayerUsage(pool: Pool, limit: number, matchType: number, range: TierRange | null = null): Promise<PlayerStat[]> {
  return (await run(pool, "player_usage", [matchType, ...oneTeam(range), limit])).map(toPlayerStat);
}

export type PlayerLine = "FW" | "MF" | "DF" | "GK";

export interface PlayerValue extends PlayerStat {
  line: PlayerLine;
  rankNo: number;
  valueIndex: number;
}

export interface PlayerUsageByLine extends PlayerStat {
  line: PlayerLine;
  rankNo: number;
}

/** 포지션별로 많이 출전한 선수. limit은 포지션마다 적용한다. */
export async function getPlayerUsageByLine(pool: Pool, limit: number, matchType: number, range: TierRange | null = null): Promise<PlayerUsageByLine[]> {
  return (await run(pool, "player_usage_by_line", [matchType, ...oneTeam(range), limit])).map((row) => ({
    ...toPlayerStat(row),
    line: row.line,
    rankNo: Number(row.rank_no),
  }));
}

/** 포지션별 가성비 순위. limit은 포지션마다 적용한다. */
export async function getPlayerValue(pool: Pool, minAppearances: number, limit: number, matchType: number, range: TierRange | null = null): Promise<PlayerValue[]> {
  return (await run(pool, "player_value", [matchType, ...oneTeam(range), minAppearances, limit])).map((row) => ({
    ...toPlayerStat(row),
    line: row.line,
    rankNo: Number(row.rank_no),
    valueIndex: Number(row.value_index),
  }));
}

export interface FormationUsage {
  formation: string;
  games: number;
  wins: number;
  winRate: number;
}

export async function getFormationUsage(pool: Pool, matchType: number, range: TierRange | null = null): Promise<FormationUsage[]> {
  return (await run(pool, "formation_usage", [matchType, ...oneTeam(range)])).map((row) => {
    const games = Number(row.games);
    const wins = Number(row.wins);
    return { formation: row.formation, games, wins, winRate: percent(wins, games) };
  });
}

export type WinConditionStat =
  | "effectiveShots" | "shots" | "shotAccuracy" | "possession" | "passRate" | "passTry" | "tackleTry" | "tackleRate" | "fewerFouls";

export interface WinCondition {
  stat: WinConditionStat;
  /** 지표가 갈린 경기 수 */
  games: number;
  leaderWins: number;
  leaderLosses: number;
  /** 지표에서 앞선 쪽의 승률 */
  winRate: number;
  /** 앞선 쪽 승률 − 패율 */
  advantage: number;
}

/** 지표에서 앞선 쪽이 얼마나 이겼는지를 효과가 큰 순으로 반환한다. */
export async function getWinConditions(pool: Pool, matchType: number, range: TierRange | null = null): Promise<WinCondition[]> {
  const rows = await run(pool, "win_conditions", [matchType, ...bothTeams(range)]);
  return rows
    .map((row) => {
      const games = Number(row.games);
      const leaderWins = Number(row.leader_wins);
      const leaderLosses = Number(row.leader_losses);
      return {
        stat: row.stat as WinConditionStat,
        games,
        leaderWins,
        leaderLosses,
        winRate: percent(leaderWins, games),
        advantage: percent(leaderWins - leaderLosses, games),
      };
    })
    .sort((a, b) => b.advantage - a.advantage);
}

export type WinLossStat =
  | "shots" | "effectiveShots" | "shotAccuracy" | "possession" | "passRate" | "passTry" | "tackleTry" | "tackleRate" | "fouls" | "oppShots" | "oppEffectiveShots";

const WIN_LOSS_STATS: WinLossStat[] = [
  "shots", "effectiveShots", "shotAccuracy", "possession", "passRate", "passTry", "tackleTry", "tackleRate", "fouls", "oppShots", "oppEffectiveShots",
];

export interface WinLossGap {
  stat: WinLossStat;
  winAvg: number;
  lossAvg: number;
  /** (이긴 경기 평균 − 진 경기 평균) ÷ 표준편차. 지표끼리 차이 크기를 비교하는 데 쓴다. */
  effect: number;
}

export interface WinLossProfile {
  wins: number;
  draws: number;
  losses: number;
  gaps: WinLossGap[];
}

/** 유저의 이긴 경기와 진 경기 차이를 효과 크기 순으로 반환한다. 승패가 한쪽뿐이면 gaps는 비어 있다. */
export async function getWinLossProfile(pool: Pool, userId: string, matchType: number): Promise<WinLossProfile> {
  const [row] = await run(pool, "user_win_loss", [userId, matchType]);
  const gaps: WinLossGap[] = [];
  for (const stat of WIN_LOSS_STATS) {
    const win = row[`win_${stat}`];
    const loss = row[`loss_${stat}`];
    const sd = Number(row[`sd_${stat}`]);
    if (win === null || loss === null || !(sd > 0)) continue;
    const winAvg = Number(win);
    const lossAvg = Number(loss);
    gaps.push({ stat, winAvg, lossAvg, effect: (winAvg - lossAvg) / sd });
  }
  gaps.sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
  return { wins: Number(row.wins ?? 0), draws: Number(row.draws ?? 0), losses: Number(row.losses ?? 0), gaps };
}

export interface GoalPeriod {
  /** 0: 0~15분, 1: 15~30분 … 5: 75~90분, 6: 90분 이후 */
  period: number;
  scored: number;
  conceded: number;
}

/** 15분 단위 득점과 실점. 기록이 없는 구간도 0으로 채운다. */
export async function getGoalPeriods(pool: Pool, userId: string, matchType: number): Promise<GoalPeriod[]> {
  const rows = await run(pool, "goal_periods", [userId, matchType, userId, matchType]);
  return [0, 1, 2, 3, 4, 5, 6].map((period) => {
    const row = rows.find((candidate) => Number(candidate.period) === period);
    return { period, scored: Number(row?.scored ?? 0), conceded: Number(row?.conceded ?? 0) };
  });
}

export interface PlayerImpact {
  spid: number;
  name: string | null;
  season: string | null;
  appearances: number;
  avgRating: number;
  wins: number;
  losses: number;
  winRating: number | null;
  lossRating: number | null;
  /** 이긴 경기 평점 − 진 경기 평점. 승패 기록이 모두 있어야 값이 있다. */
  drop: number | null;
}

/** 유저 선수별 승패 평점 차이. 진 경기에서 평점이 많이 떨어지는 순이다. */
export async function getPlayerImpact(pool: Pool, userId: string, matchType: number, minAppearances: number): Promise<PlayerImpact[]> {
  const rows = await run(pool, "player_impact", [userId, matchType, minAppearances]);
  return rows
    .map((row) => {
      const winRating = row.win_rating === null ? null : Number(row.win_rating);
      const lossRating = row.loss_rating === null ? null : Number(row.loss_rating);
      return {
        spid: Number(row.spid),
        name: row.name,
        season: row.season,
        appearances: Number(row.appearances),
        avgRating: Number(row.avg_rating),
        wins: Number(row.wins),
        losses: Number(row.losses),
        winRating,
        lossRating,
        drop: winRating === null || lossRating === null ? null : winRating - lossRating,
      };
    })
    .sort((a, b) => (b.drop ?? -Infinity) - (a.drop ?? -Infinity));
}

export const MIN_SLOT_SAMPLE = 30;

export interface SquadSlotPlayer {
  spid: number;
  name: string | null;
  season: string | null;
  salary: number | null;
  appearances: number;
  avgRating: number;
}

export interface SquadSlot {
  position: number;
  mine: SquadSlotPlayer;
  /** 표본이 충분할 때만 비교한다. */
  rated: boolean;
  /** 내 경기를 뺀, 같은 자리의 평균 평점. 비교 대상이 없으면 null이다. */
  slotAvg: number | null;
  /** 비교 대상이 된 출전 수 합계 */
  slotSample: number;
  /** 내 선수 평점 − 자리 평균. 내 선수나 비교 대상의 표본이 모자라면 null이다. */
  gap: number | null;
  alternatives: SquadSlotPlayer[];
}

/**
 * 최근 라인업의 자리별 진단. 내 선수 수치는 내 경기 기록이고, 기준은 내가 뛰지 않은 경기의 같은 자리 기록이다.
 * 대안은 표본이 충분하고 평점이 더 높으며, 급여를 아는 경우 내 선수 이하인 선수만 낸다.
 * 약한 자리부터 정렬하고, 표본이 모자란 자리는 뒤로 둔다. 비교 대상이 적으면 평균이 흔들리므로 판정하지 않는다.
 * range를 주면 그 등급 구간의 팀만 기준으로 삼는다.
 */
export async function getSquadUpgrades(
  pool: Pool,
  userId: string,
  matchType: number,
  minAppearances: number,
  minSlotSample = MIN_SLOT_SAMPLE,
  range: TierRange | null = null,
): Promise<SquadSlot[]> {
  const mine = await run(pool, "squad_latest", [userId, matchType, userId, matchType, userId]);
  if (mine.length === 0) return [];

  const positions = mine.map((row) => Number(row.position));
  const stats = await run(pool, "slot_stats", [matchType, ...oneTeam(range), positions, userId]);
  const lineup = new Set(mine.map((row) => Number(row.spid)));

  const toPlayer = (row: RowDataPacket): SquadSlotPlayer => ({
    spid: Number(row.spid),
    name: row.name,
    season: row.season,
    salary: row.salary,
    appearances: Number(row.appearances ?? 0),
    avgRating: Number(row.avg_rating ?? 0),
  });

  const slots = mine.map((row): SquadSlot => {
    const position = Number(row.position);
    const atSlot = stats.filter((stat) => Number(stat.position) === position);
    const player = toPlayer(row);
    const rated = player.appearances >= minAppearances;

    const slotAppearances = Number(atSlot[0]?.slot_appearances ?? 0);
    const slotAvg = slotAppearances > 0 ? Number(atSlot[0].slot_total) / slotAppearances : null;

    const alternatives = atSlot
      .map(toPlayer)
      .filter((candidate) => !lineup.has(candidate.spid) && candidate.appearances >= minAppearances)
      .filter((candidate) => !rated || candidate.avgRating > player.avgRating)
      .filter((candidate) => player.salary === null || candidate.salary === null || candidate.salary <= player.salary)
      .sort((a, b) => b.avgRating - a.avgRating)
      .slice(0, 3);

    const comparable = rated && slotAvg !== null && slotAppearances >= minSlotSample;
    return { position, mine: player, rated, slotAvg, slotSample: slotAppearances, gap: comparable ? player.avgRating - slotAvg : null, alternatives };
  });

  return slots.sort((a, b) => (a.gap ?? Infinity) - (b.gap ?? Infinity));
}

export interface BestEleven {
  formation: string;
  /** 대표 배치로 치른 경기 수 */
  lineupGames: number;
  slots: BestSlot[];
}

/** 포메이션의 대표 배치에서 자리별 평점이 가장 높은 선수를 고른다. 해당 경기가 없으면 null이다. */
export async function getBestEleven(pool: Pool, matchType: number, formation: string, minAppearances: number, range: TierRange | null = null): Promise<BestEleven | null> {
  const [lineup] = await run(pool, "best_eleven_lineup", [matchType, formation, ...oneTeam(range)]);
  if (!lineup) return null;

  const positions = String(lineup.arrangement).split(",").map(Number);
  const rows = await run(pool, "best_eleven_candidates", [matchType, formation, ...oneTeam(range), positions, minAppearances]);
  const candidates = rows.map((row) => ({ ...toPlayerStat(row), position: Number(row.position) }));
  return { formation, lineupGames: Number(lineup.games), slots: selectBestEleven(positions, candidates) };
}

export type PeerMetricKey = "scored" | "conceded" | "shots" | "effective" | "opp_effective" | "possession" | "pass_rate" | "tackle" | "fouls";

const PEER_METRIC_KEYS: PeerMetricKey[] = ["scored", "conceded", "shots", "effective", "opp_effective", "possession", "pass_rate", "tackle", "fouls"];

export interface PeerSide {
  /** 몰수 포함 */
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** 몰수를 뺀 경기 수. 경기당 지표의 표본이다. */
  normalGames: number;
  metrics: Partial<Record<PeerMetricKey, { avg: number; sd: number }>>;
  /** 내 유효 슈팅과 그중 들어간 골. 자책골은 뺀다. */
  finishing: { goals: number; shots: number };
  /** 상대 유효 슈팅과 그중 내가 내준 골 */
  opponentFinishing: { goals: number; shots: number };
}

export interface PeerComparison {
  me: PeerSide;
  /** 구간에 비교할 경기가 없으면 null이다. */
  peer: PeerSide | null;
}

/** 경기가 없으면 null이다. 지표는 표준편차까지 있을 때(2경기 이상)만 낸다. */
function toPeerSide(sums: Sums): PeerSide | null {
  const games = Math.round(sums.games ?? 0);
  if (games <= 0) return null;
  const metrics: PeerSide["metrics"] = {};
  for (const key of PEER_METRIC_KEYS) {
    const avg = meanOf(sums, key);
    const sd = sampleSdOf(sums, key);
    if (avg !== null && sd !== null) metrics[key] = { avg, sd };
  }
  const whole = (key: string) => Math.round(sums[key] ?? 0);
  return {
    games,
    wins: whole("wins"),
    draws: whole("draws"),
    losses: whole("losses"),
    normalGames: whole("normal_games"),
    metrics,
    finishing: { goals: whole("plain_goals"), shots: whole("effective_s") },
    opponentFinishing: { goals: whole("opp_plain_goals"), shots: whole("opp_effective_s") },
  };
}

/**
 * 내 지표와 같은 등급 구간의 평균. 내가 뛴 경기는 상대 팀 기록까지 구간 평균에서 뺀다. 내 경기가 없으면 null이다.
 * 구간 평균은 구간 전체 합계(캐시)에서 내 경기 몫을 빼서 만들어, 화면을 열 때마다 구간 전체를 다시 읽지 않는다.
 */
export async function getPeerComparison(pool: Pool, userId: string, matchType: number, range: TierRange): Promise<PeerComparison | null> {
  // 합계(캐시)와 내 경기 몫이 같은 데이터 버전이어야 뺄셈이 맞다.
  const [totals, rows] = await sameVersion(pool, () => Promise.all([
    run(pool, "peer_totals", [matchType, range.from, range.to]),
    run(pool, "peer_compare", [userId, matchType, userId, range.from, range.to]),
  ]));
  const who = (name: string) => toSums(rows.find((row) => row.who === name), ["who"]);
  const me = toPeerSide(who("me"));
  if (!me) return null;
  return { me, peer: toPeerSide(subtractSums(toSums(totals[0], ["who"]), who("touched"))) };
}

export interface DivisionRecord {
  division: number;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  /** 몰수만 있는 등급이면 경기당 지표는 null이다. */
  scored: number | null;
  conceded: number | null;
  effective: number | null;
  oppEffective: number | null;
}

/** 유저의 등급별 전적. 높은 등급부터 반환한다. */
export async function getDivisionRecords(pool: Pool, userId: string, matchType: number): Promise<DivisionRecord[]> {
  const number = (value: unknown) => (value === null ? null : Number(value));
  return (await run(pool, "user_by_division", [userId, matchType])).map((row) => ({
    division: Number(row.division),
    games: Number(row.games),
    wins: Number(row.wins),
    draws: Number(row.draws),
    losses: Number(row.losses),
    scored: number(row.scored),
    conceded: number(row.conceded),
    effective: number(row.effective),
    oppEffective: number(row.opp_effective),
  }));
}
