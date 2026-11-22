// 이미 적재한 경기의 선수별 기록과 슈팅 좌표를 넥슨 API에서 다시 받아 채운다. 기존 값과 전적은 바꾸지 않는다.
// 사용법: npm run backfill:details -- [--mode official|manager] [--limit 700] [--reserve 300] [--fill-division]
// 하루 한도에서 reserve만큼 남기고 멈춘다. 다음 날 다시 실행하면 이어서 채운다.
import "./load-env";
import { parseArgs } from "node:util";
import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "../src/lib/db";
import { enrichMatch, recordApiCall } from "../src/lib/ingest";
import { parseMode } from "../src/lib/modes";
import { DailyLimitError, NexonApiError, NexonClient } from "../src/lib/nexon";
import { normalizeMatch } from "../src/lib/transform";

const { values } = parseArgs({ options: { mode: { type: "string" }, limit: { type: "string" }, reserve: { type: "string" }, "fill-division": { type: "boolean" } } });
/** 상세는 있는데 등급이 빈 경기를 다시 받아 등급을 채운다. 재수집 때 등급을 저장하지 않던 버그(2026-11-10 수정)의 복구용이다. */
const fillDivision = values["fill-division"] === true;
const mode = parseMode(values.mode ?? "official");
const DAILY_LIMIT = 1000;
const reserve = Number(values.reserve ?? 300);

async function main() {
  const pool = getPool();
  const nexon = new NexonClient({
    apiKey: process.env.NEXON_API_KEY ?? "",
    recordCall: () => recordApiCall(pool),
    dailyLimit: DAILY_LIMIT - reserve,
  });
  // 등급 채우기는 상세가 이미 있고 양 팀 모두 등급이 빈 경기만 고른다. API에서 사라진 경기(unavailable_at)는 다시 묻지 않는다.
  const target = fillDivision
    ? `d.detail_level = 1 AND m.unavailable_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM Match_Details x WHERE x.match_id = m.match_id AND x.division IS NOT NULL)`
    : "d.detail_level = 0";
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT DISTINCT m.match_id, m.match_date
     FROM Matches m JOIN Match_Details d ON d.match_id = m.match_id
     WHERE m.match_type = ? AND ${target}
     -- 오래된 경기부터 받는다. 넥슨 API는 약 30일 지난 경기를 지우므로 오래된 것부터 사라진다.
     ORDER BY m.match_date ASC
     LIMIT ?`,
    [mode.matchType, Number(values.limit ?? 100000)],
  );
  console.log(`${mode.label}${fillDivision ? " 등급 채우기" : ""}: 대상 ${rows.length}경기`);

  let done = 0;
  let failed = 0;
  try {
    for (const row of rows) {
      try {
        const normalized = normalizeMatch(await nexon.getMatchDetail(row.match_id));
        if (normalized && (await enrichMatch(pool, normalized))) done += 1;
        else if (fillDivision) failed += 1;
        else {
          failed += 1;
          await pool.query("UPDATE Match_Details SET detail_level = -1 WHERE match_id = ?", [row.match_id]);
        }
      } catch (error) {
        // 오래되어 API에서 사라진 경기는 다시 시도해도 받을 수 없다.
        if (error instanceof NexonApiError && (error.status === 400 || error.status === 404)) {
          failed += 1;
          // 등급 채우기에서는 이미 있는 상세를 무효로 만들지 않고, 사라진 경기라는 표시만 남긴다.
          if (fillDivision) await pool.query("UPDATE Matches SET unavailable_at = UTC_TIMESTAMP() WHERE match_id = ?", [row.match_id]);
          else await pool.query("UPDATE Match_Details SET detail_level = -1 WHERE match_id = ?", [row.match_id]);
          continue;
        }
        throw error;
      }
      if (done % 50 === 0 && done > 0) console.log(`  ${done}경기 완료`);
    }
  } catch (error) {
    if (!(error instanceof DailyLimitError)) throw error;
    console.log("오늘 사용할 호출 수에 도달했습니다. 내일 다시 실행하면 이어서 채웁니다.");
  }
  console.log(`완료 ${done}경기, 받을 수 없는 경기 ${failed}건`);
  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
