// data/salaries.csv의 빈 급여를 FC 온라인 인벤 선수 페이지에서 저속으로 채운다.
// DB는 바꾸지 않는다. 확인 후 npm run salary:import 로 반영한다.
// 사용법: npm run salary:inven -- [--limit N]
//
// 지키는 규칙
// - 과제용 소량 수집이다. 결과를 공개 저장소에 올리거나 재배포하지 않는다.
// - 시작할 때 robots.txt를 확인해 경로가 막혀 있으면 실행하지 않는다.
// - 선수 평가 경로(/dataninfo/rate/)는 robots.txt가 막고 있으므로 접근하지 않는다.
// - 3초에 1건만 요청하고, 차단이나 서버 오류가 오면 재시도 없이 멈춘다.
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { extractSalary, isPathAllowed } from "../src/lib/inven-salary";
import { pendingSpids, setSalary } from "../src/lib/salary-csv";

const FILE = "data/salaries.csv";
const HOST = "https://fifaonline4.inven.co.kr";
const PATH = "/dataninfo/player/";
const DELAY_MS = 3000;
const MAX_CONSECUTIVE_FAILURES = 5;
const HEADERS = { "User-Agent": "fconline-stats-student-db-project" };

const { values } = parseArgs({ options: { limit: { type: "string" } } });

async function main() {
  const robots = await fetch(`${HOST}/robots.txt`, { headers: HEADERS });
  if (!robots.ok) throw new Error(`robots.txt를 확인하지 못해 중단합니다: ${robots.status}`);
  if (!isPathAllowed(await robots.text(), PATH)) throw new Error(`robots.txt가 ${PATH}를 막고 있어 중단합니다.`);

  let csv = readFileSync(FILE, "utf8");
  const targets = pendingSpids(csv).slice(0, values.limit ? Number(values.limit) : undefined);
  console.log(`대상 ${targets.length}명, 예상 ${Math.ceil((targets.length * DELAY_MS) / 60000)}분`);

  let filled = 0;
  let consecutiveFailures = 0;
  const failed: string[] = [];

  for (const [index, spid] of targets.entries()) {
    if (index > 0) await sleep(DELAY_MS);

    const response = await fetch(`${HOST}${PATH}?code=${spid}`, { headers: HEADERS });
    if (response.status === 403 || response.status === 429 || response.status >= 500) {
      console.error(`응답 ${response.status}: 재시도 없이 중단합니다. 지금까지 ${filled}명을 저장했습니다.`);
      process.exitCode = 1;
      break;
    }

    const result = response.ok ? extractSalary(await response.text(), spid) : { error: `응답 ${response.status}` };
    if ("salary" in result) {
      csv = setSalary(csv, spid, result.salary);
      writeFileSync(FILE, csv); // 중간에 멈춰도 이어서 실행할 수 있도록 건마다 저장한다.
      filled += 1;
      consecutiveFailures = 0;
      console.log(`[${index + 1}/${targets.length}] ${spid}: ${result.salary}`);
    } else {
      failed.push(`${spid}: ${result.error}`);
      consecutiveFailures += 1;
      console.warn(`[${index + 1}/${targets.length}] ${spid}: 건너뜀 (${result.error})`);
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        console.error("연속 실패가 많아 페이지 구조가 바뀐 것으로 보고 중단합니다.");
        process.exitCode = 1;
        break;
      }
    }
  }

  console.log(`완료: ${filled}명 저장, ${failed.length}명 실패`);
  if (failed.length > 0) console.log(failed.join("\n"));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
