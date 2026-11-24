// 미스가 많은 자리 판정 기준 비교(보고서용, docs/diagnosis-stability.md "판정 기준 실험").
// 구단주 경기를 둘로 나눠(번갈아·앞뒤) 자리별 (평균과의 차이, 표본 오차)를 구하고, 여러 판정 기준의 재현을 비교한다.
// check:stability와 같은 대상(상세 기록 20경기 이상)과 같은 등급 구간을 쓴다. 실행 중에는 분석 캐시를 끈다.
//
// 사용법: npm run check:mistake-threshold
import "./load-env";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { getAdminPool } from "../src/lib/db";
import { MODE_LIST } from "../src/lib/modes";
import { MIN_POSITION_BASE, MIN_POSITION_GAMES } from "../src/lib/official";
import { CLEAR_MISTAKE_Z } from "../src/lib/position-mistakes";
import { peerBand, type TierRange } from "../src/lib/tiers";

process.env.QUERY_CACHE = "off";
const SQL = readFileSync(join(process.cwd(), "sql", "analytics", "position_mistakes.sql"), "utf8");
const MINE = /(mine AS \([\s\S]*?FROM apps\s+WHERE user_id = \?)/;
const HALF_SQL = SQL.replace(MINE, "$1 AND match_id IN (?)");

interface Pos {
  position: number;
  gap: number;
  error: number;
}

interface Pair {
  split: string;
  a: Pos;
  b: Pos;
}

/** 화면과 같은 규칙으로 자리별 차이와 표본 오차를 구한다. ids를 주면 내 경기를 그 경기로 제한한다. */
async function positions(pool: Pool, userId: string, matchType: number, band: TierRange | null, ids: string[] | null): Promise<Pos[]> {
  const params: unknown[] = [matchType, userId, userId, band?.from ?? null, band?.from ?? null, band?.to ?? null, userId];
  if (ids) params.splice(2, 0, ids);
  const [rows] = await pool.query<RowDataPacket[]>(ids ? HALF_SQL : SQL, params);
  // 화면처럼 구간 기준이 모자라면 전 등급으로 대신한다.
  if (band && rows.every((row) => Number(row.base_games ?? 0) < MIN_POSITION_BASE)) return positions(pool, userId, matchType, null, ids);
  const out: Pos[] = [];
  for (const row of rows) {
    const games = Number(row.games);
    const baseGames = Number(row.base_games ?? 0);
    if (games < MIN_POSITION_GAMES || baseGames < MIN_POSITION_BASE) continue;
    if (row.base_mistakes === null || row.mistakes_sd === null || row.base_mistakes_sd === null) continue;
    const error = Math.sqrt(Number(row.mistakes_sd) ** 2 / games + Number(row.base_mistakes_sd) ** 2 / baseGames);
    if (error > 0) out.push({ position: Number(row.position), gap: Number(row.mistakes) - Number(row.base_mistakes), error });
  }
  return out;
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);
const pct = (value: number) => `${Math.round(100 * value)}%`;

/** 한 기준의 화면 판정 비율과, 두 절반 판정의 κ·방향 일치(한쪽 판정 자리가 다른 쪽에서도 평균보다 미스가 많은 비율) */
function compare(name: string, flag: (p: Pos) => boolean, pairs: Pair[], full: Pos[]): string {
  const parts = ["interleaved", "chronological"].map((split) => {
    const list = pairs.filter((pair) => pair.split === split);
    const n = Math.max(list.length, 1);
    const a = list.filter((pair) => flag(pair.a)).length / n;
    const b = list.filter((pair) => flag(pair.b)).length / n;
    const agree = list.filter((pair) => flag(pair.a) === flag(pair.b)).length / n;
    const expected = a * b + (1 - a) * (1 - b);
    const kappa = expected < 1 ? (agree - expected) / (1 - expected) : 0;
    const other = [...list.filter((pair) => flag(pair.a)).map((pair) => pair.b.gap), ...list.filter((pair) => flag(pair.b)).map((pair) => pair.a.gap)];
    return `κ ${kappa.toFixed(2)} 방향 ${other.length > 0 ? pct(other.filter((gap) => gap > 0).length / other.length) : "-"}`;
  });
  return `${name.padEnd(16)} 화면 판정 ${pct(full.filter(flag).length / Math.max(full.length, 1)).padStart(4)} | 번갈아 ${parts[0]} | 앞·뒤 ${parts[1]}`;
}

async function main() {
  const pool = getAdminPool();
  try {
    for (const mode of MODE_LIST) {
      const [users] = await pool.query<RowDataPacket[]>(
        `SELECT d.user_id FROM Match_Details d JOIN Matches m ON m.match_id = d.match_id JOIN Match_Details o ON o.match_id = d.match_id AND o.user_id <> d.user_id
         WHERE m.match_type = ? AND d.match_end_type = 0 AND d.detail_level = 1 AND o.detail_level = 1 GROUP BY d.user_id HAVING COUNT(*) >= 20`,
        [mode.matchType],
      );
      const pairs: Pair[] = [];
      const full: Pos[] = [];
      for (const user of users) {
        const userId = String(user.user_id);
        const [matches] = await pool.query<RowDataPacket[]>(
          `SELECT d.match_id, d.division FROM Match_Details d JOIN Matches m ON m.match_id = d.match_id JOIN Match_Details o ON o.match_id = d.match_id AND o.user_id <> d.user_id
           WHERE m.match_type = ? AND d.user_id = ? AND d.match_end_type = 0 AND d.detail_level = 1 AND o.detail_level = 1 ORDER BY m.match_date, d.match_id`,
          [mode.matchType, userId],
        );
        const ids = matches.map((row) => String(row.match_id));
        const latest = matches.at(-1)?.division;
        const band = latest !== null && latest !== undefined ? peerBand(Number(latest)) : null;
        full.push(...(await positions(pool, userId, mode.matchType, band, null)));
        const halves: Record<string, [string[], string[]]> = {
          interleaved: [ids.filter((_, i) => i % 2 === 0), ids.filter((_, i) => i % 2 === 1)],
          chronological: [ids.slice(0, Math.floor(ids.length / 2)), ids.slice(Math.floor(ids.length / 2))],
        };
        for (const [split, [first, second]] of Object.entries(halves)) {
          const a = await positions(pool, userId, mode.matchType, band, first);
          const b = await positions(pool, userId, mode.matchType, band, second);
          for (const x of a) {
            const y = b.find((row) => row.position === x.position);
            if (y) pairs.push({ split, a: x, b: y });
          }
        }
      }
      // 구단주 사이 실제 차이의 분산(τ²) = 번갈아 나눈 두 절반 차이의 공분산
      const inter = pairs.filter((pair) => pair.split === "interleaved");
      const ma = mean(inter.map((pair) => pair.a.gap));
      const mb = mean(inter.map((pair) => pair.b.gap));
      const tau2 = Math.max(mean(inter.map((pair) => (pair.a.gap - ma) * (pair.b.gap - mb))), 0);
      const shrunk = (p: Pos) => (p.gap * tau2) / (tau2 + p.error ** 2);
      console.log(`\n${mode.label}: 구단주 ${users.length}명, 자리 쌍 ${pairs.length}, τ² ${tau2.toFixed(2)}`);
      console.log(compare(`z ≥ ${CLEAR_MISTAKE_Z} (현재)`, (p) => p.gap / p.error >= CLEAR_MISTAKE_Z, pairs, full));
      console.log(compare("z ≥ 2.5", (p) => p.gap / p.error >= 2.5, pairs, full));
      console.log(compare("z ≥ 3", (p) => p.gap / p.error >= 3, pairs, full));
      console.log(compare("보정한 차이 ≥ 1", (p) => shrunk(p) >= 1, pairs, full));
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
