// 구간 메타: 등급 구간 안의 팀들이 어떤 팀컬러를 쓰고, 전력과 구단가치가 얼마인지.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { getTeamColorRules } from "./official";
import { activeTeamColors, teamOvrWithColors, type Card } from "./recommendation";
import type { TierRange } from "./tiers";

export interface MetaTeamColor {
  id: number;
  name: string;
  type: number;
  /** 이 팀컬러가 켜진 팀 수 */
  sides: number;
  /** 전체 팀 중 비율(%) */
  share: number;
  averageLevel: number;
  wins: number;
  losses: number;
  /** 무승부 제외 승률(%). 승패가 없으면 null */
  winRate: number | null;
}

export interface TierMeta {
  sides: number;
  /** 팀컬러가 하나도 켜지지 않은 팀 수 */
  noColorSides: number;
  /** 선발 카드 중 소속·국적 정보를 아는 비율(%) */
  cardCoverage: number;
  powerSides: number;
  averagePower: number | null;
  valueSides: number;
  /** valueSides 중 +11 이상 선수를 +10 시세로 친 팀. 이 팀들의 가치는 하한이다. */
  valueFlooredSides: number;
  /** 선발 가치 평균. +11 이상을 +10 시세로 친 팀이 섞여 있어 하한이다. */
  averageValue: number | null;
  teamColors: MetaTeamColor[];
  /** 미리 계산해 둔 값이면 집계한 시각(UTC, "YYYY-MM-DD HH:MM:SS"). 바로 계산했으면 없다. */
  computedAt?: string;
}

/** 표본이 이보다 적으면 비율과 승률을 판정에 쓰지 않는다. */
export const MIN_META_SIDES = 30;
/** 팀 OVR 평균에 넣으려면 선발 11명 중 이만큼의 OVR·강화 단계를 알아야 한다. */
export const MIN_POWER_KNOWN = 10;
/** 국가 팀컬러와 클럽(특수 포함) 팀컬러를 각각 이만큼 남긴다. 홈 화면이 두 종류를 나란히 보여 준다. */
const TOP_COLORS_PER_KIND = 10;

let sideSql: string | undefined;

function parseSpids(value: unknown): number[] {
  const list = typeof value === "string" ? (JSON.parse(value) as unknown[]) : (value as unknown[] | null) ?? [];
  return list.map(Number);
}

interface SideRow {
  result: string;
  /** SQL이 낸 팀컬러 없는 평균(테스트·비교용). 화면 값은 players로 팀컬러를 더해 다시 계산한다. */
  power: number | null;
  /** 선발별 [카드, 최종 OVR(강화·자리 OVR을 모르면 null)] */
  players?: Array<[number, number | null]>;
  ovrKnown: number;
  value: number | null;
  valueKnown: number;
  /** +11 이상인데 그 단계 시세가 없어 +10 시세로 친 선수 수 */
  valueFloored?: number;
  spids: number[];
}

/** 팀 행을 팀컬러별로 모은다. DB 없이 시험할 수 있게 계산만 따로 둔다. */
export function summarizeMeta(sides: SideRow[], cards: Map<number, Card>, rules: Awaited<ReturnType<typeof getTeamColorRules>>): TierMeta {
  const byColor = new Map<number, MetaTeamColor & { levelSum: number }>();
  let noColorSides = 0;
  let knownCards = 0;
  let totalCards = 0;
  for (const side of sides) {
    const lineup = side.spids.map((spid) => cards.get(spid)).filter((card): card is Card => card !== undefined);
    totalCards += side.spids.length;
    knownCards += lineup.length;
    const colors = activeTeamColors(lineup, rules);
    if (colors.length === 0) noColorSides += 1;
    for (const color of colors) {
      const entry = byColor.get(color.id) ?? { id: color.id, name: color.name, type: color.type, sides: 0, share: 0, averageLevel: 0, wins: 0, losses: 0, winRate: null, levelSum: 0 };
      entry.sides += 1;
      entry.levelSum += color.level;
      if (side.result === "WIN") entry.wins += 1;
      if (side.result === "LOSE") entry.losses += 1;
      byColor.set(color.id, entry);
    }
  }
  // 선발 11명 중 10명 이상의 자리 OVR과 강화 단계를 아는 팀만 평균 OVR에 넣는다(감독모드는 상세 기록이 없는 경기가 많다).
  // 팀 OVR은 소속 선수에게 활성 팀컬러의 '전체 능력치'를 더한 선발 평균이다(스쿼드 플래너와 같은 계산).
  const powerOf = (side: SideRow) =>
    side.players ? teamOvrWithColors(side.players.map(([spid, final]) => ({ final, card: cards.get(spid) })), rules) : side.power;
  const powered = sides.filter((side) => side.ovrKnown >= MIN_POWER_KNOWN).map(powerOf).filter((power): power is number => power !== null);
  const valued = sides.filter((side) => side.value !== null && side.valueKnown === side.spids.length);
  const average = (values: number[]) => (values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length);
  return {
    sides: sides.length,
    noColorSides,
    cardCoverage: totalCards === 0 ? 0 : (100 * knownCards) / totalCards,
    powerSides: powered.length,
    averagePower: average(powered),
    valueSides: valued.length,
    valueFlooredSides: valued.filter((side) => (side.valueFloored ?? 0) > 0).length,
    averageValue: average(valued.map((side) => side.value!)),
    teamColors: [...byColor.values()]
      .sort((a, b) => b.sides - a.sides || a.name.localeCompare(b.name, "ko"))
      .filter((entry, _, list) => {
        const sameKind = list.filter((other) => (other.type === 12) === (entry.type === 12));
        return sameKind.indexOf(entry) < TOP_COLORS_PER_KIND;
      })
      .map(({ levelSum, ...entry }) => ({
        ...entry,
        share: sides.length === 0 ? 0 : (100 * entry.sides) / sides.length,
        averageLevel: levelSum / entry.sides,
        winRate: entry.wins + entry.losses === 0 ? null : (100 * entry.wins) / (entry.wins + entry.losses),
      })),
  };
}

/** 모드와 등급 구간(null이면 전 등급)의 메타 */
export async function getTierMeta(pool: Pool, matchType: number, range: TierRange | null): Promise<TierMeta> {
  sideSql ??= readFileSync(join(process.cwd(), "sql", "analytics", "meta_sides.sql"), "utf8");
  const from = range ? Math.min(range.from, range.to) : null;
  const to = range ? Math.max(range.from, range.to) : null;
  const [[rows], rules] = await Promise.all([pool.query<RowDataPacket[]>(sideSql, [matchType, from, from, to]), getTeamColorRules(pool)]);
  const sides: SideRow[] = rows.map((row) => ({
    result: row.result,
    power: row.power === null ? null : Number(row.power),
    ovrKnown: Number(row.ovr_known),
    value: row.squad_value === null ? null : Number(row.squad_value),
    valueKnown: Number(row.value_known),
    valueFloored: Number(row.value_floored ?? 0),
    spids: parseSpids(row.spids),
    players: (typeof row.players === "string" ? JSON.parse(row.players) : row.players ?? []).map(([spid, final]: [unknown, unknown]) => [Number(spid), final === null ? null : Number(final)]),
  }));

  // 팀컬러 판정에 필요한 소속(임대 포함)과 국적. 인벤 정보가 있는 카드만 센다.
  const spids = [...new Set(sides.flatMap((side) => side.spids))];
  const cards = new Map<number, Card>();
  if (spids.length > 0) {
    const [cardRows] = await pool.query<RowDataPacket[]>(
      `SELECT p.spid, p.nation, (SELECT JSON_ARRAYAGG(c.club) FROM Player_Clubs c WHERE c.spid = p.spid) AS clubs
       FROM Players p WHERE p.info_updated_at IS NOT NULL AND p.spid IN (?)`,
      [spids],
    );
    for (const row of cardRows) {
      cards.set(Number(row.spid), {
        spid: Number(row.spid), name: null, season: null, salary: null, mainPosition: null, mainOvr: null,
        nation: row.nation ?? null,
        clubs: typeof row.clubs === "string" ? (JSON.parse(row.clubs) as string[]) : ((row.clubs as string[] | null) ?? []),
        abilities: {}, positionOvr: {},
      });
    }
  }
  return summarizeMeta(sides, cards, rules);
}

/** 홈의 구간 메타는 이 시간 동안 미리 계산해 둔 값을 쓴다. 새 경기는 최대 이만큼 늦게 반영된다. */
export const META_REFRESH_MS = 5 * 60 * 1000;

interface MetaEntry {
  at: number;
  value: Promise<TierMeta>;
  refreshing: boolean;
}

const metaCache = new Map<string, MetaEntry>();
const warmKeys = new Map<string, () => void>();
let warmTimer: ReturnType<typeof setInterval> | null = null;

/**
 * 미리 계산해 둔 구간 메타. 전체 경기를 다시 집계하는 getTierMeta(약 1초)를 요청마다 돌리지 않는다.
 * - 처음 요청한 조합(모드·등급 구간)만 계산해 서버 메모리에 둔다.
 * - 5분이 지나면 다음 요청에는 기존 값을 바로 주고 뒤에서 다시 계산한다(stale-while-revalidate).
 * - 한 번 요청된 조합은 서버 타이머가 5분마다 미리 다시 계산해, 대부분의 요청이 기다리지 않는다.
 * 계산이 실패하면 저장하지 않고 다음 요청이 다시 계산한다.
 */
export function getTierMetaCached(pool: Pool, matchType: number, range: TierRange | null, now: () => number = Date.now): Promise<TierMeta> {
  const key = `${matchType}:${range ? `${Math.min(range.from, range.to)}-${Math.max(range.from, range.to)}` : "all"}`;
  const compute = () => getTierMeta(pool, matchType, range).then((meta) => ({ ...meta, computedAt: new Date(now()).toISOString().slice(0, 19).replace("T", " ") }));
  const refresh = (entry?: MetaEntry) => {
    if (entry) entry.refreshing = true;
    const value = compute();
    value.then(
      () => metaCache.set(key, { at: now(), value, refreshing: false }),
      () => {
        if (entry) entry.refreshing = false;
        else metaCache.delete(key);
      },
    );
    return value;
  };

  if (!warmKeys.has(key)) {
    warmKeys.set(key, () => {
      const entry = metaCache.get(key);
      if (entry && !entry.refreshing) refresh(entry);
    });
    if (!warmTimer && process.env.NODE_ENV === "production") {
      warmTimer = setInterval(() => warmKeys.forEach((warm) => warm()), META_REFRESH_MS);
      warmTimer.unref?.();
    }
  }

  const entry = metaCache.get(key);
  if (!entry) {
    const value = refresh();
    metaCache.set(key, { at: now(), value, refreshing: true });
    return value;
  }
  if (now() - entry.at >= META_REFRESH_MS && !entry.refreshing) refresh(entry);
  return entry.value;
}

/** 테스트용: 미리 계산해 둔 값을 비운다. */
export function clearTierMetaCache(): void {
  metaCache.clear();
  warmKeys.clear();
  if (warmTimer) clearInterval(warmTimer);
  warmTimer = null;
}
