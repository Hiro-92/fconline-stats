// 실제 API 응답을 받아 구조를 출력하고, 익명화한 fixture를 저장한다.
// 사용법: npm run probe -- 닉네임 [닉네임...]  (경기가 있는 첫 닉네임을 사용한다)
import "./load-env";
import { mkdirSync, writeFileSync } from "node:fs";
import { getPool } from "../src/lib/db";
import { recordApiCall } from "../src/lib/ingest";
import { MODES } from "../src/lib/modes";
import { NexonClient } from "../src/lib/nexon";

function shape(value: unknown): unknown {
  if (Array.isArray(value)) return value.length ? [`길이 ${value.length}`, shape(value[0])] : [];
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shape(item)]));
  }
  return value === null ? "null" : `${typeof value}: ${value}`;
}

async function main() {
  const pool = getPool();
  const nexon = new NexonClient({
    apiKey: process.env.NEXON_API_KEY ?? "",
    dailyLimit: Number(process.env.NEXON_DAILY_LIMIT ?? 1000),
    recordCall: () => recordApiCall(pool),
  });

  try {
    for (const nickname of process.argv.slice(2)) {
      const ouid = await nexon.getOuid(nickname);
      console.log(`닉네임 조회 → ${ouid ? "찾음" : "없음"}`);
      if (!ouid) continue;

      const ids = await nexon.getMatchIds(ouid, MODES.official.matchType, 5);
      console.log(`공식경기 ID ${ids.length}개`);
      if (ids.length === 0) continue;

      console.log("maxdivision:", JSON.stringify(await nexon.getMaxDivision(ouid)));

      const detail = await nexon.getMatchDetail(ids[0]);
      detail.matchInfo?.forEach((side, index) => {
        side.ouid = `ouid-${index + 1}`;
        side.nickname = `user-${index + 1}`;
      });

      mkdirSync("src/lib/__fixtures__", { recursive: true });
      writeFileSync("src/lib/__fixtures__/match-detail.json", JSON.stringify(detail, null, 2));
      console.log(JSON.stringify(shape(detail), null, 1));
      return;
    }
    console.log("경기가 있는 닉네임을 찾지 못했습니다.");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
