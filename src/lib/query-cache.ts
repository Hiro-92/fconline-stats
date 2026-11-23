import { createHash } from "node:crypto";
import type { Pool, RowDataPacket } from "mysql2/promise";

/**
 * 분석 결과 캐시. 무거운 집계(기준값·구간 평균 등)의 결과 행을 Query_Cache에 저장한다.
 * 캐시 행은 저장할 때의 Data_Version과 함께 남고, 경기 상세가 바뀌면 트리거가 버전을 올려 자동으로 무효가 된다.
 * 그래서 데이터가 그대로인 동안은 같은 결과를 다시 계산하지 않고, 결과는 다시 계산한 것과 항상 같다.
 *
 * 경기 데이터(Matches·Match_Details·Match_Squad·Match_Shots)만 읽는 쿼리에 쓴다.
 * 인벤 카드 정보(Players의 능력치·시세)처럼 경기와 따로 바뀌는 데이터를 읽는 쿼리에는 쓰지 않는다.
 */
export const CACHED_QUERIES = new Set([
  "loss_baselines",
  "win_conditions",
  "first_goal_global",
  "play_style",
  "play_style_profile",
  "card_role_stats",
  "position_mistakes",
  "slot_stats",
  "manager_style",
  "conceded_totals",
  "peer_totals",
]);

/** 캐시를 끄는 스위치(성능 비교·문제 확인용). QUERY_CACHE=off */
const disabled = () => process.env.QUERY_CACHE === "off";

const keyOf = (name: string, params: unknown[]) => createHash("sha256").update(`${name}\n${JSON.stringify(params)}`).digest("hex");

export async function currentDataVersion(pool: Pool): Promise<number | null> {
  const [rows] = await pool.query<RowDataPacket[]>("SELECT version FROM Data_Version WHERE id = 1");
  return rows.length > 0 ? Number(rows[0].version) : null;
}

/**
 * 캐시한 합계와 매번 읽는 유저 몫을 함께 쓰는 계산이 같은 데이터 버전을 보게 한다.
 * 두 조회 사이에 경기가 들어오면(수집 중) 합계에는 없는 경기를 빼게 되므로, 앞뒤 버전이 다르면 다시 계산한다.
 * 버전 테이블이 없거나 끝까지 바뀌면 마지막 결과를 쓴다.
 */
export async function sameVersion<T>(pool: Pool, compute: () => Promise<T>, attempts = 3): Promise<T> {
  const version = async () => {
    try {
      return await currentDataVersion(pool);
    } catch {
      return null;
    }
  };
  let result!: T;
  for (let i = 0; i < attempts; i += 1) {
    const before = await version();
    result = await compute();
    if (before === null || before === (await version())) return result;
  }
  return result;
}

/** name이 캐시 대상이면 저장된 결과를 쓰고, 없거나 데이터가 바뀌었으면 compute로 계산해 저장한다. */
export async function cachedRows(pool: Pool, name: string, params: unknown[], compute: () => Promise<RowDataPacket[]>): Promise<RowDataPacket[]> {
  if (!CACHED_QUERIES.has(name) || disabled()) return compute();
  let version: number | null;
  try {
    version = await currentDataVersion(pool);
  } catch {
    return compute(); // 캐시 테이블이 아직 없는 DB(마이그레이션 전)에서도 동작한다.
  }
  if (version === null) return compute();

  const key = keyOf(name, params);
  const [hit] = await pool.query<RowDataPacket[]>("SELECT payload FROM Query_Cache WHERE cache_key = ? AND data_version = ?", [key, version]);
  if (hit.length > 0) return JSON.parse(String(hit[0].payload)) as RowDataPacket[];

  const rows = await compute();
  // 저장 실패는 결과에 영향을 주지 않는다(다음 조회에서 다시 계산한다).
  try {
    await pool.query("DELETE FROM Query_Cache WHERE data_version < ?", [version]);
    await pool.query(
      `INSERT INTO Query_Cache (cache_key, name, data_version, payload, computed_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE data_version = VALUES(data_version), payload = VALUES(payload), computed_at = VALUES(computed_at)`,
      [key, name, version, JSON.stringify(rows)],
    );
  } catch {
    // 무시
  }
  return rows;
}
