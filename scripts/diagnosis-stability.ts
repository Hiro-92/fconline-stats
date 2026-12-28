// 진단 안정성 검증(보고서용). 한 구단주의 경기를 둘로 나눠 같은 진단을 따로 돌리고, 두 결과가 얼마나 일치하는지 센다.
//   ① 번갈아 나누기(홀수·짝수 번째 경기): 표본이 바뀌어도 같은 결론이 나오는가(신뢰도)
//   ② 날짜순 앞·뒤 절반: 시간이 지나도 같은 결론이 나오는가(시간 안정성)
// 화면과 같은 코드(getConcededProfile·buildFindings, getPositionMistakes)를 쓰고, "내 경기"만 그 절반으로 제한한다.
// 기준값(다른 팀 기록)은 화면과 같다. 실행 중에는 분석 캐시를 끈다.
// 끝에 판정 제외 지표(UNJUDGED_KEYS 등)의 복귀 검토를 모드마다 출력한다(src/lib/unjudged-review.ts).
//
// 사용법: npm run check:stability [-- --min-games 20]
import "./load-env";
import { writeFileSync } from "node:fs";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { buildFindings, comparable, MIN_CONCEDED_BASE, type ConcededFinding } from "../src/lib/conceded";
import { getAdminPool } from "../src/lib/db";
import { MODE_LIST } from "../src/lib/modes";
import { getConcededProfile, getPositionMistakes, MIN_POSITION_BASE, type PositionMistake } from "../src/lib/official";
import { MISTAKE_DIRECTION } from "../src/lib/position-mistakes";
import { peerBand, type TierRange } from "../src/lib/tiers";
import { describeReview, reviewUnjudged, type ByMetric, type SplitKey } from "../src/lib/unjudged-review";

process.env.QUERY_CACHE = "off";

const arg = (name: string, fallback: number) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? Number(process.argv[i + 1]) : fallback;
};
const MIN_GAMES = arg("--min-games", 20);

/** "내 경기" 조건에 match_id 목록을 더해 보내는 풀. 그 밖의 쿼리는 그대로 보낸다. */
function halfPool(pool: Pool, matchIds: string[]): Pool {
  const query = (sql: string, params: unknown[]) => {
    if (sql.includes("SELECT 'mine' AS scope, defense.* FROM defense WHERE user_id = ?")) {
      const next = [...params];
      next.splice(3, 0, matchIds); // [userId, mt, userId, (ids), from, from, to]
      return pool.query(sql.replace("SELECT 'mine' AS scope, defense.* FROM defense WHERE user_id = ?", "SELECT 'mine' AS scope, defense.* FROM defense WHERE user_id = ? AND match_id IN (?)"), next);
    }
    const mine = /(mine AS \([\s\S]*?FROM apps\s+WHERE user_id = \?)/;
    if (sql.includes("top_player AS") && mine.test(sql)) {
      const next = [...params];
      next.splice(2, 0, matchIds); // [mt, userId, (ids), userId, from, from, to, userId]
      return pool.query(sql.replace(mine, "$1 AND match_id IN (?)"), next);
    }
    return pool.query(sql, params);
  };
  return new Proxy(pool, { get: (target, key) => (key === "query" ? query : Reflect.get(target, key)) });
}

interface Half {
  findings: ConcededFinding[];
  mistakes: PositionMistake[];
}

async function diagnose(pool: Pool, userId: string, matchType: number, band: TierRange | null, ids: string[]): Promise<Half> {
  const p = halfPool(pool, ids);
  let conceded = await getConcededProfile(p, userId, matchType, band);
  if (band && (conceded.base?.games ?? 0) < MIN_CONCEDED_BASE) conceded = await getConcededProfile(p, userId, matchType, null);
  let mistakes = await getPositionMistakes(p, userId, matchType, band);
  if (band && mistakes.every((row) => row.baseGames < MIN_POSITION_BASE)) mistakes = await getPositionMistakes(p, userId, matchType, null);
  return { findings: comparable(conceded) ? buildFindings(conceded, matchType) : [], mistakes };
}

function pearson(pairs: [number, number][]): number | null {
  if (pairs.length < 5) return null;
  const n = pairs.length;
  const mx = pairs.reduce((s, [x]) => s + x, 0) / n;
  const my = pairs.reduce((s, [, y]) => s + y, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (const [x, y] of pairs) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
    syy += (y - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

/** 한쪽 절반에서 '미스 많음'인 자리가 다른 쪽에서도 평균보다 미스가 많은(차이 > 0) 비율. 우연이면 약 50%다. */
function direction(gaps: [number, number][], flags: [boolean, boolean][]) {
  const other: number[] = [];
  flags.forEach(([a, b], i) => {
    if (a) other.push(gaps[i][1]);
    if (b) other.push(gaps[i][0]);
  });
  return { flagged: other.length, otherSideHigher: round(other.length > 0 ? other.filter((gap) => gap > 0).length / other.length : null, 3) };
}

/** 두 절반의 판정(참/거짓) 쌍에서 재현율·기저율·카파 */
function agreement(pairs: [boolean, boolean][]) {
  const n = pairs.length;
  const a = pairs.filter(([x]) => x).length;
  const b = pairs.filter(([, y]) => y).length;
  const both = pairs.filter(([x, y]) => x && y).length;
  const agree = pairs.filter(([x, y]) => x === y).length / Math.max(n, 1);
  const pe = (a / n) * (b / n) + (1 - a / n) * (1 - b / n);
  // 한쪽에서 나쁨이면 다른 쪽에서도 나쁨인 비율(양방향 평균)
  const reproduced = a + b > 0 ? (2 * both) / (a + b) : null;
  return { n, flaggedA: a, flaggedB: b, both, reproduced, baseRate: (a + b) / (2 * n), kappa: pe < 1 ? (agree - pe) / (1 - pe) : null };
}

const round = (value: number | null, digits = 2) => (value === null ? null : Number(value.toFixed(digits)));

async function main() {
  const pool = getAdminPool();
  const report: Record<string, unknown> = { minGames: MIN_GAMES, computedAt: new Date().toISOString() };
  try {
    for (const mode of MODE_LIST) {
      const [users] = await pool.query<RowDataPacket[]>(
        `SELECT d.user_id, COUNT(*) AS n FROM Match_Details d JOIN Matches m ON m.match_id = d.match_id JOIN Match_Details o ON o.match_id = d.match_id AND o.user_id <> d.user_id
         WHERE m.match_type = ? AND d.match_end_type = 0 AND d.detail_level = 1 AND o.detail_level = 1 GROUP BY d.user_id HAVING n >= ?`,
        [mode.matchType, MIN_GAMES],
      );
      const splits: Record<string, { z: Map<string, [number, number][]>; worse: [boolean, boolean][]; gap: [number, number][]; high: [boolean, boolean][]; anyFinding: [boolean, boolean][] }> = {};
      for (const split of ["interleaved", "chronological"]) splits[split] = { z: new Map(), worse: [], gap: [], high: [], anyFinding: [] };
      let fullWorse = 0, fullRows = 0;

      for (const user of users) {
        const userId = String(user.user_id);
        const [matches] = await pool.query<RowDataPacket[]>(
          `SELECT d.match_id, d.division FROM Match_Details d JOIN Matches m ON m.match_id = d.match_id JOIN Match_Details o ON o.match_id = d.match_id AND o.user_id <> d.user_id
           WHERE m.match_type = ? AND d.user_id = ? AND d.match_end_type = 0 AND d.detail_level = 1 AND o.detail_level = 1 ORDER BY m.match_date, d.match_id`,
          [mode.matchType, userId],
        );
        const ids = matches.map((row) => String(row.match_id));
        // 화면과 같은 비교 구간: 최근 등급 ± 구간. 두 모드 모두 등급이 있고, 등급을 모르면 전 등급이다.
        const latest = matches.at(-1)?.division;
        const band = latest !== null && latest !== undefined ? peerBand(Number(latest)) : null;

        const full = await diagnose(pool, userId, mode.matchType, band, ids);
        fullRows += full.findings.length;
        fullWorse += full.findings.filter((row) => row.worse).length;

        const halves = {
          interleaved: [ids.filter((_, i) => i % 2 === 0), ids.filter((_, i) => i % 2 === 1)],
          chronological: [ids.slice(0, Math.floor(ids.length / 2)), ids.slice(Math.floor(ids.length / 2))],
        };
        for (const [split, [first, second]] of Object.entries(halves)) {
          const [a, b] = [await diagnose(pool, userId, mode.matchType, band, first), await diagnose(pool, userId, mode.matchType, band, second)];
          const acc = splits[split];
          if (a.findings.length > 0 && b.findings.length > 0) {
            acc.anyFinding.push([a.findings.some((row) => row.worse), b.findings.some((row) => row.worse)]);
            for (const row of a.findings) {
              const other = b.findings.find((x) => x.key === row.key);
              if (!other) continue;
              acc.worse.push([row.worse, other.worse]);
              if (row.z !== null && other.z !== null) {
                const list = acc.z.get(row.key) ?? [];
                list.push([row.z, other.z]);
                acc.z.set(row.key, list);
              }
            }
          }
          for (const row of a.mistakes) {
            const other = b.mistakes.find((x) => x.position === row.position);
            if (!other || row.gap === null || other.gap === null || row.games < 5 || other.games < 5) continue;
            acc.gap.push([row.gap, other.gap]);
            acc.high.push([row.clearlyHigh, other.clearlyHigh]);
          }
        }
      }

      const summary: Record<string, unknown> = { users: users.length, fullWorseRate: round(fullRows > 0 ? fullWorse / fullRows : null, 3) };
      for (const [split, acc] of Object.entries(splits)) {
        const allZ = [...acc.z.values()].flat();
        summary[split] = {
          concededZ: { r: round(pearson(allZ)), pairs: allZ.length, byMetric: Object.fromEntries([...acc.z].map(([key, list]) => [key, { r: round(pearson(list)), n: list.length }])) },
          concededWorse: Object.fromEntries(Object.entries(agreement(acc.worse)).map(([k, v]) => [k, typeof v === "number" ? round(v, 3) : v])),
          anyConcededWorse: Object.fromEntries(Object.entries(agreement(acc.anyFinding)).map(([k, v]) => [k, typeof v === "number" ? round(v, 3) : v])),
          mistakeGap: { r: round(pearson(acc.gap)), pairs: acc.gap.length },
          mistakeHigh: Object.fromEntries(Object.entries(agreement(acc.high)).map(([k, v]) => [k, typeof v === "number" ? round(v, 3) : v])),
          mistakeDirection: direction(acc.gap, acc.high),
        };
      }
      // 판정 제외 지표 복귀 검토: 반올림 전 r로 판단한다(0.395가 0.40으로 올라가 기준을 넘지 않도록).
      const zByMetric = Object.fromEntries(
        Object.entries(splits).map(([split, acc]) => [split, Object.fromEntries([...acc.z].map(([key, list]) => [key, { r: pearson(list), n: list.length }]))]),
      ) as Record<SplitKey, ByMetric>;
      const review = reviewUnjudged(mode.matchType, zByMetric);
      summary.unjudgedReview = review.map((row) => ({
        key: row.key, scope: row.scope, status: row.status,
        interleaved: { r: round(row.interleaved.r), n: row.interleaved.n },
        chronological: { r: round(row.chronological.r), n: row.chronological.n },
      }));
      report[mode.key] = summary;
      console.log(`${mode.label}: 구단주 ${users.length}명 완료`);
      for (const row of review) console.log(`  ${describeReview(row)}`);
      // 화면 설명에 쓰는 방향 일치 값(src/lib/position-mistakes.ts)과 다르면 바꿀 값을 알린다.
      const shares = Object.values(splits)
        .map((acc) => direction(acc.gap, acc.high).otherSideHigher)
        .filter((value): value is number => value !== null)
        .map((value) => Math.round(100 * value));
      if (shares.length > 0) {
        const measured = { low: Math.min(...shares), high: Math.max(...shares), owners: users.length };
        const shown = MISTAKE_DIRECTION[mode.key];
        if (!shown || shown.low !== measured.low || shown.high !== measured.high || shown.owners !== measured.owners) {
          console.log(`  화면 값과 다름: MISTAKE_DIRECTION.${mode.key}를 ${JSON.stringify(measured)}로 바꾸세요(지금 ${JSON.stringify(shown ?? null)}).`);
        }
      }
    }
    const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : null;
    const text = JSON.stringify(report, null, 2);
    if (out) writeFileSync(out, text);
    console.log(text);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
