// 선수 카드 상세: 기본 정보, 자리별 OVR, 능력치, 소속(팀컬러), 시세, 그리고 우리가 모은 경기에서의 실제 성적.
import type { Pool, RowDataPacket } from "mysql2/promise";
import { getTeamColorRules } from "./official";
import type { TeamColorRule } from "./recommendation";

export { ABILITY_GROUPS, type AbilityGroup } from "./ability-labels";

export interface ModeStats {
  matchType: number;
  appearances: number;
  users: number;
  avgRating: number | null;
  goalsPerGame: number | null;
  assistsPerGame: number | null;
  winRate: number | null;
  positions: { position: number; games: number }[];
}

export interface PlayerDetail {
  spid: number;
  name: string;
  season: string | null;
  salary: number | null;
  nation: string | null;
  mainPosition: number | null;
  mainOvr: number | null;
  skillMoves: number | null;
  leftFoot: number | null;
  rightFoot: number | null;
  heightCm: number | null;
  weightKg: number | null;
  traits: string[];
  infoUpdatedAt: string | null;
  positionOvr: Record<number, number>;
  abilities: Record<string, number>;
  clubs: { club: string; fromYear: number; toYear: number | null; isLoan: boolean }[];
  prices: { grade: number; price: number; source: "inven" | "trade"; date: string }[];
  teamColors: { id: number; name: string; type: number; levels: { level: number; requiredCount: number; effects: string[] }[] }[];
  otherSeasons: { spid: number; season: string | null; mainOvr: number | null; salary: number | null }[];
  stats: ModeStats[];
}

const num = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

/** 인벤 특성 문자열에 붙어 온 쉼표와 공백을 떼고 빈 값을 버린다. */
export function cleanTraits(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? (() => { try { return JSON.parse(raw); } catch { return []; } })() : [];
  return (list as unknown[])
    .map((item) => String(item).replace(/^[\s,]+|[\s,]+$/g, ""))
    .filter((item) => item.length > 0);
}

/** 선수가 소속(임대 포함)이나 국적으로 들어가는 팀컬러. 테마형(소속 명단 없음)은 판단하지 않는다. */
export function teamColorsFor(rules: TeamColorRule[], clubs: string[], nation: string | null) {
  const byId = new Map<number, PlayerDetail["teamColors"][number]>();
  for (const rule of rules) {
    const member = rule.type === 12 ? nation === rule.name : clubs.includes(rule.name);
    if (!member) continue;
    const entry = byId.get(rule.id) ?? { id: rule.id, name: rule.name, type: rule.type, levels: [] };
    entry.levels.push({ level: rule.level, requiredCount: rule.requiredCount, effects: rule.effects });
    byId.set(rule.id, entry);
  }
  return [...byId.values()]
    .map((entry) => ({ ...entry, levels: entry.levels.sort((a, b) => a.level - b.level) }))
    .sort((a, b) => a.type - b.type || a.name.localeCompare(b.name, "ko"));
}

const PRICE_DAYS = 90;
/** 2026-08-20 BP 단위 변경(1억 BP → 1 BP). 그 전 시세는 단위가 1억 배라 쓰지 않는다. */
const BP_UNIT_CHANGED = "2026-08-20";

/** 카드 상세. 없는 카드면 null이다. */
export async function getPlayerDetail(pool: Pool, spid: number): Promise<PlayerDetail | null> {
  const [players] = await pool.query<RowDataPacket[]>(
    `SELECT p.*, s.name AS season FROM Players p LEFT JOIN Seasons s ON s.season_id = p.spid DIV 1000000 WHERE p.spid = ?`,
    [spid],
  );
  const player = players[0];
  if (!player) return null;

  const [[ovrRows], [abilityRows], [clubRows], [priceRows], [seasonRows], [statRows], [positionRows], rules] = await Promise.all([
    pool.query<RowDataPacket[]>("SELECT position, ovr FROM Player_Position_Ovr WHERE spid = ?", [spid]),
    pool.query<RowDataPacket[]>("SELECT ability, value FROM Player_Abilities WHERE spid = ?", [spid]),
    pool.query<RowDataPacket[]>("SELECT club, from_year, to_year, is_loan FROM Player_Clubs WHERE spid = ? ORDER BY from_year, club", [spid]),
    // 강화 단계별로 가장 최근 시세 하나. 같은 날이면 실제 거래가를 먼저 쓴다. 90일이 지난 값은 현재 시세가 아니라서 뺀다.
    pool.query<RowDataPacket[]>(
      `SELECT grade, price, source, price_date FROM (
         SELECT grade, price, source, price_date,
                ROW_NUMBER() OVER (PARTITION BY grade ORDER BY price_date DESC, source = 'trade' DESC) AS latest
         FROM Player_Prices WHERE spid = ? AND price_date >= GREATEST(CURDATE() - INTERVAL ${PRICE_DAYS} DAY, DATE '${BP_UNIT_CHANGED}')
       ) t WHERE latest = 1 ORDER BY grade`,
      [spid],
    ),
    pool.query<RowDataPacket[]>(
      `SELECT p.spid, s.name AS season, p.main_ovr, p.salary
       FROM Players p LEFT JOIN Seasons s ON s.season_id = p.spid DIV 1000000
       WHERE p.name = ? AND p.spid <> ? AND p.info_updated_at IS NOT NULL
       ORDER BY p.main_ovr DESC, p.spid DESC`,
      [player.name, spid],
    ),
    // 모드별 실제 성적. 교체 대기(28)와 몰수 경기는 경기당 지표를 왜곡하므로 뺀다.
    pool.query<RowDataPacket[]>(
      `SELECT m.match_type, COUNT(*) AS apps, COUNT(DISTINCT ms.user_id) AS users, AVG(ms.rating) AS rating,
              AVG(ms.goals) AS goals, AVG(ms.assists) AS assists, AVG(d.result = 'WIN') AS win_rate
       FROM Match_Squad ms
       JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
       JOIN Matches m ON m.match_id = ms.match_id
       WHERE ms.spid = ? AND ms.position <> 28 AND d.match_end_type = 0
       GROUP BY m.match_type`,
      [spid],
    ),
    pool.query<RowDataPacket[]>(
      `SELECT m.match_type, ms.position, COUNT(*) AS games
       FROM Match_Squad ms JOIN Matches m ON m.match_id = ms.match_id
       WHERE ms.spid = ? AND ms.position <> 28
       GROUP BY m.match_type, ms.position ORDER BY games DESC`,
      [spid],
    ),
    getTeamColorRules(pool),
  ]);

  const clubs = clubRows.map((row) => ({ club: row.club as string, fromYear: Number(row.from_year), toYear: num(row.to_year), isLoan: Boolean(Number(row.is_loan)) }));
  return {
    spid,
    name: player.name,
    season: player.season ?? null,
    salary: num(player.salary),
    nation: player.nation ?? null,
    mainPosition: num(player.main_position),
    mainOvr: num(player.main_ovr),
    skillMoves: num(player.skill_moves),
    leftFoot: num(player.left_foot),
    rightFoot: num(player.right_foot),
    heightCm: num(player.height_cm),
    weightKg: num(player.weight_kg),
    traits: cleanTraits(player.traits),
    infoUpdatedAt: player.info_updated_at ?? null,
    positionOvr: Object.fromEntries(ovrRows.map((row) => [Number(row.position), Number(row.ovr)])),
    abilities: Object.fromEntries(abilityRows.map((row) => [row.ability as string, Number(row.value)])),
    clubs,
    prices: priceRows.map((row) => ({ grade: Number(row.grade), price: Number(row.price), source: row.source, date: row.price_date })),
    teamColors: teamColorsFor(rules, [...new Set(clubs.map((club) => club.club))], player.nation ?? null),
    otherSeasons: seasonRows.map((row) => ({ spid: Number(row.spid), season: row.season ?? null, mainOvr: num(row.main_ovr), salary: num(row.salary) })),
    stats: statRows
      .map((row) => ({
        matchType: Number(row.match_type),
        appearances: Number(row.apps),
        users: Number(row.users),
        avgRating: num(row.rating),
        goalsPerGame: num(row.goals),
        assistsPerGame: num(row.assists),
        winRate: row.win_rate === null ? null : Number(row.win_rate) * 100,
        positions: positionRows
          .filter((position) => Number(position.match_type) === Number(row.match_type))
          .slice(0, 3)
          .map((position) => ({ position: Number(position.position), games: Number(position.games) })),
      }))
      .sort((a, b) => a.matchType - b.matchType),
  };
}

export interface PlayerSearchResult {
  spid: number;
  name: string;
  season: string | null;
  mainPosition: number | null;
  mainOvr: number | null;
  salary: number | null;
  appearances: number;
}

/** 이름으로 카드 찾기. 인벤 정보가 있는 카드를 먼저, 그 안에서 출전 수와 OVR 순이다. */
export async function searchPlayers(pool: Pool, query: string, limit = 30): Promise<PlayerSearchResult[]> {
  const term = query.trim();
  if (term.length === 0) return [];
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.spid, p.name, s.name AS season, p.main_position, p.main_ovr, p.salary,
            (SELECT COUNT(*) FROM Match_Squad ms WHERE ms.spid = p.spid AND ms.position <> 28) AS apps
     FROM Players p LEFT JOIN Seasons s ON s.season_id = p.spid DIV 1000000
     WHERE p.name LIKE CONCAT('%', ?, '%')
     ORDER BY p.info_updated_at IS NULL, apps DESC, p.main_ovr DESC
     LIMIT ?`,
    [term.replace(/[%_\\]/g, (c) => `\\${c}`), limit],
  );
  return rows.map((row) => ({
    spid: Number(row.spid),
    name: row.name,
    season: row.season ?? null,
    mainPosition: num(row.main_position),
    mainOvr: num(row.main_ovr),
    salary: num(row.salary),
    appearances: Number(row.apps),
  }));
}
