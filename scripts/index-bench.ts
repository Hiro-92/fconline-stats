// 인덱스 전후 성능 비교. 본 DB(fconline)는 읽기만 하고, 복사본(fconline_bench)에서 측정한 뒤 지운다. API를 호출하지 않는다.
// 사용법: npm run bench:index -- [--nickname 닉네임] [--scales 1,10] [--runs 7] [--mode manager] [--keep]
// --nickname을 주지 않으면 .env.local의 MY_NICKNAME을 대상 유저로 쓴다.
// 10배 규모는 실제 경기를 다른 유저·경기 ID로 복제한 합성 데이터다. 대상 유저의 경기 수는 그대로다.
import "./load-env";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import mysql, { type Connection, type RowDataPacket } from "mysql2/promise";
import { connectionOptions } from "../src/lib/db";
import { nextUserSql } from "../src/lib/ingest";
import { parseMode } from "../src/lib/modes";
import { splitSql } from "../src/lib/sql-split";

const SOURCE = process.env.DB_NAME ?? "fconline";
const BENCH = "fconline_bench";
// Players·Player_Position_Ovr는 복제하지 않고 한 번만 복사한다(패인 기준값의 추정 전력 계산에 쓴다).
// User_Mode_Sync는 수집 순서 쿼리(nextUserSql)가 검색된 구단주를 찾을 때 읽는다. 검색 기록이라 규모를 키울 때 복제하지 않는다.
const TABLES = ["Users", "User_Mode_Sync", "Seasons", "Players", "Player_Position_Ovr", "Matches", "Match_Details", "Match_Squad"];

const { values: args } = parseArgs({
  options: {
    nickname: { type: "string" },
    scales: { type: "string", default: "1,4" },
    runs: { type: "string", default: "7" },
    mode: { type: "string" },
    keep: { type: "boolean", default: false },
  },
});
const nickname = args.nickname?.trim() || process.env.MY_NICKNAME?.trim();
if (!nickname) throw new Error("측정할 유저가 없습니다. --nickname을 주거나 .env.local에 MY_NICKNAME을 적으세요.");
const scales = args.scales.split(",").map(Number);
const runs = Number(args.runs);
const matchType = parseMode(args.mode).matchType;

interface IndexDef {
  table: string;
  name: string;
  columns: string;
}

/** schema.sql의 보조 인덱스. PK는 어느 시나리오에서나 유지한다. */
const CURRENT: IndexDef[] = [
  { table: "Users", name: "idx_users_nickname", columns: "nickname" },
  { table: "Users", name: "idx_users_synced", columns: "last_synced_at" },
  { table: "Matches", name: "idx_matches_date", columns: "match_date" },
  { table: "Match_Details", name: "idx_details_user", columns: "user_id" },
  { table: "Match_Details", name: "idx_details_formation", columns: "formation" },
  { table: "Match_Details", name: "idx_details_division", columns: "division" },
  { table: "Match_Squad", name: "idx_squad_spid", columns: "spid" },
  { table: "Players", name: "idx_players_position", columns: "main_position" },
];

/** 쿼리 조건을 보고 세운 가설. 측정으로 효과를 확인한다. */
const CANDIDATES: IndexDef[] = [
  { table: "Matches", name: "idx_matches_type_date", columns: "match_type, match_date" },
  { table: "Match_Squad", name: "idx_squad_user", columns: "user_id" },
];

/** 실행 계획에 나오지 않은 인덱스를 뺀 안. 빼도 느려지는 쿼리가 없는지 확인한다. */
const UNUSED = ["idx_users_synced", "idx_matches_date"];
/** division은 계획에 나오지 않아도 옵티마이저의 선택도 추정에 쓰이는지 따로 본다. */
const UNUSED_WITH_DIVISION = [...UNUSED, "idx_details_division"];

const SCENARIOS = ["없음", "현재", "후보 추가", "2개 제거", "3개 제거"] as const;
type Scenario = (typeof SCENARIOS)[number];

function indexesOf(scenario: Scenario): IndexDef[] {
  if (scenario === "없음") return [];
  if (scenario === "현재") return CURRENT;
  if (scenario === "후보 추가") return [...CURRENT, ...CANDIDATES];
  const removed = scenario === "2개 제거" ? UNUSED : UNUSED_WITH_DIVISION;
  return CURRENT.filter((index) => !removed.includes(index.name));
}

function analytics(name: string): string {
  return readFileSync(join("sql", "analytics", `${name}.sql`), "utf8");
}

interface BenchQuery {
  label: string;
  /** 화면 하나를 열 때 실행되는 유저 조회인가, 전체 집계인가 */
  kind: "유저 조회" | "전체 집계" | "수집";
  sql: string;
}

function buildQueries(userId: string, positions: number[]): BenchQuery[] {
  const t = matchType;
  const from = 2000;
  const to = 2400;
  const f = (sql: string, params: unknown[]) => mysql.format(sql, params as never[]);
  return [
    {
      label: "닉네임 검색",
      kind: "유저 조회",
      sql: f("SELECT user_id FROM Users WHERE nickname = ? AND last_synced_at >= UTC_TIMESTAMP() - INTERVAL 5 MINUTE ORDER BY last_synced_at DESC LIMIT 1", [nickname]),
    },
    // 수집 스크립트의 nextUserToSync와 같은 SQL이다(11/24부터 모드 필터, 검색 유저 우선, 최근 등장 순).
    {
      label: "다음 수집 유저",
      kind: "수집",
      sql: f(nextUserSql(false), [t, t]),
    },
    {
      label: "다음 수집 유저(구간)",
      kind: "수집",
      sql: f(nextUserSql(true), [t, from, 2300, t]),
    },
    {
      label: "최근 경기 목록",
      kind: "유저 조회",
      sql: f(
        `SELECT m.match_id, m.match_date, me.result, me.formation, me.goals + opp.own_goals AS goals, u.nickname
         FROM Match_Details me
         JOIN Matches m ON m.match_id = me.match_id
         JOIN Match_Details opp ON opp.match_id = me.match_id AND opp.user_id <> me.user_id
         JOIN Users u ON u.user_id = opp.user_id
         WHERE me.user_id = ? AND m.match_type = ?
         ORDER BY m.match_date DESC
         LIMIT 20`,
        [userId, t],
      ),
    },
    { label: "내 포메이션 상성", kind: "유저 조회", sql: f(analytics("formation_matchup_user"), [userId, t]) },
    { label: "시간대별 승률", kind: "유저 조회", sql: f(analytics("time_of_day"), [userId, t]) },
    { label: "내 선제골", kind: "유저 조회", sql: f(analytics("first_goal_user"), [userId, t]) },
    { label: "승패 비교", kind: "유저 조회", sql: f(analytics("user_win_loss"), [userId, t]) },
    { label: "실점 시간대", kind: "유저 조회", sql: f(analytics("goal_periods"), [userId, t, userId, t]) },
    { label: "등급별 전적", kind: "유저 조회", sql: f(analytics("user_by_division"), [userId, t]) },
    { label: "선수 영향", kind: "유저 조회", sql: f(analytics("player_impact"), [userId, t, 5]) },
    { label: "최근 라인업", kind: "유저 조회", sql: f(analytics("squad_latest"), [userId, t, userId, t, userId]) },
    { label: "자리별 평균(구간)", kind: "유저 조회", sql: f(analytics("slot_stats"), [t, from, from, to, positions, userId]) },
    { label: "같은 구간 비교", kind: "유저 조회", sql: f(analytics("peer_compare"), [userId, t, userId, from, to]) },
    { label: "플레이 스타일", kind: "유저 조회", sql: f(analytics("play_style"), [t, userId]) },
    // 11/23 추가: 진단 탭의 무거운 쿼리. 내 경기와 같은 모드 전체 경기를 함께 읽는다.
    { label: "실점 진단(구간)", kind: "유저 조회", sql: f(analytics("conceded_profile"), [userId, t, userId, from, from, to]) },
    { label: "미스 많은 자리(구간)", kind: "유저 조회", sql: f(analytics("position_mistakes"), [t, userId, userId, from, from, to, userId]) },
    // 11/23 분리: 실점 진단·같은 구간 비교의 기준값 원재료. 유저와 상관없어 캐시한다.
    { label: "실점 기준 합계(구간)", kind: "전체 집계", sql: f(analytics("conceded_totals"), [t, t, from, from, to]) },
    { label: "구간 비교 합계", kind: "전체 집계", sql: f(analytics("peer_totals"), [t, from, to]) },
    { label: "전체 상성", kind: "전체 집계", sql: f(analytics("formation_matchup_global"), [t, null, null, null, null, null]) },
    { label: "전체 상성(구간)", kind: "전체 집계", sql: f(analytics("formation_matchup_global"), [t, from, from, to, from, to]) },
    { label: "승리 조건", kind: "전체 집계", sql: f(analytics("win_conditions"), [t, null, null, null, null, null]) },
    { label: "승리 조건(구간)", kind: "전체 집계", sql: f(analytics("win_conditions"), [t, from, from, to, from, to]) },
    { label: "전체 선제골", kind: "전체 집계", sql: f(analytics("first_goal_global"), [t, null, null, null]) },
    { label: "포메이션 사용", kind: "전체 집계", sql: f(analytics("formation_usage"), [t, null, null, null]) },
    { label: "포메이션 사용(구간)", kind: "전체 집계", sql: f(analytics("formation_usage"), [t, from, from, to]) },
    { label: "베스트 11 후보", kind: "전체 집계", sql: f(analytics("best_eleven_candidates"), [t, "4-1-4-1", null, null, null, positions, 5]) },
    { label: "많이 출전한 선수", kind: "전체 집계", sql: f(analytics("player_usage"), [t, null, null, null, 20]) },
    { label: "가성비 랭킹", kind: "전체 집계", sql: f(analytics("player_value"), [t, null, null, null, 10, 10]) },
    { label: "패인 기준값", kind: "전체 집계", sql: f(analytics("loss_baselines"), [t]) },
    { label: "감독모드 플레이 스타일", kind: "전체 집계", sql: f(analytics("manager_style"), [t, 10]) },
  ];
}

async function handlerReads(connection: Connection): Promise<number> {
  const [rows] = await connection.query<RowDataPacket[]>("SHOW SESSION STATUS LIKE 'Handler_read%'");
  return rows.reduce((sum, row) => sum + Number(row.Value), 0);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** 복사본을 만들고 scale배로 늘린다. 복제분은 유저와 경기 ID에 접미사를 붙여 대상 유저의 경기 수를 그대로 둔다. */
async function buildBench(connection: Connection, scale: number) {
  await connection.query(`DROP DATABASE IF EXISTS ${BENCH}`);
  await connection.query(`CREATE DATABASE ${BENCH} DEFAULT CHARACTER SET utf8mb4`);
  await connection.query(`USE ${BENCH}`);
  // LIKE는 인덱스만 복사하고 외래 키와 트리거는 복사하지 않으므로 인덱스를 자유롭게 바꿔 측정할 수 있다.
  for (const table of TABLES) await connection.query(`CREATE TABLE ${table} LIKE ${SOURCE}.${table}`);
  for (const statement of splitSql(readFileSync("sql/views.sql", "utf8"))) await connection.query(statement);
  await connection.query(`INSERT INTO Seasons SELECT * FROM ${SOURCE}.Seasons`);
  await connection.query(`INSERT INTO Players SELECT * FROM ${SOURCE}.Players`);
  await connection.query(`INSERT INTO Player_Position_Ovr SELECT * FROM ${SOURCE}.Player_Position_Ovr`);

  await connection.query(`INSERT INTO Users SELECT * FROM ${SOURCE}.Users`);
  await connection.query(`INSERT INTO User_Mode_Sync SELECT * FROM ${SOURCE}.User_Mode_Sync`);
  await connection.query(`INSERT INTO Matches SELECT * FROM ${SOURCE}.Matches`);
  await connection.query(`INSERT INTO Match_Details SELECT * FROM ${SOURCE}.Match_Details`);
  await connection.query(`INSERT INTO Match_Squad SELECT * FROM ${SOURCE}.Match_Squad`);

  for (let k = 1; k < scale; k++) await cloneOnce(connection, k);
}

async function cloneOnce(connection: Connection, k: number, limitMatches?: number) {
  const suffix = `#${k}`;
  const sample = limitMatches === undefined ? "" : ` WHERE match_id IN (SELECT match_id FROM (SELECT match_id FROM ${SOURCE}.Matches ORDER BY match_id LIMIT ${limitMatches}) s)`;
  const sampledUsers = limitMatches === undefined ? "" : ` WHERE user_id IN (SELECT user_id FROM ${SOURCE}.Match_Details${sample})`;
  await connection.query(
    `INSERT INTO Users (user_id, nickname, wins, draws, losses, last_synced_at)
     SELECT CONCAT(LEFT(user_id, 50), '${suffix}'), CONCAT(LEFT(nickname, 24), '${suffix}'), wins, draws, losses, last_synced_at
     FROM ${SOURCE}.Users${sampledUsers}`,
  );
  // 상세 수집 여부(detail_level)·세부 스탯까지 모든 컬럼을 복제해, 진단 쿼리가 복제 경기도 실제 경기처럼 읽게 한다.
  for (const table of ["Matches", "Match_Details", "Match_Squad"]) {
    const columns = await columnsOf(connection, table);
    const select = columns.map((column) =>
      column === "match_id" ? `CONCAT(match_id, '${suffix}')` : column === "user_id" ? `CONCAT(LEFT(user_id, 50), '${suffix}')` : `\`${column}\``,
    );
    await connection.query(`INSERT INTO ${table} (${columns.map((column) => `\`${column}\``).join(", ")}) SELECT ${select.join(", ")} FROM ${SOURCE}.${table}${sample}`);
  }
}

const columnCache = new Map<string, string[]>();
async function columnsOf(connection: Connection, table: string): Promise<string[]> {
  if (!columnCache.has(table)) {
    const [rows] = await connection.query<RowDataPacket[]>(
      "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND EXTRA NOT LIKE '%GENERATED%' ORDER BY ORDINAL_POSITION",
      [SOURCE, table],
    );
    columnCache.set(table, rows.map((row) => row.name as string));
  }
  return columnCache.get(table)!;
}

async function applyIndexes(connection: Connection, wanted: IndexDef[]) {
  const [rows] = await connection.query<RowDataPacket[]>(
    `SELECT DISTINCT TABLE_NAME AS table_name, INDEX_NAME AS index_name FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = ? AND INDEX_NAME <> 'PRIMARY'`,
    [BENCH],
  );
  for (const row of rows) {
    if (!wanted.some((index) => index.name === row.index_name)) await connection.query(`ALTER TABLE ${row.table_name} DROP INDEX ${row.index_name}`);
  }
  for (const index of wanted) {
    if (!rows.some((row) => row.index_name === index.name)) await connection.query(`ALTER TABLE ${index.table} ADD INDEX ${index.name} (${index.columns})`);
  }
  for (const table of TABLES) await connection.query(`ANALYZE TABLE ${table}`);
}

interface Measure {
  ms: number;
  reads: number;
  indexes: string[];
  plan: string;
}

async function measure(connection: Connection, query: BenchQuery, userId: string): Promise<Measure> {
  await connection.query(query.sql); // 버퍼 풀을 채운다.
  const times: number[] = [];
  let reads = 0;
  for (let i = 0; i < runs; i++) {
    const before = await handlerReads(connection);
    const start = performance.now();
    await connection.query(query.sql);
    times.push(performance.now() - start);
    reads = (await handlerReads(connection)) - before;
  }
  const [explain] = await connection.query<RowDataPacket[]>(`EXPLAIN ANALYZE ${query.sql}`);
  const plan = String(explain[0].EXPLAIN).replaceAll(userId, "<user>");
  const indexes = [...new Set([...plan.matchAll(/\bidx_\w+/g)].map((match) => match[0]))];
  return { ms: median(times), reads, indexes, plan };
}

const WRITE_RUNS = 15;

/** 쓰기 비용: 200경기를 넣고 되돌리는 데 걸리는 시간 */
async function measureWrite(connection: Connection): Promise<number> {
  const times: number[] = [];
  for (let i = 0; i < WRITE_RUNS; i++) {
    await connection.beginTransaction();
    const start = performance.now();
    await cloneOnce(connection, 9000 + i, 200);
    times.push(performance.now() - start);
    await connection.rollback();
  }
  return median(times);
}

async function indexSizes(connection: Connection): Promise<Map<string, number>> {
  const [rows] = await connection.query<RowDataPacket[]>(
    `SELECT index_name, SUM(stat_value) * @@innodb_page_size / 1024 AS kb
     FROM mysql.innodb_index_stats
     WHERE database_name = ? AND stat_name = 'size' AND index_name <> 'PRIMARY'
     GROUP BY index_name`,
    [BENCH],
  );
  return new Map(rows.map((row) => [row.index_name as string, Number(row.kb)]));
}

async function counts(connection: Connection) {
  const [rows] = await connection.query<RowDataPacket[]>(
    "SELECT (SELECT COUNT(*) FROM Matches) AS matches, (SELECT COUNT(*) FROM Match_Details) AS details, (SELECT COUNT(*) FROM Match_Squad) AS squad, (SELECT COUNT(*) FROM Users) AS users",
  );
  const row = rows[0];
  return { matches: Number(row.matches), details: Number(row.details), squad: Number(row.squad), users: Number(row.users) };
}

async function main() {
  const connection = await mysql.createConnection({ ...connectionOptions(), multipleStatements: false });
  const [users] = await connection.query<RowDataPacket[]>(`SELECT user_id FROM ${SOURCE}.Users WHERE nickname = ? LIMIT 1`, [nickname]);
  const user = users[0];
  if (!user) throw new Error(`${nickname} 유저가 없습니다.`);
  const userId: string = user.user_id;
  const [positionRows] = await connection.query<RowDataPacket[]>(
    `SELECT DISTINCT ms.position FROM ${SOURCE}.Match_Squad ms
     WHERE ms.user_id = ? AND ms.position <> 28
       AND ms.match_id = (SELECT d.match_id FROM ${SOURCE}.Match_Details d JOIN ${SOURCE}.Matches m USING (match_id)
                          WHERE d.user_id = ? AND m.match_type = ? AND d.formation IS NOT NULL ORDER BY m.match_date DESC LIMIT 1)`,
    [userId, userId, matchType],
  );
  const positions = positionRows.map((row) => Number(row.position));
  if (positions.length === 0) throw new Error("대상 유저의 라인업이 없습니다.");
  const queries = buildQueries(userId, positions);

  const [versions] = await connection.query<RowDataPacket[]>("SELECT VERSION() AS v, @@innodb_buffer_pool_size AS pool");
  const version = versions[0];
  const lines: string[] = [
    "# 인덱스 전후 성능 비교",
    "",
    "`npm run bench:index`가 생성한 결과다. 직접 고치지 않는다.",
    "",
    "## 측정 방법",
    "",
    `- 환경: MySQL ${version.v}, 버퍼 풀 ${Math.round(Number(version.pool) / 1024 / 1024)}MB, 로컬 PC 1대. 시간은 다른 환경과 직접 비교하지 않는다.`,
    "- 대상: 본 DB를 복사한 `fconline_bench`. 외래 키와 트리거는 복사하지 않아 인덱스만 바꿔 비교한다. PK는 모든 시나리오에 있다.",
    `- 시간: 버퍼 풀을 채우려고 한 번 실행한 뒤 ${runs}회 실행한 중앙값(ms). 결과를 받는 시간까지 포함한다.`,
    "- 읽은 행: 세션 `Handler_read*` 증가량의 합. PC 성능과 무관해 시간보다 안정적이다. 내부 임시 테이블을 읽은 양도 포함된다.",
    `- 쓰기 비용: 200경기(양 팀 기록과 선수 기록 포함)를 한 트랜잭션에 넣는 시간의 ${WRITE_RUNS}회 중앙값. 측정 후 되돌린다.`,
    `- 대상 유저는 어느 규모에서나 같고, 모드는 ${parseMode(args.mode).label}이다. 2배 이상 규모는 실제 경기를 복제한 합성 데이터로, 값의 분포는 실제와 같지만 경기 내용이 늘어난 것은 아니다.`,
    "",
  ];
  const planLines: string[] = ["EXPLAIN ANALYZE 원본. 유저 ID는 <user>로 바꿨다.", ""];

  for (const scale of scales) {
    console.log(`\n== ${scale}배 규모: 복사본 생성 ==`);
    await buildBench(connection, scale);
    const size = await counts(connection);
    console.log(JSON.stringify(size));

    const results = new Map<Scenario, Map<string, Measure>>();
    const writes = new Map<Scenario, number>();
    let sizes = new Map<string, number>();
    for (const scenario of SCENARIOS) {
      console.log(`-- 시나리오: ${scenario}`);
      await applyIndexes(connection, indexesOf(scenario));
      const row = new Map<string, Measure>();
      for (const query of queries) {
        const result = await measure(connection, query, userId);
        row.set(query.label, result);
        console.log(`  ${query.label}: ${result.ms.toFixed(1)}ms, ${result.reads.toLocaleString()}행`);
      }
      results.set(scenario, row);
      writes.set(scenario, await measureWrite(connection));
      if (scenario === "후보 추가") sizes = await indexSizes(connection);
    }

    lines.push(`## ${scale}배 규모`, "");
    lines.push(`경기 ${size.matches.toLocaleString()}, 경기 상세 ${size.details.toLocaleString()}, 선수 기록 ${size.squad.toLocaleString()}, 유저 ${size.users.toLocaleString()}행.`, "");
    lines.push(
      `| 쿼리 | 종류 | ${SCENARIOS.map((scenario) => `${scenario} ms`).join(" | ")} | ${SCENARIOS.map((scenario) => `${scenario} 행`).join(" | ")} |`,
      `|---|---|${SCENARIOS.map(() => "--:|--:").join("|")}|`,
    );
    for (const query of queries) {
      const get = (scenario: Scenario) => results.get(scenario)!.get(query.label)!;
      lines.push(
        `| ${query.label} | ${query.kind} | ${SCENARIOS.map((scenario) => get(scenario).ms.toFixed(1)).join(" | ")} | ${SCENARIOS.map((scenario) => get(scenario).reads.toLocaleString()).join(" | ")} |`,
      );
    }
    lines.push("");

    lines.push("### 쿼리별 사용 인덱스 (후보 추가 시나리오)", "", "| 인덱스 | 크기 KB | 계획에 나온 쿼리 |", "|---|--:|---|");
    for (const index of [...CURRENT, ...CANDIDATES]) {
      const used = queries.filter((query) => results.get("후보 추가")!.get(query.label)!.indexes.includes(index.name)).map((query) => query.label);
      lines.push(`| ${index.name} (${index.columns}) | ${Math.round(sizes.get(index.name) ?? 0).toLocaleString()} | ${used.length ? used.join(", ") : "없음"} |`);
    }
    lines.push("");

    lines.push("### 쓰기 비용", "", "| 시나리오 | 200경기 삽입 ms |", "|---|--:|");
    for (const scenario of SCENARIOS) lines.push(`| ${scenario} | ${writes.get(scenario)!.toFixed(1)} |`);
    lines.push("");

    for (const scenario of SCENARIOS) {
      for (const query of queries) {
        planLines.push(`===== ${scale}배 / ${scenario} / ${query.label} =====`, results.get(scenario)!.get(query.label)!.plan, "");
      }
    }
  }

  mkdirSync("docs", { recursive: true });
  writeFileSync("docs/index-benchmark.md", `${lines.join("\n")}`);
  writeFileSync("docs/index-benchmark-plans.txt", planLines.join("\n"));
  console.log("\n결과: docs/index-benchmark.md, docs/index-benchmark-plans.txt");

  if (!args.keep) await connection.query(`DROP DATABASE IF EXISTS ${BENCH}`);
  await connection.end();
}

main().catch(async (error) => {
  console.error(error);
  process.exit(1);
});
