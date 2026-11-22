// 닉네임 검색 시의 동기화 흐름. API 사용량을 줄이려고 세 가지를 지킨다.
// 1) 화면은 저장된 데이터를 먼저 보여 주고, 처음 검색할 때와 동기화 버튼을 누를 때만 받는다. 이때 두 모드를 함께 쌓는다.
// 2) 같은 유저·모드는 SYNC_INTERVAL_MINUTES 안에 한 번만 받는다(DB 갱신권).
// 3) 닉네임 → ouid와 최고 등급은 24시간에 한 번만 묻는다. 이미 DB에 있는 경기는 어떤 경우에도 다시 받지 않는다.
import type { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { syncUser } from "./ingest";
import { MATCH_TYPES } from "./modes";
import { DailyLimitError, NexonApiError, type NexonClient } from "./nexon";

const RECENT_MATCHES = 20;
const MAX_NICKNAME_LENGTH = 32;
/** FC 온라인 한 경기는 실제 시간으로 10분이 넘으므로 3분 간격이면 새 경기를 놓치지 않는다. */
export const SYNC_INTERVAL_MINUTES = 3;
const RECHECK_HOURS = 24;

export type ResolveStatus = "cached" | "synced" | "not_found" | "limit" | "api_error";

export interface ResolvedUser {
  status: ResolveStatus;
  userId: string | null;
  /** 이 모드를 다시 API로 받을 수 있는 시각(UTC). 모르면 null */
  nextSyncAt?: string | null;
  /** 동기화로 새로 저장한 경기 수 */
  inserted?: number;
}

/**
 * 화면을 열 때 쓰는 조회. 이 닉네임의 경기가 DB에 있으면 API를 부르지 않고 그 유저를 돌려준다.
 * 처음 검색하는 닉네임(저장된 경기가 없음)이면 null이고, 그때만 resolveUser로 API를 부른다.
 * 저장된 유저의 새 경기는 화면의 "동기화" 버튼(resolveUser)으로만 받는다.
 */
export async function getStoredUser(pool: Pool, rawNickname: string, matchType: number): Promise<ResolvedUser | null> {
  const nickname = rawNickname.trim();
  if (nickname.length === 0 || nickname.length > MAX_NICKNAME_LENGTH) return null;
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT u.user_id FROM Users u
     WHERE u.nickname = ? AND EXISTS (SELECT 1 FROM Match_Details d WHERE d.user_id = u.user_id)
     ORDER BY u.ouid_checked_at DESC, u.last_synced_at DESC
     LIMIT 1`,
    [nickname],
  );
  const userId: string | undefined = rows[0]?.user_id;
  return userId ? { status: "cached", userId, nextSyncAt: await nextSyncAt(pool, userId, matchType) } : null;
}

/** 닉네임으로 저장된 유저. recheckedOnly면 24시간 안에 API로 ouid를 확인한 유저만 찾는다. */
async function findUserId(pool: Pool, nickname: string, recheckedOnly: boolean): Promise<string | null> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT user_id FROM Users
     WHERE nickname = ? ${recheckedOnly ? `AND ouid_checked_at >= UTC_TIMESTAMP() - INTERVAL ${RECHECK_HOURS} HOUR` : ""}
     ORDER BY ouid_checked_at DESC, last_synced_at DESC
     LIMIT 1`,
    [nickname],
  );
  return rows[0]?.user_id ?? null;
}

/**
 * 이 유저·모드의 갱신권을 얻는다. 마지막 갱신에서 간격이 지났을 때만 한 요청이 얻는다.
 * 조건부 UPDATE 한 문장이라 새로고침을 연타하거나 여러 사람이 동시에 검색해도 API는 한 번만 부른다.
 */
export async function claimSync(pool: Pool, userId: string, matchType: number): Promise<boolean> {
  await pool.query("INSERT IGNORE INTO User_Mode_Sync (user_id, match_type, synced_at) VALUES (?, ?, NULL)", [userId, matchType]);
  const [result] = await pool.query<ResultSetHeader>(
    `UPDATE User_Mode_Sync SET synced_at = UTC_TIMESTAMP()
     WHERE user_id = ? AND match_type = ?
       AND (synced_at IS NULL OR synced_at <= UTC_TIMESTAMP() - INTERVAL ${SYNC_INTERVAL_MINUTES} MINUTE)`,
    [userId, matchType],
  );
  return result.affectedRows === 1;
}

async function nextSyncAt(pool: Pool, userId: string, matchType: number): Promise<string | null> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT DATE_FORMAT(synced_at + INTERVAL ${SYNC_INTERVAL_MINUTES} MINUTE, '%Y-%m-%d %H:%i:%s') AS next_at
     FROM User_Mode_Sync WHERE user_id = ? AND match_type = ?`,
    [userId, matchType],
  );
  return rows[0]?.next_at ?? null;
}

/**
 * 닉네임을 ouid로 확인하고 보고 있는 모드의 최근 경기를 동기화한다.
 * 넥슨 API를 쓸 수 없으면 DB의 기존 데이터로 대체한다. DB 오류는 그대로 던진다.
 */
export async function resolveUser(pool: Pool, nexon: NexonClient, rawNickname: string, matchType: number): Promise<ResolvedUser> {
  const nickname = rawNickname.trim();
  if (nickname.length === 0 || nickname.length > MAX_NICKNAME_LENGTH) return { status: "not_found", userId: null };

  /** 갱신권을 얻은 모드만 고른다. 두 모드를 함께 받되, 3분 안에 받은 모드는 건너뛴다. */
  const claimModes = async (userId: string) => {
    const claimed: number[] = [];
    for (const type of MATCH_TYPES) if (await claimSync(pool, userId, type)) claimed.push(type);
    return claimed;
  };

  const known = await findUserId(pool, nickname, true);
  let modes: number[] = known ? await claimModes(known) : [];
  if (known && modes.length === 0) {
    return { status: "cached", userId: known, nextSyncAt: await nextSyncAt(pool, known, matchType) };
  }

  let ouid: string | null = known;
  try {
    if (!ouid) {
      ouid = await nexon.getOuid(nickname);
      if (!ouid) return { status: "not_found", userId: null };
      await pool.query(
        `INSERT INTO Users (user_id, nickname, ouid_checked_at) VALUES (?, ?, UTC_TIMESTAMP()) AS new
         ON DUPLICATE KEY UPDATE nickname = new.nickname, ouid_checked_at = new.ouid_checked_at`,
        [ouid, nickname],
      );
      // 같은 순간 다른 요청이 먼저 갱신권을 얻었으면 그쪽 결과를 쓴다.
      modes = await claimModes(ouid);
      if (modes.length === 0) {
        return { status: "cached", userId: ouid, nextSyncAt: await nextSyncAt(pool, ouid, matchType) };
      }
    }

    // 감독모드와 공식경기를 함께 쌓는다. 이미 저장된 경기는 다시 받지 않으므로 새 경기만큼만 호출한다.
    let inserted = 0;
    for (const type of modes) {
      inserted += (await syncUser(pool, nexon, ouid, RECENT_MATCHES, type)).inserted;
      await backfillLatestDivision(pool, nexon, ouid, type);
    }
    await refreshDivisions(pool, nexon, ouid);
    return { status: "synced", userId: ouid, nextSyncAt: await nextSyncAt(pool, ouid, matchType), inserted };
  } catch (error) {
    const status = apiFailureStatus(error);
    if (!status) throw error;
    // 실패해도 갱신권은 그대로 두어, 장애 중에 새로고침이 API를 계속 두드리지 않게 한다.
    return { status, userId: ouid ?? (await findUserId(pool, nickname, false)) };
  }
}

/** 모드별 역대 최고 등급. 24시간 안에 확인했으면 부르지 않는다. */
async function refreshDivisions(pool: Pool, nexon: NexonClient, ouid: string): Promise<void> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT 1 FROM Users WHERE user_id = ? AND division_checked_at >= UTC_TIMESTAMP() - INTERVAL ${RECHECK_HOURS} HOUR`,
    [ouid],
  );
  if (rows.length > 0) return;

  const divisions = await nexon.getMaxDivision(ouid);
  for (const entry of divisions.filter((candidate) => MATCH_TYPES.some((type) => type === candidate.matchType))) {
    await pool.query(
      `INSERT INTO User_Tiers (user_id, match_type, highest_division) VALUES (?, ?, ?) AS new
       ON DUPLICATE KEY UPDATE highest_division = new.highest_division`,
      [ouid, entry.matchType, entry.division],
    );
  }
  await pool.query("UPDATE Users SET division_checked_at = UTC_TIMESTAMP() WHERE user_id = ?", [ouid]);
}

/**
 * 해당 모드의 최근 경기가 division 컬럼 추가 전에 적재되었으면 그 한 경기만 다시 받아 채운다.
 * 현재 등급은 가장 최근 경기의 값으로 표시하므로, 신규 경기가 없는 유저에게 필요하다.
 */
async function backfillLatestDivision(pool: Pool, nexon: NexonClient, ouid: string, matchType: number): Promise<void> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT d.match_id, d.division
     FROM Match_Details d JOIN Matches m ON m.match_id = d.match_id
     WHERE d.user_id = ? AND m.match_type = ?
     ORDER BY m.match_date DESC
     LIMIT 1`,
    [ouid, matchType],
  );
  if (!rows[0] || rows[0].division !== null) return;

  const detail = await nexon.getMatchDetail(rows[0].match_id);
  for (const side of detail.matchInfo ?? []) {
    await pool.query("UPDATE Match_Details SET division = ? WHERE match_id = ? AND user_id = ?", [side.division ?? null, rows[0].match_id, side.ouid]);
  }
}

function apiFailureStatus(error: unknown): ResolveStatus | null {
  if (error instanceof DailyLimitError) return "limit";
  if (error instanceof NexonApiError) return "api_error";
  // fetch의 네트워크 실패. 다른 TypeError는 코드 버그이므로 숨기지 않는다.
  if (error instanceof TypeError && error.message === "fetch failed") return "api_error";
  return null;
}
