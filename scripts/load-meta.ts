// 넥슨 공개 메타데이터(인증 불필요)로 선수 이름과 시즌을 채운다. 호출 한도를 쓰지 않는다.
// 여러 번 실행해도 안전하다. 사용법: npm run meta:load
import "./load-env";
import { getPool } from "../src/lib/db";

const BASE = "https://open.api.nexon.com/static/fconline/meta";
const BATCH = 2000;

async function fetchJson<T>(name: string): Promise<T> {
  const response = await fetch(`${BASE}/${name}.json`);
  if (!response.ok) throw new Error(`${name}.json 다운로드 실패: ${response.status}`);
  return (await response.json()) as T;
}

async function main() {
  const pool = getPool();
  try {
    const seasons = await fetchJson<{ seasonId: number; className: string }[]>("seasonid");
    // "ICON TM (ICON The Moment)" → "ICON TM"
    const seasonRows = seasons.map((season) => [season.seasonId, season.className.split(" (")[0]]);
    await pool.query(
      "INSERT INTO Seasons (season_id, name) VALUES ? AS new ON DUPLICATE KEY UPDATE name = new.name",
      [seasonRows],
    );
    console.log(`시즌 ${seasonRows.length}개`);

    const players = await fetchJson<{ id: number; name: string }[]>("spid");
    for (let start = 0; start < players.length; start += BATCH) {
      const rows = players.slice(start, start + BATCH).map((player) => [player.id, player.name]);
      await pool.query(
        "INSERT INTO Players (spid, name) VALUES ? AS new ON DUPLICATE KEY UPDATE name = new.name",
        [rows],
      );
    }
    console.log(`선수 ${players.length}명`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
