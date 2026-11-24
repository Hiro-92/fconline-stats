import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { DailyLimitError, type NexonClient } from "./nexon";
import { normalizeMatch, type NormalizedMatch, type SideRow } from "./transform";

/** 선수별 기록, 패스 유형, 슈팅 좌표를 저장한다. 이미 저장했어도 같은 값으로 덮어쓰므로 다시 실행해도 안전하다. */
async function writeSideDetail(connection: PoolConnection, matchId: string, side: SideRow): Promise<void> {
  const extras = side.extras;
  if (!extras) return;

  await connection.execute(
    `UPDATE Match_Details SET detail_level = 1,
       short_pass_try = ?, short_pass_success = ?, long_pass_try = ?, long_pass_success = ?,
       through_pass_try = ?, through_pass_success = ?, lobbed_through_pass_try = ?, lobbed_through_pass_success = ?,
       driven_pass_try = ?, driven_pass_success = ?, bouncing_pass_try = ?, bouncing_pass_success = ?,
       shots_in_box = ?, goals_in_box = ?, shots_out_box = ?, goals_out_box = ?, shots_heading = ?, goals_heading = ?,
       block_try = ?, block_success = ?, yellow_cards = ?, red_cards = ?,
       corner_kicks = ?, offsides = ?, dribble_distance = ?, average_rating = ?, controller = ?,
       division = COALESCE(?, division)
     WHERE match_id = ? AND user_id = ?`,
    [
      extras.shortPassTry, extras.shortPassSuccess, extras.longPassTry, extras.longPassSuccess,
      extras.throughPassTry, extras.throughPassSuccess, extras.lobbedThroughPassTry, extras.lobbedThroughPassSuccess,
      extras.drivenPassTry, extras.drivenPassSuccess, extras.bouncingPassTry, extras.bouncingPassSuccess,
      extras.shotsInBox, extras.goalsInBox, extras.shotsOutBox, extras.goalsOutBox, extras.shotsHeading, extras.goalsHeading,
      extras.blockTry, extras.blockSuccess, extras.yellowCards, extras.redCards,
      extras.cornerKicks, extras.offsides, extras.dribbleDistance, extras.averageRating, extras.controller,
      side.division ?? null,
      matchId, side.userId,
    ],
  );

  for (const player of side.squad) {
    const record = player.record;
    if (!record) continue;
    await connection.execute(
      `UPDATE Match_Squad SET grade = ?, goals = ?, assists = ?, shots = ?, effective_shots = ?,
         pass_try = ?, pass_success = ?, dribble_try = ?, dribble_success = ?,
         possession_try = ?, possession_success = ?, aerial_try = ?, aerial_success = ?,
         block_try = ?, blocks = ?, tackle_try = ?, tackles = ?, intercepts = ?, yellow_cards = ?, red_cards = ?
       WHERE match_id = ? AND user_id = ? AND spid = ?`,
      [
        record.grade, record.goals, record.assists, record.shots, record.effectiveShots,
        record.passTry, record.passSuccess, record.dribbleTry, record.dribbleSuccess,
        record.possessionTry, record.possessionSuccess, record.aerialTry, record.aerialSuccess,
        record.blockTry, record.blocks, record.tackleTry, record.tackles, record.intercepts, record.yellowCards, record.redCards,
        matchId, side.userId, player.spid,
      ],
    );
  }

  for (const shot of extras.shots) {
    await connection.execute(
      `INSERT INTO Match_Shots (match_id, user_id, shot_no, seconds, spid, shot_type, result, x, y, in_box, hit_post, assist_spid)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE seconds = VALUES(seconds), spid = VALUES(spid), shot_type = VALUES(shot_type), result = VALUES(result),
         x = VALUES(x), y = VALUES(y), in_box = VALUES(in_box), hit_post = VALUES(hit_post), assist_spid = VALUES(assist_spid)`,
      [matchId, side.userId, shot.shotNo, shot.seconds, shot.spid, shot.shotType, shot.result, shot.x, shot.y, shot.inBox, shot.hitPost, shot.assistSpid],
    );
  }
}

/**
 * 이미 적재한 경기에 상세 기록을 더한다. 경기가 없으면 false다. 누적 전적과 기본 기록은 바꾸지 않는다.
 * 양 팀 모두 한 트랜잭션으로 처리하므로 실패하면 detail_level은 그대로 남아 다시 시도할 수 있다.
 */
export async function enrichMatch(pool: Pool, data: NormalizedMatch): Promise<boolean> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query<RowDataPacket[]>("SELECT 1 FROM Matches WHERE match_id = ?", [data.match.matchId]);
    if (rows.length === 0) {
      await connection.rollback();
      return false;
    }
    const sides = [...data.sides].sort((a, b) => a.userId.localeCompare(b.userId));
    for (const side of sides) await writeSideDetail(connection, data.match.matchId, side);
    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * 매치 1건을 한 트랜잭션으로 적재한다. 이미 있는 매치면 false를 반환하고 아무것도 바꾸지 않는다.
 * 누적 승/무/패는 Match_Details의 AFTER INSERT 트리거가 같은 트랜잭션에서 갱신한다.
 */
export async function ingestMatch(pool: Pool, data: NormalizedMatch): Promise<boolean> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [inserted] = await connection.execute<ResultSetHeader>(
      "INSERT IGNORE INTO Matches (match_id, match_type, match_date) VALUES (?, ?, ?)",
      [data.match.matchId, data.match.matchType, data.match.matchDate],
    );
    if (inserted.affectedRows === 0) {
      await connection.rollback();
      return false;
    }

    // 동시 적재 시 교착 상태를 피하려고 항상 같은 순서로 잠근다.
    const sides = [...data.sides].sort((a, b) => a.userId.localeCompare(b.userId));

    for (const side of sides) {
      await connection.execute(
        `INSERT INTO Users (user_id, nickname) VALUES (?, ?) AS new
         ON DUPLICATE KEY UPDATE nickname = new.nickname`,
        [side.userId, side.nickname],
      );
    }

    for (const side of sides) {
      // 팀 동료 대비 평점 계산용 반정규화 값. Match_Squad에 넣는 값과 같은 기준(교체 미출전 제외, 평점 있는 선수)이다.
      const rated = side.squad.filter((player) => player.position !== 28 && player.rating !== null && player.rating !== undefined);
      const ratingSum = rated.length > 0 ? rated.reduce((sum, player) => sum + Number(player.rating), 0) : null;
      await connection.execute(
        `INSERT INTO Match_Details
           (match_id, user_id, result, division, match_end_type, formation, possession, goals, own_goals, shootout_score, goal_times,
            shots, effective_shots, pass_try, pass_success, tackle_try, tackle_success, fouls, squad_rating_sum, squad_rated)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.match.matchId,
          side.userId,
          side.result,
          side.division,
          side.matchEndType,
          side.formation,
          side.possession,
          side.goals,
          side.ownGoals,
          side.shootoutScore,
          JSON.stringify(side.goalTimes),
          side.stats.shots,
          side.stats.effectiveShots,
          side.stats.passTry,
          side.stats.passSuccess,
          side.stats.tackleTry,
          side.stats.tackleSuccess,
          side.stats.fouls,
          ratingSum === null ? null : Math.round(ratingSum * 100) / 100,
          rated.length > 0 ? rated.length : null,
        ],
      );

      for (const player of side.squad) {
        await connection.execute("INSERT IGNORE INTO Players (spid) VALUES (?)", [player.spid]);
        await connection.execute(
          "INSERT INTO Match_Squad (match_id, user_id, spid, position, rating) VALUES (?, ?, ?, ?, ?)",
          [data.match.matchId, side.userId, player.spid, player.position, player.rating],
        );
      }

      await writeSideDetail(connection, data.match.matchId, side);
    }

    await connection.commit();
    return true;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export interface SyncResult {
  listed: number;
  inserted: number;
  skipped: number;
}

/** 유저의 해당 모드 최근 경기 중 DB에 없는 경기만 호출해 적재한다. */
export async function syncUser(
  pool: Pool,
  nexon: NexonClient,
  ouid: string,
  limit: number,
  matchType: number,
): Promise<SyncResult> {
  const ids = await nexon.getMatchIds(ouid, matchType, limit);
  const result: SyncResult = { listed: ids.length, inserted: 0, skipped: 0 };

  if (ids.length > 0) {
    const [rows] = await pool.query<RowDataPacket[]>("SELECT match_id FROM Matches WHERE match_id IN (?)", [ids]);
    const existing = new Set(rows.map((row) => row.match_id as string));

    for (const id of ids) {
      if (existing.has(id)) continue;
      const normalized = normalizeMatch(await nexon.getMatchDetail(id));
      if (!normalized) {
        result.skipped += 1;
        continue;
      }
      if (await ingestMatch(pool, normalized)) result.inserted += 1;
    }
  }

  // 일일 한도로 중단되면 예외가 전파되어 여기 오지 않으므로, 다음 실행에서 이어서 수집한다.
  await pool.execute("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() WHERE user_id = ?", [ouid]);
  return result;
}

export interface DivisionRange {
  /** 등급 코드는 작을수록 높은 등급이다. */
  from: number;
  to: number;
}

/**
 * 이 시간 안에 이미 받은 유저는 다시 고르지 않는다. 새 경기가 거의 없어 목록 호출이 이미 있는 경기 ID만 돌려주기 때문이다.
 * 고를 유저가 없으면 수집은 그 단계를 끝내고, 남은 호출은 다음 단계(예: 상위 등급 다음 일반 수집)가 쓴다.
 */
export const RESYNC_COOLDOWN_HOURS = 24;

/**
 * 다음에 수집할 유저를 고른다. 호출 1건으로 쓸모 있는 경기를 더 많이 받도록 순서를 정한다.
 * 1. 그 모드의 경기 기록이 있는 유저만 고른다. 한 모드만 하는 유저가 대부분이라(두 모드 모두 기록된 유저 30명/4,746명),
 *    다른 모드 유저를 고르면 목록 호출이 빈손으로 끝난다.
 *    RESYNC_COOLDOWN_HOURS 안에 받은 유저도 고르지 않는다.
 * 2. 웹에서 검색된 적 있는 유저(User_Mode_Sync)를 먼저 받는다.
 *    사람이 보는 화면이라 미리 채워 두면 검색 때 상세 호출도 줄어든다.
 * 3. 아직 수집하지 않은 유저 중에서는 그 모드 경기에 가장 최근에 나온 유저부터 받는다. 최근에 뛴 유저일수록 지금도
 *    활동 중이어서 최근 경기가 꽉 차 있고, 화면의 최근 30일 집계에 들어가며, API가 약 30일 뒤 지우기 전에 받는다.
 *    (11/24 기준 공식경기 미수집 유저 3,035명 중 최근 7일 안에 나온 유저는 384명, 25일 넘게 안 나온 유저는 228명)
 * 4. 모두 수집했으면 가장 오래전에 수집한 유저다(RESYNC_COOLDOWN_HOURS가 지난 유저만).
 * 범위를 주면 그 모드에서 그 등급으로 뛴 기록이 있는 유저만 고르고, "최근에 나온" 시각도 그 등급 경기 기준이다.
 */
export async function nextUserToSync(
  pool: Pool,
  matchType: number,
  range?: DivisionRange,
): Promise<{ userId: string; nickname: string } | null> {
  const [rows] = await pool.query<RowDataPacket[]>(
    nextUserSql(range !== undefined),
    [matchType, ...(range ? [Math.min(range.from, range.to), Math.max(range.from, range.to)] : []), matchType],
  );
  return rows[0] ? { userId: rows[0].user_id, nickname: rows[0].nickname } : null;
}

/**
 * nextUserToSync의 SQL. 인덱스 벤치마크(scripts/index-bench.ts)도 같은 문장을 잰다.
 * 매개변수: 모드, (withRange면) 등급 하한·상한, 모드.
 */
export function nextUserSql(withRange: boolean): string {
  return `SELECT u.user_id, u.nickname
     FROM Users u
     JOIN (
       SELECT d.user_id, MAX(m.match_date) AS last_seen
       FROM Match_Details d JOIN Matches m ON m.match_id = d.match_id
       WHERE m.match_type = ? ${withRange ? "AND d.division BETWEEN ? AND ?" : ""}
       GROUP BY d.user_id
     ) s ON s.user_id = u.user_id
     LEFT JOIN User_Mode_Sync w ON w.user_id = u.user_id AND w.match_type = ?
     WHERE u.last_synced_at IS NULL OR u.last_synced_at < UTC_TIMESTAMP() - INTERVAL ${RESYNC_COOLDOWN_HOURS} HOUR
     ORDER BY
       w.user_id IS NOT NULL DESC,
       u.last_synced_at IS NOT NULL,
       CASE WHEN u.last_synced_at IS NULL THEN s.last_seen END DESC,
       u.last_synced_at, u.user_id
     LIMIT 1`;
}

/** 호출 1건을 기록하고 오늘 누적 호출 수를 반환한다. */
export async function recordApiCall(pool: Pool): Promise<number> {
  const connection = await pool.getConnection();
  try {
    await connection.execute(
      `INSERT INTO Api_Usage (usage_date, calls) VALUES (CURDATE(), LAST_INSERT_ID(1))
       ON DUPLICATE KEY UPDATE calls = LAST_INSERT_ID(calls + 1)`,
    );
    const [rows] = await connection.query<RowDataPacket[]>("SELECT LAST_INSERT_ID() AS calls");
    return Number(rows[0].calls);
  } finally {
    connection.release();
  }
}

export { DailyLimitError };
