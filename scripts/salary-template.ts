// 급여를 입력할 CSV 틀을 만든다. 해당 모드에서 많이 출전한 선수 순이며 이미 있는 값은 유지한다.
// 사용법: npm run salary:template -- [--mode manager|official] [--limit 100]
import "./load-env";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { getPlayerUsage } from "../src/lib/analytics";
import { getPool } from "../src/lib/db";
import { parseMode } from "../src/lib/modes";
import { buildSalaryCsv, parseSalaryCsv } from "../src/lib/salary-csv";

const FILE = "data/salaries.csv";
const { values } = parseArgs({ options: { mode: { type: "string" }, limit: { type: "string", default: "100" } } });

async function main() {
  const pool = getPool();
  try {
    const typed = existsSync(FILE) ? parseSalaryCsv(readFileSync(FILE, "utf8")).rows : [];
    const salaries = new Map(typed.map((row) => [row.spid, row.salary]));
    const mode = parseMode(values.mode);

    const players = await getPlayerUsage(pool, Number(values.limit), mode.matchType);
    mkdirSync("data", { recursive: true });
    writeFileSync(FILE, buildSalaryCsv(players.map((player) => ({ ...player, salary: salaries.get(player.spid) ?? player.salary }))));
    console.log(`${FILE}: ${mode.label} 선수 ${players.length}명. 빈 급여를 채운 뒤 npm run salary:import 를 실행하세요.`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
