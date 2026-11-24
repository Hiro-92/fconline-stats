// 데이터 축적 스크립트. 시드 유저를 먼저 수집한 뒤, 경기에서 만난 상대 유저를 따라가며 수집한다.
// 진행 상태는 DB에 있으므로 다음 날 다시 실행하면 이어서 수집한다.
//
// 사용법: npm run collect -- [옵션]
//   --mode 모드          manager(감독모드, 기본) 또는 official(공식경기)
//   --seed 닉네임        먼저 수집할 유저. 여러 번 쓸 수 있다.
//   --per-user N        유저당 경기 수 (기본 50, 최대 100)
//   --max-users N       시드 외에 따라갈 유저 수 (0이면 시드만 수집)
//   --division-from N   이 등급 구간의 유저만 따라간다. 코드는 작을수록 높은 등급이다.
//   --division-to N     (예: 마스터1 1700 ~ 월드클래스1 2000)
//   --reserve N         웹 검색용으로 남겨 둘 호출 수 (기본 300)
import "./load-env";
import { parseArgs } from "node:util";
import { getPool } from "../src/lib/db";
import { DailyLimitError, nextUserToSync, recordApiCall, RESYNC_COOLDOWN_HOURS, syncUser, type DivisionRange } from "../src/lib/ingest";
import { parseMode } from "../src/lib/modes";
import { NexonClient } from "../src/lib/nexon";

const { values } = parseArgs({
  options: {
    mode: { type: "string" },
    seed: { type: "string", multiple: true, default: [] },
    "per-user": { type: "string", default: "50" },
    reserve: { type: "string", default: "300" },
    "max-users": { type: "string" },
    "division-from": { type: "string" },
    "division-to": { type: "string" },
  },
});

function divisionRange(): DivisionRange | undefined {
  const { "division-from": from, "division-to": to } = values;
  if (from === undefined && to === undefined) return undefined;
  if (from === undefined || to === undefined) throw new Error("--division-from과 --division-to는 함께 지정해야 합니다.");
  return { from: Number(from), to: Number(to) };
}

async function main() {
  const pool = getPool();
  const dailyLimit = Number(process.env.NEXON_DAILY_LIMIT ?? 1000) - Number(values.reserve);
  const perUser = Number(values["per-user"]);
  const range = divisionRange();
  const mode = parseMode(values.mode);
  console.log(`수집 모드: ${mode.label}`);
  const nexon = new NexonClient({
    apiKey: process.env.NEXON_API_KEY ?? "",
    dailyLimit,
    recordCall: () => recordApiCall(pool),
  });

  let totalInserted = 0;
  const report = (nickname: string, result: { listed: number; inserted: number; skipped: number }) => {
    totalInserted += result.inserted;
    console.log(`${nickname}: 목록 ${result.listed}, 신규 ${result.inserted}, 제외 ${result.skipped} (누적 신규 ${totalInserted})`);
  };

  try {
    for (const nickname of values.seed) {
      const ouid = await nexon.getOuid(nickname);
      if (!ouid) {
        console.warn(`시드를 찾을 수 없음: ${nickname}`);
        continue;
      }
      await pool.execute(
        "INSERT INTO Users (user_id, nickname) VALUES (?, ?) AS new ON DUPLICATE KEY UPDATE nickname = new.nickname",
        [ouid, nickname],
      );
      report(nickname, await syncUser(pool, nexon, ouid, perUser, mode.matchType));
    }

    const maxUsers = values["max-users"] ? Number(values["max-users"]) : Infinity;
    for (let processed = 0; processed < maxUsers; processed++) {
      const next = await nextUserToSync(pool, mode.matchType, range);
      if (!next) {
        // 고를 유저가 없으면 이 모드(구간)의 유저를 모두 최근 24시간 안에 받았거나, 아직 그 모드의 경기 기록이 없는 것이다.
        console.log(
          `${range ? "해당 등급 구간에서 " : ""}수집할 유저가 없습니다. 이 모드 유저를 모두 최근 ${RESYNC_COOLDOWN_HOURS}시간 안에 받았거나 경기 기록이 없습니다. 새로 시작하려면 --seed로 유저를 지정하세요.`,
        );
        break;
      }
      try {
        report(next.nickname, await syncUser(pool, nexon, next.userId, perUser, mode.matchType));
      } catch (error) {
        if (error instanceof DailyLimitError) throw error;
        // 문제 유저 하나에 멈춰 같은 유저를 무한 반복하지 않도록 수집 시각을 기록하고 넘어간다.
        console.error(`${next.nickname} 수집 실패:`, error);
        await pool.execute("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() WHERE user_id = ?", [next.userId]);
      }
    }
  } catch (error) {
    if (!(error instanceof DailyLimitError)) throw error;
    console.log(`오늘 수집 한도(${dailyLimit}건)에 도달해 중단합니다. 이번 실행 신규 ${totalInserted}경기.`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
