// FC 온라인 인벤에서 선수 능력치, 클럽 경력, 시세, 급여와 팀컬러 규칙을 저속으로 받아 DB에 넣는다.
// 사용법: npm run inven:players -- [--mode official|manager|all] [--min-apps 5] [--limit N] [--user 닉네임] [--refresh-days N]
//   --all-cards: 경기 출전과 상관없이 모든 카드(출전 카드 먼저, 나머지는 최신 시즌부터). 중단해도 이어서 받는다.
//   --mode all: 모든 모드의 출전 카드. --refresh-days N: 정보가 N일보다 오래된 카드도 다시 받아 시세를 갱신한다(없는 카드가 먼저).
//   --seasons 300,325 | live [--since YYYY-MM-DD] [--all-cards]: 라이브 부스트로 능력치가 바뀐 시즌의 카드를 다시 받는다.
//         --since(기본 오늘, KST) 전에 받은 카드만 대상이라 중단해도 같은 명령으로 이어서 받는다.
//         기본은 경기에 나온 카드만, --all-cards를 더하면 그 시즌의 모든 카드(출전이 많은 순)다.
//         npm run inven:teamcolors
//
// 지키는 규칙: 과제용 소량 수집이다. 결과를 공개 저장소에 올리거나 재배포하지 않는다.
// 시작할 때 robots.txt를 확인하고, 2초에 1건만 요청하며, 차단이나 서버 오류가 오면 재시도 없이 멈춘다.
import "./load-env";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import type { Pool, RowDataPacket } from "mysql2/promise";
import { getPool } from "../src/lib/db";
import { parsePlayerPage, parseTeamColorCounts, parseTeamColorList, type PlayerPage } from "../src/lib/inven-player";
import { parseSeasonList, refreshCutoff } from "../src/lib/inven-refresh";
import { isPathAllowed } from "../src/lib/inven-salary";
import { parseMode } from "../src/lib/modes";

const HOST = "https://fifaonline4.inven.co.kr";
// 요청 시작 간격. robots.txt에 Crawl-delay가 없어 2초(초당 0.5건)로 둔다. 페이지 응답(약 1.3초)을 기다린 시간도 이 간격에 포함한다.
const DELAY_MS = 2000;
let lastRequestAt = 0;

/** 직전 요청 시작부터 DELAY_MS가 지날 때까지만 기다린다. */
async function pace() {
  const wait = lastRequestAt + DELAY_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastRequestAt = Date.now();
}
const MAX_CONSECUTIVE_FAILURES = 5;
const HEADERS = { "User-Agent": "fconline-stats-student-db-project" };

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    mode: { type: "string" }, "min-apps": { type: "string" }, limit: { type: "string" }, user: { type: "string" }, "refresh-days": { type: "string" }, "all-cards": { type: "boolean" },
    seasons: { type: "string" }, since: { type: "string" },
  },
});

class Blocked extends Error {}

const NETWORK_RETRIES = 3;
const NETWORK_RETRY_MS = 30_000;

/**
 * 연결이 잠깐 끊기는 네트워크 오류(fetch failed, ECONNRESET)는 30초 쉬고 3번까지 다시 시도한다.
 * 본문을 읽는 도중 끊기는 경우("terminated")도 같은 재시도에 포함한다.
 * 차단으로 볼 수 있는 403·429·5xx 응답은 재시도하지 않고 바로 멈춘다.
 */
async function fetchPage(path: string): Promise<string | null> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(`${HOST}${path}`, { headers: HEADERS });
      if (response.status === 403 || response.status === 429 || response.status >= 500) throw new Blocked(`응답 ${response.status}`);
      return response.ok ? await response.text() : null;
    } catch (error) {
      if (!(error instanceof TypeError) || attempt >= NETWORK_RETRIES) throw error;
      console.warn(`네트워크 오류로 ${NETWORK_RETRY_MS / 1000}초 뒤 다시 시도합니다 (${attempt + 1}/${NETWORK_RETRIES})`);
      await sleep(NETWORK_RETRY_MS);
    }
  }
}

async function ensureAllowed(path: string) {
  const robots = await fetch(`${HOST}/robots.txt`, { headers: HEADERS });
  if (!robots.ok) throw new Error(`robots.txt를 확인하지 못해 중단합니다: ${robots.status}`);
  if (!isPathAllowed(await robots.text(), path)) throw new Error(`robots.txt가 ${path}를 막고 있어 중단합니다.`);
}

async function savePlayer(pool: Pool, page: PlayerPage) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `UPDATE Players SET salary = ?, salary_updated_at = UTC_TIMESTAMP(), nation = ?, main_position = ?, main_ovr = ?, skill_moves = ?,
         left_foot = ?, right_foot = ?, height_cm = ?, weight_kg = ?, traits = ?, info_updated_at = UTC_TIMESTAMP()
       WHERE spid = ?`,
      [page.salary, page.nation, page.mainPosition, page.mainOvr, page.skillMoves, page.leftFoot, page.rightFoot, page.heightCm, page.weightKg, JSON.stringify(page.traits), page.spid],
    );
    for (const [name, description] of Object.entries(page.traitDescriptions)) {
      await connection.execute(
        `INSERT INTO Traits (name, description, is_ai, updated_at) VALUES (?, ?, ?, UTC_TIMESTAMP())
         ON DUPLICATE KEY UPDATE description = VALUES(description), is_ai = VALUES(is_ai), updated_at = VALUES(updated_at)`,
        [name, description.slice(0, 255), description.startsWith("(AI)")],
      );
    }
    await connection.execute("DELETE FROM Player_Position_Ovr WHERE spid = ?", [page.spid]);
    for (const [position, ovr] of Object.entries(page.positionOvr)) {
      await connection.execute("INSERT INTO Player_Position_Ovr (spid, position, ovr) VALUES (?, ?, ?)", [page.spid, position, ovr]);
    }
    await connection.execute("DELETE FROM Player_Abilities WHERE spid = ?", [page.spid]);
    for (const [ability, value] of Object.entries(page.abilities)) {
      await connection.execute("INSERT INTO Player_Abilities (spid, ability, value) VALUES (?, ?, ?)", [page.spid, ability, value]);
    }
    await connection.execute("DELETE FROM Player_Clubs WHERE spid = ?", [page.spid]);
    for (const club of page.clubs) {
      await connection.execute(
        "INSERT IGNORE INTO Player_Clubs (spid, club, from_year, to_year, is_loan) VALUES (?, ?, ?, ?, ?)",
        [page.spid, club.club, club.fromYear, club.toYear, club.isLoan],
      );
    }
    for (const price of page.prices) {
      await connection.execute(
        `INSERT INTO Player_Prices (spid, grade, source, price, price_date) VALUES (?, ?, 'inven', ?, ?)
         ON DUPLICATE KEY UPDATE price = VALUES(price), price_date = VALUES(price_date)`,
        [page.spid, price.grade, price.price, price.date],
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function collectPlayers(pool: Pool) {
  await ensureAllowed("/dataninfo/player/");
  const allModes = values.mode === "all";
  const mode = parseMode(values.mode ?? "official");
  const refreshDays = Math.max(0, Number(values["refresh-days"] ?? 0)) || 0;
  const fetchCard = cardFetcher(pool);
  if (values.seasons !== undefined) return refreshSeasons(pool, fetchCard);
  if (values["all-cards"]) return collectAllCards(pool, refreshDays, fetchCard);
  // --user를 주면 그 유저의 경기에 나온 선수 전원을, 아니면 많이 출전한 선수부터 받는다.
  const [rows] = values.user
    ? await pool.query<RowDataPacket[]>(
        `SELECT DISTINCT ms.spid
         FROM Match_Squad ms
         JOIN Users u ON u.user_id = ms.user_id
         JOIN Players p ON p.spid = ms.spid
         JOIN Matches m ON m.match_id = ms.match_id
         WHERE u.nickname = ? AND m.match_type = ? AND ms.position <> 28 AND NOT EXISTS (SELECT 1 FROM Player_Position_Ovr o WHERE o.spid = ms.spid)`,
        [values.user, mode.matchType],
      )
    : await pool.query<RowDataPacket[]>(
        // 정보가 없는 카드를 먼저, 그다음 --refresh-days보다 오래된 카드(시세 갱신용)를 출전이 많은 순으로 받는다.
        `SELECT ms.spid, MAX(p.info_updated_at IS NULL) AS missing
         FROM Match_Squad ms
         JOIN Matches m ON m.match_id = ms.match_id
         JOIN Players p ON p.spid = ms.spid
         WHERE ${allModes ? "1 = 1" : "m.match_type = ?"} AND ms.position <> 28 AND ms.rating IS NOT NULL
           AND (NOT EXISTS (SELECT 1 FROM Player_Position_Ovr o WHERE o.spid = ms.spid)
                ${refreshDays > 0 ? `OR p.info_updated_at < UTC_TIMESTAMP() - INTERVAL ${refreshDays} DAY` : ""})
         GROUP BY ms.spid
         HAVING COUNT(*) >= ?
         ORDER BY missing DESC, COUNT(*) DESC
         LIMIT ?`,
        [...(allModes ? [] : [mode.matchType]), Number(values["min-apps"] ?? 5), Number(values.limit ?? 100000)],
      );
  const minutes = Math.ceil((rows.length * DELAY_MS) / 60000);
  console.log(`대상 ${rows.length}명, 예상 ${minutes >= 120 ? `약 ${Math.round(minutes / 60)}시간` : `${minutes}분`}`);

  let saved = 0;
  for (const [index, row] of rows.entries()) {
    await pace();
    if ((await fetchCard(Number(row.spid), `${index + 1}/${rows.length}`)) === "saved") {
      saved += 1;
      if (saved % 25 === 0) console.log(`[${index + 1}/${rows.length}] ${saved}명 저장`);
    }
  }
  console.log(`완료: ${saved}명 저장`);
}

/**
 * 라이브 부스트 시즌 재수집. 고른 시즌의 카드 중 기준 시각 전에 받은 카드를 출전이 많은 순으로 다시 받는다.
 * 끝나면 주 포지션 OVR이 바뀐 카드 수를 알려 준다(0이면 그 사이 부스트 변동이 없었다는 뜻이다).
 */
async function refreshSeasons(pool: Pool, fetchCard: ReturnType<typeof cardFetcher>) {
  const selection = parseSeasonList(values.seasons ?? "");
  const cutoff = refreshCutoff(values.since);
  const [seasons] = await pool.query<RowDataPacket[]>(
    `SELECT season_id, name FROM Seasons WHERE season_id IN (?) ${selection.live ? "OR name LIKE '%LIVE%'" : ""} ORDER BY season_id`,
    [selection.ids.length > 0 ? selection.ids : [-1]],
  );
  const unknown = selection.ids.filter((id) => !seasons.some((row) => Number(row.season_id) === id));
  if (unknown.length > 0) throw new Error(`Seasons에 없는 시즌 번호입니다: ${unknown.join(", ")}`);
  if (seasons.length === 0) throw new Error("고른 시즌이 없습니다.");
  const seasonIds = seasons.map((row) => Number(row.season_id));

  // 인벤에 없는 카드(info_updated_at이 NULL이고 30일 안에 확인)와, 기준 시각 뒤에 확인했는데 인벤에서 사라진 카드는 다시 묻지 않는다.
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.spid, p.main_ovr, COALESCE(u.apps, 0) AS apps
     FROM Players p
     LEFT JOIN (SELECT spid, COUNT(*) AS apps FROM Match_Squad WHERE position <> 28 GROUP BY spid) u ON u.spid = p.spid
     WHERE p.spid DIV 1000000 IN (?)
       AND (p.info_updated_at < ? OR (p.info_updated_at IS NULL AND (p.info_checked_at IS NULL OR p.info_checked_at < UTC_TIMESTAMP() - INTERVAL 30 DAY)))
       AND (p.info_checked_at IS NULL OR p.info_checked_at < ?)
       ${values["all-cards"] ? "" : "AND u.apps IS NOT NULL"}
     ORDER BY apps DESC, p.spid DESC
     LIMIT ?`,
    [seasonIds, cutoff, cutoff, Number(values.limit ?? 100000)],
  );
  const minutes = Math.ceil((rows.length * DELAY_MS) / 60000);
  console.log(
    `라이브 시즌 재수집: ${seasons.map((row) => row.name).join(", ")} | ${values["all-cards"] ? "모든 카드" : "경기에 나온 카드"} 중 ${cutoff} (UTC) 전에 받은 ${rows.length}장` +
      `, 예상 ${minutes >= 120 ? `약 ${Math.round(minutes / 60)}시간` : `${minutes}분`}`,
  );

  const before = new Map(rows.map((row) => [Number(row.spid), row.main_ovr === null ? null : Number(row.main_ovr)]));
  const savedIds: number[] = [];
  for (const [index, row] of rows.entries()) {
    await pace();
    const spid = Number(row.spid);
    if ((await fetchCard(spid, `${index + 1}/${rows.length}`)) === "saved") savedIds.push(spid);
    if ((index + 1) % 100 === 0) console.log(`[${index + 1}/${rows.length}] ${savedIds.length}장 저장`);
  }
  let changed = 0;
  if (savedIds.length > 0) {
    const [after] = await pool.query<RowDataPacket[]>("SELECT spid, main_ovr FROM Players WHERE spid IN (?)", [savedIds]);
    // 처음 받은 카드(전에 OVR을 몰랐던 카드)는 부스트 변동으로 세지 않는다.
    changed = after.filter((row) => {
      const old = before.get(Number(row.spid));
      return old !== null && old !== undefined && row.main_ovr !== null && old !== Number(row.main_ovr);
    }).length;
  }
  console.log(`완료: ${savedIds.length}장 저장, 그중 전에 받은 값과 주 포지션 OVR이 다른 카드 ${changed}장`);
}

type CardResult = "saved" | "missing" | "failed";

/** 카드 1장을 받아 저장한다. 연속 실패(페이지 구조 변경 의심)는 여러 번 쌓이면 멈춘다. */
function cardFetcher(pool: Pool) {
  let consecutiveFailures = 0;
  return async (spid: number, label: string): Promise<CardResult> => {
    const html = await fetchPage(`/dataninfo/player/?code=${spid}`);
    const result = html === null ? { error: "페이지 없음" } : parsePlayerPage(html, spid);
    if ("page" in result) {
      await savePlayer(pool, result.page);
      consecutiveFailures = 0;
      return "saved";
    }
    if (html === null || result.error === "선수 코드 불일치") {
      // 인벤에 없는 카드다. 페이지 구조 문제가 아니므로 연속 실패로 세지 않고, 30일 동안 다시 묻지 않게 표시한다.
      await pool.execute("UPDATE Players SET info_checked_at = UTC_TIMESTAMP() WHERE spid = ?", [spid]);
      console.warn(`[${label}] ${spid}: 인벤에 없음`);
      return "missing";
    }
    consecutiveFailures += 1;
    console.warn(`[${label}] ${spid}: 건너뜀 (${result.error})`);
    if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) throw new Error("연속 실패가 많아 페이지 구조가 바뀐 것으로 보고 중단합니다.");
    return "failed";
  };
}

const ALL_CARDS_BATCH = 1000;

/**
 * 모든 카드. 경기에 나온 카드를 먼저(정보 없음 → 오래된 정보 순, 출전이 많은 순), 그다음 나머지를 최신 시즌부터 받는다.
 * 1,000장마다 순서를 다시 계산해서, 수집 중에 새 경기로 들어온 선발 카드가 앞으로 끼어들게 한다(약 35분 안에 채워진다).
 * 로그는 1,000장마다 한 줄(저장·인벤에 없음·실패 수와 남은 시간)만 남긴다.
 * 저장한 카드와 인벤에 없는 카드(30일 동안)는 조건에서 빠지고, 이번 실행에서 실패한 카드는 메모리에서 뺀다.
 */
async function collectAllCards(pool: Pool, refreshDays: number, fetchCard: ReturnType<typeof cardFetcher>) {
  const limit = Number(values.limit ?? Infinity);
  const failed = new Set<number>();
  let processed = 0;
  let saved = 0;
  console.log(`[${new Date().toLocaleString("ko-KR")}] 모든 카드 수집 시작: ${DELAY_MS / 1000}초에 1건, ${ALL_CARDS_BATCH.toLocaleString()}장마다 로그`);

  // 특성 사전(Traits)에 설명이 없는 특성은 그 특성을 가진 카드 하나를 먼저 다시 받아 설명을 채운다.
  // JSON_TABLE 결과와 테이블 컬럼의 정렬 규칙(collation)이 달라 SQL에서 바로 비교하지 않고 여기서 거른다.
  const [used] = await pool.query<RowDataPacket[]>(
    `SELECT t.name, MIN(p.spid) AS spid
     FROM Players p, JSON_TABLE(p.traits, '$[*]' COLUMNS (name VARCHAR(40) PATH '$')) t
     GROUP BY t.name`,
  );
  const [described] = await pool.query<RowDataPacket[]>("SELECT name FROM Traits");
  const known = new Set(described.map((row) => String(row.name)));
  const missing = used.filter((row) => !known.has(String(row.name)));
  for (const row of missing) {
    await pace();
    await fetchCard(Number(row.spid), `특성 ${row.name}`);
  }
  if (missing.length > 0) {
    const [[{ filled }]] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS filled FROM Traits");
    console.log(`특성 설명 채우기: ${missing.length}종 요청, 사전 ${filled}종`);
  }
  while (processed < limit) {
    const [[{ remaining }]] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS remaining FROM Players p ${allCardsWhere(refreshDays)}`);
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT p.spid FROM Players p ${allCardsWhere(refreshDays)}
       ORDER BY u.apps IS NOT NULL DESC, p.info_updated_at IS NULL DESC, u.apps DESC, p.spid DIV 1000000 DESC, p.spid DESC
       LIMIT ?`,
      [ALL_CARDS_BATCH + failed.size],
    );
    const batch = rows.map((row) => Number(row.spid)).filter((spid) => !failed.has(spid)).slice(0, Math.min(ALL_CARDS_BATCH, limit - processed));
    if (batch.length === 0) break;
    const left = Number(remaining) - failed.size;
    const startedAt = Date.now();
    const counts = { saved: 0, missing: 0, failed: 0 };
    for (const spid of batch) {
      await pace();
      processed += 1;
      const result = await fetchCard(spid, `${processed}`);
      counts[result] += 1;
      if (result === "failed") failed.add(spid);
    }
    saved += counts.saved;
    const secondsPerCard = (Date.now() - startedAt) / 1000 / batch.length;
    const hoursLeft = ((left - batch.length) * secondsPerCard) / 3600;
    console.log(
      `[${new Date().toLocaleString("ko-KR")}] ${processed}장 처리: 이번 ${batch.length}장 중 저장 ${counts.saved}, 인벤에 없음 ${counts.missing}, 실패 ${counts.failed}` +
        ` | 장당 ${secondsPerCard.toFixed(1)}초, 남은 ${(left - batch.length).toLocaleString()}장 약 ${hoursLeft.toFixed(0)}시간`,
    );
  }
  console.log(`완료: ${saved}명 저장`);
}

function allCardsWhere(refreshDays: number): string {
  return `LEFT JOIN (SELECT spid, COUNT(*) AS apps FROM Match_Squad WHERE position <> 28 GROUP BY spid) u ON u.spid = p.spid
     WHERE (p.info_updated_at IS NULL AND (p.info_checked_at IS NULL OR p.info_checked_at < UTC_TIMESTAMP() - INTERVAL 30 DAY))
        ${refreshDays > 0 ? `OR (u.apps IS NOT NULL AND p.info_updated_at < UTC_TIMESTAMP() - INTERVAL ${refreshDays} DAY)` : ""}`;
}

async function collectTeamColors(pool: Pool) {
  await ensureAllowed("/dataninfo/teamcolor2/");
  const html = await fetchPage("/dataninfo/teamcolor2/");
  if (html === null) throw new Error("팀컬러 목록을 받지 못했습니다.");
  const rows = parseTeamColorList(html);
  if (rows.length === 0) throw new Error("팀컬러 목록을 읽지 못했습니다. 페이지 구조를 확인하세요.");

  for (const row of rows) {
    await pool.execute(
      `INSERT INTO Team_Colors (team_color_id, name, color_type) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), color_type = VALUES(color_type)`,
      [row.id, row.name, row.type],
    );
    await pool.execute(
      `INSERT INTO Team_Color_Levels (team_color_id, level, effects) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE effects = VALUES(effects)`,
      [row.id, row.level, JSON.stringify(row.effects)],
    );
  }

  // 이미 받은 팀컬러는 건너뛰어 중단 후 이어서 실행할 수 있게 한다.
  const [pending] = await pool.query<RowDataPacket[]>(
    `SELECT team_color_id, MAX(level) AS level FROM Team_Color_Levels GROUP BY team_color_id HAVING SUM(required_count IS NULL) > 0`,
  );
  console.log(`팀컬러 ${new Set(rows.map((row) => row.id)).size}종, 필요 인원 수집 대상 ${pending.length}종, 예상 ${Math.ceil((pending.length * DELAY_MS) / 60000)}분`);

  for (const [index, row] of pending.entries()) {
    await pace();
    const code = Number(row.team_color_id) * 100 + Number(row.level);
    const page = await fetchPage(`/dataninfo/teamcolor2/?code=${code}`);
    const counts = page === null ? {} : parseTeamColorCounts(page);
    if (Object.keys(counts).length === 0) {
      console.warn(`${code}: 필요 인원을 찾지 못함`);
      continue;
    }
    for (const [level, count] of Object.entries(counts)) {
      await pool.execute("UPDATE Team_Color_Levels SET required_count = ? WHERE team_color_id = ? AND level = ?", [count, row.team_color_id, level]);
    }
    if ((index + 1) % 25 === 0) console.log(`[${index + 1}/${pending.length}]`);
  }
  console.log("완료");
}

async function main() {
  const pool = getPool();
  try {
    if (positionals[0] === "teamcolors") await collectTeamColors(pool);
    else await collectPlayers(pool);
  } catch (error) {
    if (error instanceof Blocked) {
      console.error(`${error.message}: 재시도 없이 중단합니다. 저장된 값은 유지되며 다시 실행하면 이어서 받습니다.`);
      process.exitCode = 1;
    } else throw error;
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
