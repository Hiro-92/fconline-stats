// 화면에 쓰는 읽기 전용 SQL. API를 호출하지 않는다.
import type { Pool, RowDataPacket } from "mysql2/promise";
import { divisionName } from "./format";
import type { MatchResult } from "./transform";

export interface UserInfo {
  userId: string;
  nickname: string;
  /** 넥슨이 현재 등급을 따로 주지 않으므로 가장 최근 경기의 등급으로 대신한다. */
  currentTier: string | null;
  currentDivision: number | null;
  highestTier: string | null;
  wins: number;
  draws: number;
  losses: number;
  lastSyncedAt: string | null;
}

/** 유저 정보. 등급과 승/무/패는 해당 모드 기준이다. */
export async function getUser(pool: Pool, userId: string, matchType: number): Promise<UserInfo | null> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT u.user_id, u.nickname, u.last_synced_at,
            (SELECT t.highest_division FROM User_Tiers t
             WHERE t.user_id = u.user_id AND t.match_type = ?) AS highest_division,
            (SELECT d.division
             FROM Match_Details d JOIN Matches m ON m.match_id = d.match_id
             WHERE d.user_id = u.user_id AND m.match_type = ? AND d.division IS NOT NULL
             ORDER BY m.match_date DESC
             LIMIT 1) AS current_division,
            COALESCE(r.wins, 0) AS wins, COALESCE(r.draws, 0) AS draws, COALESCE(r.losses, 0) AS losses
     FROM Users u
     LEFT JOIN (
       SELECT d.user_id,
              SUM(d.result = 'WIN') AS wins, SUM(d.result = 'DRAW') AS draws, SUM(d.result = 'LOSE') AS losses
       FROM Match_Details d JOIN Matches m ON m.match_id = d.match_id
       WHERE d.user_id = ? AND m.match_type = ?
       GROUP BY d.user_id
     ) r ON r.user_id = u.user_id
     WHERE u.user_id = ?`,
    [matchType, matchType, userId, matchType, userId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    userId: row.user_id,
    nickname: row.nickname,
    currentTier: row.current_division === null ? null : divisionName(row.current_division),
    currentDivision: row.current_division,
    highestTier: row.highest_division === null ? null : divisionName(row.highest_division),
    wins: Number(row.wins),
    draws: Number(row.draws),
    losses: Number(row.losses),
    lastSyncedAt: row.last_synced_at,
  };
}

export interface RecentMatch {
  matchId: string;
  matchDate: string;
  result: MatchResult;
  matchEndType: number;
  formation: string | null;
  goals: number;
  possession: number;
  opponentNickname: string;
  opponentFormation: string | null;
  opponentGoals: number;
  shootoutScore: number;
  opponentShootoutScore: number;
}

export async function getRecentMatches(pool: Pool, userId: string, limit: number, matchType: number): Promise<RecentMatch[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    // goals에는 자책골이 빠져 있으므로 상대의 자책골을 더해야 실제 스코어가 된다.
    `SELECT m.match_id, m.match_date, me.result, me.match_end_type, me.formation,
            me.goals + opp.own_goals AS goals, me.possession,
            u.nickname AS opponent_nickname, opp.formation AS opponent_formation,
            opp.goals + me.own_goals AS opponent_goals,
            me.shootout_score, opp.shootout_score AS opponent_shootout_score
     FROM Match_Details me
     JOIN Matches m ON m.match_id = me.match_id
     JOIN Match_Details opp ON opp.match_id = me.match_id AND opp.user_id <> me.user_id
     JOIN Users u ON u.user_id = opp.user_id
     WHERE me.user_id = ? AND m.match_type = ?
     ORDER BY m.match_date DESC
     LIMIT ?`,
    [userId, matchType, limit],
  );
  return rows.map((row) => ({
    matchId: row.match_id,
    matchDate: row.match_date,
    result: row.result,
    matchEndType: row.match_end_type,
    formation: row.formation,
    goals: Number(row.goals),
    possession: row.possession,
    opponentNickname: row.opponent_nickname,
    opponentFormation: row.opponent_formation,
    opponentGoals: Number(row.opponent_goals),
    shootoutScore: row.shootout_score,
    opponentShootoutScore: row.opponent_shootout_score,
  }));
}

export interface RecentSummary {
  games: number;
  wins: number;
  draws: number;
  losses: number;
  winRate: number;
  preferredFormation: string | null;
}

/** 해당 모드 최근 20경기의 승률과 선호 포메이션. 몰수 경기도 공식 결과이므로 승패에 포함한다. */
export async function getRecentSummary(pool: Pool, userId: string, matchType: number): Promise<RecentSummary> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `WITH recent AS (
       SELECT me.result, me.formation
       FROM Match_Details me
       JOIN Matches m ON m.match_id = me.match_id
       WHERE me.user_id = ? AND m.match_type = ?
       ORDER BY m.match_date DESC
       LIMIT 20
     )
     SELECT COUNT(*) AS games,
            COALESCE(SUM(result = 'WIN'), 0) AS wins,
            COALESCE(SUM(result = 'DRAW'), 0) AS draws,
            COALESCE(SUM(result = 'LOSE'), 0) AS losses,
            COALESCE(ROUND(100 * SUM(result = 'WIN') / COUNT(*), 1), 0) AS win_rate,
            (SELECT formation FROM recent
             WHERE formation IS NOT NULL
             GROUP BY formation
             ORDER BY COUNT(*) DESC, formation
             LIMIT 1) AS preferred_formation
     FROM recent`,
    [userId, matchType],
  );
  const row = rows[0];
  return {
    games: Number(row.games),
    wins: Number(row.wins),
    draws: Number(row.draws),
    losses: Number(row.losses),
    winRate: Number(row.win_rate),
    preferredFormation: row.preferred_formation,
  };
}

export interface SquadPlayer {
  spid: number;
  position: number;
  rating: number | null;
  name: string | null;
  season: string | null;
  /** 상세 기록을 재수집하기 전의 경기는 null이다. */
  passTry: number | null;
  passSuccess: number | null;
}

export interface MatchSide {
  userId: string;
  nickname: string;
  result: MatchResult;
  matchEndType: number;
  formation: string | null;
  possession: number;
  goals: number;
  ownGoals: number;
  shootoutScore: number;
  goalTimes: number[];
  stats: {
    shots: number;
    effectiveShots: number;
    passTry: number;
    passSuccess: number;
    tackleTry: number;
    tackleSuccess: number;
    fouls: number;
  };
  squad: SquadPlayer[];
}

export interface MatchDetail {
  matchId: string;
  matchDate: string;
  sides: MatchSide[];
}

export async function getMatchDetail(pool: Pool, matchId: string): Promise<MatchDetail | null> {
  const [matches] = await pool.query<RowDataPacket[]>("SELECT match_id, match_date FROM Matches WHERE match_id = ?", [matchId]);
  if (!matches[0]) return null;

  const [details] = await pool.query<RowDataPacket[]>(
    `SELECT d.*, u.nickname
     FROM Match_Details d JOIN Users u ON u.user_id = d.user_id
     WHERE d.match_id = ?
     ORDER BY d.user_id`,
    [matchId],
  );
  const [squad] = await pool.query<RowDataPacket[]>(
    `SELECT ms.user_id, ms.spid, ms.position, ms.rating, ms.pass_try, ms.pass_success, p.name, s.name AS season
     FROM Match_Squad ms
     JOIN Players p ON p.spid = ms.spid
     LEFT JOIN Seasons s ON s.season_id = ms.spid DIV 1000000
     WHERE ms.match_id = ?
     ORDER BY ms.position, ms.rating IS NULL, ms.rating DESC`,
    [matchId],
  );

  return {
    matchId: matches[0].match_id,
    matchDate: matches[0].match_date,
    sides: details.map((row) => ({
      userId: row.user_id,
      nickname: row.nickname,
      result: row.result,
      matchEndType: row.match_end_type,
      formation: row.formation,
      possession: row.possession,
      goals: row.goals,
      ownGoals: row.own_goals,
      shootoutScore: row.shootout_score,
      goalTimes: row.goal_times,
      stats: {
        shots: row.shots,
        effectiveShots: row.effective_shots,
        passTry: row.pass_try,
        passSuccess: row.pass_success,
        tackleTry: row.tackle_try,
        tackleSuccess: row.tackle_success,
        fouls: row.fouls,
      },
      squad: squad
        .filter((player) => player.user_id === row.user_id)
        .map((player) => ({
          spid: Number(player.spid),
          position: player.position,
          rating: player.rating === null ? null : Number(player.rating),
          name: player.name,
          season: player.season,
          passTry: player.pass_try,
          passSuccess: player.pass_success,
        })),
    })),
  };
}

export interface Leaderboards {
  totalMatches: number;
  computedAt: string | null;
  users: { rankNo: number; nickname: string; games: number; winRate: number }[];
  formations: { rankNo: number; formation: string; games: number; winRate: number }[];
}

export async function getLeaderboards(pool: Pool, limit: number, matchType: number): Promise<Leaderboards> {
  const [totals] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS n FROM Matches WHERE match_type = ?", [matchType]);
  const [users] = await pool.query<RowDataPacket[]>(
    `SELECT l.rank_no, u.nickname, l.games, l.win_rate, l.computed_at
     FROM Leaderboard_Users l JOIN Users u ON u.user_id = l.user_id
     WHERE l.match_type = ?
     ORDER BY l.rank_no, u.nickname LIMIT ?`,
    [matchType, limit],
  );
  const [formations] = await pool.query<RowDataPacket[]>(
    `SELECT rank_no, formation, games, win_rate, computed_at
     FROM Leaderboard_Formations
     WHERE match_type = ?
     ORDER BY rank_no, formation LIMIT ?`,
    [matchType, limit],
  );
  return {
    totalMatches: Number(totals[0].n),
    computedAt: formations[0]?.computed_at ?? users[0]?.computed_at ?? null,
    users: users.map((row) => ({ rankNo: row.rank_no, nickname: row.nickname, games: row.games, winRate: Number(row.win_rate) })),
    formations: formations.map((row) => ({ rankNo: row.rank_no, formation: row.formation, games: row.games, winRate: Number(row.win_rate) })),
  };
}
