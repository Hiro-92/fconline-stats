// 분석 결과 캐시(Query_Cache)를 미리 채운다. 매일 경기 수집이 끝난 뒤 돌린다(scripts/daily-collect.ps1).
// 경기 데이터가 바뀌면 캐시가 무효가 되므로, 수집 직후 첫 조회가 느리지 않게 모든 구단주가 함께 쓰는 기준값만 다시 계산해 둔다.
// 구단주별 결과(플레이 성향, 미스가 많은 자리 등)는 그 구단주를 처음 조회할 때 저장된다.
// 실점 진단·같은 구간 비교는 모드 전체 합계만 캐시하므로, 없는 구단주("")로 불러 합계만 채운다(유저 몫은 빈 결과다).
//
// 사용법: npm run cache:warm
import "./load-env";
import { getGlobalFirstGoal, getPeerComparison, getWinConditions } from "../src/lib/analytics";
import { getAdminPool } from "../src/lib/db";
import { MODE_LIST } from "../src/lib/modes";
import { getConcededProfile, getLossBaselines } from "../src/lib/official";
import { peerBand } from "../src/lib/tiers";

/** 등급 코드(작을수록 높은 등급, 공식경기·감독모드 공통). 구단주 화면은 내 등급 ± 구간을 기준으로 쓴다. */
const DIVISIONS = Array.from({ length: 24 }, (_, i) => 800 + i * 100);

async function main() {
  const pool = getAdminPool();
  const started = Date.now();
  try {
    for (const mode of MODE_LIST) {
      await getLossBaselines(pool, mode.matchType);
      await getWinConditions(pool, mode.matchType);
      await getGlobalFirstGoal(pool, mode.matchType);
      await getConcededProfile(pool, "", mode.matchType, null);
      for (const division of DIVISIONS) {
        const band = peerBand(division)!;
        if (mode.key === "official") await getWinConditions(pool, mode.matchType, band);
        // 감독모드도 같은 등급 코드로 구간 기준을 쓴다.
        await getConcededProfile(pool, "", mode.matchType, band);
        await getPeerComparison(pool, "", mode.matchType, band);
      }
      console.log(`${mode.label}: 기준값 캐시 채움`);
    }
    console.log(`완료 (${((Date.now() - started) / 1000).toFixed(1)}초)`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
