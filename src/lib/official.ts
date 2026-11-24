// 공식경기 진단용 SQL을 실행하고 화면에 쓸 형태로 바꾼다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool, RowDataPacket } from "mysql2/promise";
import type { Baselines, MatchRow, PowerGapBucket } from "./loss-factors";
import { positionFamily, type Candidate, type LineupCard, type StyleKey, type StyleProfile, type TeamColorRule } from "./recommendation";
import type { TierRange } from "./tiers";
import { cleanTraitName } from "./inven-player";
import { MIN_STYLE_GAMES, type ManagerStyleRow } from "./manager-style";
import { CLEAR_MISTAKE_Z } from "./position-mistakes";
import { meanOf, sampleSdOf, subtractSums, toSums, type Sums } from "./moments";
import { cachedRows, sameVersion } from "./query-cache";
import type { ConcededKey, ConcededProfile, ConcededSide } from "./conceded";

const cache = new Map<string, string>();

function sql(name: string): string {
  let text = cache.get(name);
  if (text === undefined) {
    text = readFileSync(join(process.cwd(), "sql", "analytics", `${name}.sql`), "utf8");
    cache.set(name, text);
  }
  return text;
}

async function run(pool: Pool, name: string, params: unknown[]): Promise<RowDataPacket[]> {
  // 무거운 집계는 데이터가 바뀌지 않았으면 저장된 결과를 쓴다(query-cache.ts).
  return cachedRows(pool, name, params, async () => {
    const [rows] = await pool.query<RowDataPacket[]>(sql(name), params);
    return rows;
  });
}

const num = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));
const rate = (success: number, attempts: number): number | null => (attempts > 0 ? (100 * success) / attempts : null);

/** mysql2가 JSON 컬럼을 파싱해 주지만 서브쿼리 결과는 문자열일 수 있다. */
function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

/** 전력은 9명 이상 알 때만, 시세와 급여는 11명을 모두 알 때만 비교한다. */
function toMatchRow(row: RowDataPacket): MatchRow {
  const known = (value: unknown, count: unknown, minimum: number) => (Number(count ?? 0) >= minimum ? num(value) : null);
  const bothPower = Number(row.ovr_known ?? 0) >= 9 && Number(row.opp_ovr_known ?? 0) >= 9;
  return {
    matchId: row.match_id,
    matchDate: row.match_date,
    opponent: row.opponent,
    result: row.result,
    formation: row.formation,
    goals: Number(row.goals),
    conceded: Number(row.conceded),
    shots: Number(row.shots),
    effectiveShots: Number(row.effective_shots),
    passRate: rate(Number(row.pass_success), Number(row.pass_try)),
    tackleRate: rate(Number(row.tackle_success), Number(row.tackle_try)),
    redCards: Number(row.red_cards ?? 0),
    oppShots: Number(row.opp_shots),
    oppEffectiveShots: Number(row.opp_effective_shots),
    oppPassRate: rate(Number(row.opp_pass_success), Number(row.opp_pass_try)),
    oppTackleRate: rate(Number(row.opp_tackle_success), Number(row.opp_tackle_try)),
    oppRedCards: Number(row.opp_red_cards ?? 0),
    power: bothPower ? Number(row.power) : null,
    oppPower: bothPower ? Number(row.opp_power) : null,
    squadValue: known(row.squad_value, row.value_known, 11),
    oppSquadValue: known(row.opp_squad_value, row.opp_value_known, 11),
    valueFloored: Number(row.value_floored ?? 0),
    oppValueFloored: Number(row.opp_value_floored ?? 0),
    salaryTotal: known(row.salary_total, row.salary_known, 11),
    oppSalaryTotal: known(row.opp_salary_total, row.opp_salary_known, 11),
  };
}

export async function getMatchRows(pool: Pool, userId: string, matchType: number, limit: number): Promise<MatchRow[]> {
  return (await run(pool, "official_match_rows", [userId, matchType, limit, userId])).map(toMatchRow);
}

/** 선수별 기록을 아직 재수집하지 않은 유저의 경기 수 */
export async function getPendingDetailCount(pool: Pool, userId: string, matchType: number): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS n FROM Match_Details d JOIN Matches m ON m.match_id = d.match_id
     WHERE d.user_id = ? AND m.match_type = ? AND d.detail_level = 0`,
    [userId, matchType],
  );
  return Number(rows[0].n);
}

export type { PowerGapBucket };

export interface LossBaselines extends Baselines {
  gaps: PowerGapBucket[];
}

export async function getLossBaselines(pool: Pool, matchType: number): Promise<LossBaselines> {
  const [row] = await run(pool, "loss_baselines", [matchType]);
  const bucket = (label: string, key: string, min: number, max: number | null): PowerGapBucket => ({
    label,
    min,
    max,
    games: Number(row[`${key}_games`] ?? 0),
    wins: Number(row[`${key}_wins`] ?? 0),
    losses: Number(row[`${key}_losses`] ?? 0),
  });
  return {
    games: Number(row.games ?? 0),
    effectiveSd: num(row.effective_sd),
    shotsSd: num(row.shots_sd),
    passRateSd: num(row.pass_rate_sd),
    tackleRateSd: num(row.tackle_rate_sd),
    powerGames: Number(row.power_games ?? 0),
    powerSd: num(row.power_sd),
    gaps: [bucket("2 미만", "gap0", 0, 2), bucket("2~5", "gap1", 2, 5), bucket("5~10", "gap2", 5, 10), bucket("10 이상", "gap3", 10, null)],
  };
}

export interface PositionMistake {
  position: number;
  /** 이 자리에서 가장 많이 뛴 선수. 이름을 모르면 null이다. */
  topSpid: number | null;
  topName: string | null;
  games: number;
  mistakes: number;
  passMiss: number;
  possessionLost: number;
  dribbleFail: number;
  passRate: number | null;
  rating: number;
  attackPoints: number;
  defensiveActions: number;
  baseGames: number;
  baseMistakes: number | null;
  basePassRate: number | null;
  baseRating: number | null;
  /** 내 미스 − 같은 자리 평균. 비교 표본이 모자라면 null이다. */
  gap: number | null;
  /** 표본 오차를 넘게 미스가 많은가 */
  clearlyHigh: boolean;
}

export const MIN_POSITION_GAMES = 5;
export const MIN_POSITION_BASE = 30;

export async function getPositionMistakes(pool: Pool, userId: string, matchType: number, range: TierRange | null): Promise<PositionMistake[]> {
  const from = range?.from ?? null;
  const to = range?.to ?? null;
  const rows = await run(pool, "position_mistakes", [matchType, userId, userId, from, from, to, userId]);
  return rows
    .map((row): PositionMistake => {
      const games = Number(row.games);
      const baseGames = Number(row.base_games ?? 0);
      const mistakes = Number(row.mistakes);
      const baseMistakes = num(row.base_mistakes);
      const comparable = games >= MIN_POSITION_GAMES && baseGames >= MIN_POSITION_BASE && baseMistakes !== null;
      const gap = comparable ? mistakes - baseMistakes! : null;
      const sd = num(row.mistakes_sd);
      const baseSd = num(row.base_mistakes_sd);
      const error = sd !== null && baseSd !== null ? Math.sqrt(sd ** 2 / games + baseSd ** 2 / baseGames) : null;
      return {
        position: Number(row.position),
        topSpid: row.top_spid === null || row.top_spid === undefined ? null : Number(row.top_spid),
        topName: row.top_name ?? null,
        games,
        mistakes,
        passMiss: Number(row.pass_miss),
        possessionLost: Number(row.possession_lost),
        dribbleFail: Number(row.dribble_fail),
        passRate: num(row.pass_rate),
        rating: Number(row.rating),
        attackPoints: Number(row.attack_points),
        defensiveActions: Number(row.defensive_actions),
        baseGames,
        baseMistakes,
        basePassRate: num(row.base_pass_rate),
        baseRating: num(row.base_rating),
        gap,
        clearlyHigh: gap !== null && error !== null && error > 0 && gap / error >= CLEAR_MISTAKE_Z,
      };
    })
    .sort((a, b) => (b.gap ?? -Infinity) - (a.gap ?? -Infinity));
}

/** 감독모드 플레이 스타일 비교용 구단주별 평균(manager-style.ts). 모든 구단주가 같은 결과를 쓰므로 캐시된다. */
export async function getManagerStyleRows(pool: Pool, matchType: number): Promise<ManagerStyleRow[]> {
  const rows = await run(pool, "manager_style", [matchType, MIN_STYLE_GAMES]);
  return rows.map((row) => ({
    userId: String(row.user_id),
    games: Number(row.games),
    values: {
      throughShare: num(row.through_share),
      shortShare: num(row.short_share),
      passTry: num(row.pass_try),
      possession: num(row.possession),
      dribbleDistance: num(row.dribble_distance),
    },
  }));
}

/** 유저의 성향. 전체 평균 대비 배율로 낸다. 본인 또는 전체 기록이 없으면 null이다. */
export async function getStyleProfile(pool: Pool, userId: string, matchType: number): Promise<StyleProfile | null> {
  const rows = await run(pool, "play_style_profile", [userId, matchType]);
  const me = rows.find((row) => row.who === "me");
  const all = rows.find((row) => row.who === "all");
  if (!me || !all) return null;
  const columns: [StyleKey, string][] = [
    ["through", "through_share"], ["long", "long_share"], ["direct", "direct_share"], ["dribble", "dribble_try"],
    ["longShot", "long_shot_share"], ["heading", "heading_share"], ["tackle", "tackle_try"],
  ];
  const ratios: StyleProfile["ratios"] = {};
  for (const [key, column] of columns) {
    const mine = num(me[column]);
    const base = num(all[column]);
    if (mine !== null && base !== null && base > 0) ratios[key] = mine / base;
  }
  return { games: Number(me.games), ratios };
}

/** 특성·약발·개인기·키. 영입 권유 설명에 쓴다. */
function cardExtras(row: RowDataPacket) {
  return {
    traits: (() => {
      const list = parseJson<unknown>(row.traits, []);
      return Array.isArray(list) ? list.map((item) => cleanTraitName(String(item))).filter((name) => name.length > 0) : [];
    })(),
    weakFoot: num(row.weak_foot),
    skillMoves: num(row.skill_moves),
    heightCm: num(row.height_cm),
  };
}

export interface TraitInfo {
  description: string;
  isAi: boolean;
}

/** 특성 사전. 설명은 인벤 선수 페이지의 툴팁(게임 안 설명)이다. */
export async function getTraitDictionary(pool: Pool): Promise<Record<string, TraitInfo>> {
  const [rows] = await pool.query<RowDataPacket[]>("SELECT name, description, is_ai FROM Traits");
  return Object.fromEntries(rows.map((row) => [String(row.name), { description: String(row.description), isAi: Boolean(row.is_ai) }]));
}

export async function getLineupCards(pool: Pool, userId: string, matchType: number): Promise<LineupCard[]> {
  const rows = await run(pool, "lineup_cards", [userId, matchType, userId]);
  return rows.map((row) => ({
    spid: Number(row.spid),
    name: row.name,
    season: row.season,
    salary: row.salary,
    mainPosition: row.main_position,
    mainOvr: row.main_ovr,
    nation: row.nation,
    clubs: parseJson<string[]>(row.clubs, []),
    abilities: parseJson<Record<string, number>>(row.abilities, {}),
    positionOvr: parseJson<Record<string, number>>(row.position_ovr, {}),
    ...cardExtras(row),
    position: Number(row.position),
    grade: row.grade,
    known: row.info_updated_at !== null,
  }));
}

/** 주어진 자리들의 후보. 인벤 정보가 있는 카드만 나온다. */
/**
 * 추천 후보. 두 단계로 불러온다.
 * 1단계는 가벼운 값(급여, 클럽, 바꿀 자리들의 OVR, 출전 기록)만 받아 `keep`으로 거르고,
 * 2단계는 남은 후보만 전체 포지션 OVR·능력치·시세를 받는다. `keep`이 없으면 모두 남긴다.
 */
export async function getCandidates(pool: Pool, userId: string, matchType: number, positions: number[], keep?: (candidate: Candidate) => boolean): Promise<Candidate[]> {
  const family = [...new Set(positions.flatMap(positionFamily))];
  if (family.length === 0) return [];
  const rows = await run(pool, "slot_candidates", [matchType, userId, [...new Set(positions)], family]);
  const light: Candidate[] = rows.map((row) => ({
    spid: Number(row.spid),
    name: row.name,
    season: row.season,
    salary: row.salary,
    mainPosition: row.main_position,
    mainOvr: row.main_ovr,
    nation: row.nation,
    clubs: parseJson<string[]>(row.clubs, []),
    abilities: {},
    positionOvr: parseJson<Record<string, number>>(row.position_ovr, {}),
    ...cardExtras(row),
    appearances: Number(row.appearances),
    avgRating: num(row.avg_rating),
    prices: {},
  }));
  const kept = keep ? light.filter(keep) : light;
  if (kept.length === 0) return [];

  const details = new Map<number, RowDataPacket>();
  const CHUNK = 2000;
  for (let i = 0; i < kept.length; i += CHUNK) {
    const detailRows = await run(pool, "candidate_details", [kept.slice(i, i + CHUNK).map((candidate) => candidate.spid)]);
    for (const row of detailRows) details.set(Number(row.spid), row);
  }
  return kept.map((candidate) => {
    const row = details.get(candidate.spid);
    if (!row) return candidate;
    return {
      ...candidate,
      positionOvr: parseJson<Record<string, number>>(row.position_ovr, candidate.positionOvr),
      abilities: parseJson<Record<string, number>>(row.abilities, {}),
      prices: parseJson<Record<string, number>>(row.prices, {}),
    };
  });
}

/** 한 역할(자리군)에서의 실전 기록. 경기당 평균이고, *_rate는 %다. 기록이 없는 값은 null이다. */
export interface RoleStats {
  spid: number;
  season: string | null;
  apps: number;
  /** 이 기록을 만든 구단주 수 */
  users: number;
  /** 같은 경기 같은 팀 동료(본인 제외) 평균 평점과의 차이. 구단주 실력의 영향을 덜어 낸 값이다. */
  teamGap: number | null;
  rating: number | null;
  goals: number | null;
  assists: number | null;
  shots: number | null;
  effectiveShots: number | null;
  passRate: number | null;
  mistakes: number | null;
  dribbleRate: number | null;
  dribbles: number | null;
  defActions: number | null;
  aerialRate: number | null;
  aerials: number | null;
}

export interface RoleStatsResult {
  /** 후보 선수들의 카드별 기록(다른 시즌 카드 포함). 다른 구단주 기록이다. */
  cards: RoleStats[];
  /** 지금 그 자리에 쓰는 내 카드의 내 기록 */
  mine: RoleStats | null;
  /** 같은 역할 전체 평균(다른 구단주) */
  base: RoleStats | null;
}

function roleStatsOf(row: RowDataPacket): RoleStats {
  return {
    spid: Number(row.spid),
    season: (row.season as string | null) ?? null,
    apps: Number(row.apps),
    users: Number(row.users ?? 0),
    teamGap: num(row.team_gap),
    rating: num(row.rating),
    goals: num(row.goals),
    assists: num(row.assists),
    shots: num(row.shots),
    effectiveShots: num(row.effective_shots),
    passRate: num(row.pass_rate),
    mistakes: num(row.mistakes),
    dribbleRate: num(row.dribble_rate),
    dribbles: num(row.dribbles),
    defActions: num(row.def_actions),
    aerialRate: num(row.aerial_rate),
    aerials: num(row.aerials),
  };
}

/**
 * 영입 권유 설명용 실전 기록. slot 자리와 같은 역할에서 뛴 기록만 센다.
 * 후보는 선수 코드(spid 하위 6자리)로 찾아 같은 선수의 다른 시즌 카드 기록도 함께 낸다.
 */
export async function getRoleStats(pool: Pool, userId: string, matchType: number, slot: { spid: number; position: number }, candidateSpids: number[]): Promise<RoleStatsResult> {
  const pids = [...new Set(candidateSpids.map((spid) => spid % 1000000))];
  const family = positionFamily(slot.position);
  const rows = await run(pool, "card_role_stats", [
    pids.length > 0 ? pids : [-1], matchType, family, userId, // card
    slot.spid, userId, matchType, family, // mine
    matchType, family, userId, // base
  ]);
  const base = rows.find((row) => row.who === "base");
  const mine = rows.find((row) => row.who === "mine");
  return {
    cards: rows.filter((row) => row.who === "card").map(roleStatsOf),
    mine: mine ? roleStatsOf(mine) : null,
    base: base && Number(base.apps) > 0 ? roleStatsOf(base) : null,
  };
}

export interface ShotZone {
  zone: "box_center" | "box_wide" | "outside";
  shots: number;
  goals: number;
  conceded: number;
  concededShots: number;
}

/** 슈팅과 실점 위치. 좌표와 박스 여부가 있는 슈팅만 센다. */
export async function getShotZones(pool: Pool, userId: string, matchType: number): Promise<ShotZone[]> {
  const rows = await run(pool, "shot_zones", [userId, userId, matchType]);
  const order: ShotZone["zone"][] = ["box_center", "box_wide", "outside"];
  return order.map((zone) => {
    const row = rows.find((candidate) => candidate.zone === zone);
    return { zone, shots: Number(row?.shots ?? 0), goals: Number(row?.goals ?? 0), concededShots: Number(row?.conceded_shots ?? 0), conceded: Number(row?.conceded ?? 0) };
  });
}

export interface StreakRecord {
  /** 직전까지 이어진 연패 수. 2는 2연패 이상이다. */
  lossesBefore: number;
  games: number;
  wins: number;
  losses: number;
}

/** 직전 연패 수에 따른 다음 경기 전적. 2시간 넘게 쉬었으면 새 세션으로 보고 연패를 끊는다. */
export async function getAfterLossRecord(pool: Pool, userId: string, matchType: number): Promise<StreakRecord[]> {
  const rows = await run(pool, "after_loss_record", [userId, matchType]);
  return rows.map((row) => ({ lossesBefore: Number(row.losses_before), games: Number(row.games), wins: Number(row.wins), losses: Number(row.losses) }));
}

export interface ControllerRecord {
  controller: string;
  /** 다른 조작 방식 상대로 치른 경기 */
  games: number;
  wins: number;
  losses: number;
  /** 내가 이 조작 방식으로 치른 경기 */
  myGames: number;
}

/** 조작 방식별 성적. 같은 방식끼리의 경기는 승률이 항상 50%에 가까워 뺀다. */
export async function getControllerRecords(pool: Pool, userId: string, matchType: number): Promise<ControllerRecord[]> {
  const rows = await run(pool, "controller_record", [userId, matchType]);
  return rows.map((row) => ({ controller: row.controller, games: Number(row.games), wins: Number(row.wins), losses: Number(row.losses), myGames: Number(row.my_games) }));
}

/** 유저가 최근 경기에 쓴 적 있는 카드. 보유 목록은 API로 알 수 없어 참고용이다. */
export async function getUsedCards(pool: Pool, userId: string, matchType: number): Promise<Set<number>> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT DISTINCT ms.spid FROM Match_Squad ms JOIN Matches m ON m.match_id = ms.match_id WHERE ms.user_id = ? AND m.match_type = ?`,
    [userId, matchType],
  );
  return new Set(rows.map((row) => Number(row.spid)));
}

export async function getTeamColorRules(pool: Pool): Promise<TeamColorRule[]> {
  const rows = await run(pool, "team_color_rules", []);
  return rows.map((row) => ({
    id: Number(row.team_color_id),
    name: row.name,
    type: Number(row.color_type),
    level: Number(row.level),
    requiredCount: Number(row.required_count),
    effects: parseJson<string[]>(row.effects, []),
  }));
}

const CONCEDED_COLUMNS: [ConcededKey, string][] = [
  ["conceded", "conceded"], ["oppEffective", "opp_effective"], ["oppBoxShots", "opp_box_shots"], ["concededInBox", "conceded_in_box"],
  ["oppOutShots", "opp_out_shots"], ["concededOutBox", "conceded_out_box"], ["concededHeading", "conceded_heading"],
  ["oppThrough", "opp_through"], ["lateConceded", "late_conceded"], ["oppPossession", "opp_possession"], ["tackleRate", "tackle_rate"],
];

function toConcededSide(sums: Sums): ConcededSide | null {
  const games = Math.round(sums.games ?? 0);
  if (games <= 0) return null;
  const means: ConcededSide["means"] = {};
  const sds: ConcededSide["sds"] = {};
  for (const [key, column] of CONCEDED_COLUMNS) {
    means[key] = meanOf(sums, column);
    sds[key] = sampleSdOf(sums, column);
  }
  const concededTotal = sums.conceded_s ?? 0;
  const oppEffectiveTotal = sums.opp_effective_s ?? 0;
  means.allowedFinishing = oppEffectiveTotal > 0 ? (100 * concededTotal) / oppEffectiveTotal : null;
  return { games, concededTotal, oppEffectiveTotal, means, sds };
}

/**
 * 실점 진단. 내 수비 기록과 같은 모드(구간을 주면 그 구간) 다른 팀의 수비 기록이다. 기준에서는 내가 뛴 경기를 양 팀 모두 뺀다.
 * 기준은 모드 전체 합계(캐시)에서 내 경기 몫을 빼서 만들어, 화면을 열 때마다 모드 전체를 다시 읽지 않는다.
 */
export async function getConcededProfile(pool: Pool, userId: string, matchType: number, range: TierRange | null): Promise<ConcededProfile> {
  const from = range?.from ?? null;
  const to = range?.to ?? null;
  // 합계(캐시)와 내 경기 몫이 같은 데이터 버전이어야 뺄셈이 맞다.
  const [totals, rows] = await sameVersion(pool, () => Promise.all([
    run(pool, "conceded_totals", [matchType, matchType, from, from, to]),
    run(pool, "conceded_profile", [userId, matchType, userId, from, from, to]),
  ]));
  const scope = (name: string) => toSums(rows.find((row) => row.scope === name), ["scope"]);
  const base = subtractSums(toSums(totals[0], ["scope"]), scope("touched"));
  return { mine: toConcededSide(scope("mine")), base: toConcededSide(base) };
}
