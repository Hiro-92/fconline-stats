// 이미 만들어진 DB에 새 컬럼과 테이블을 더한다. 기존 데이터는 지우지 않고, 여러 번 실행해도 안전하다.
// 새 DB는 npm run db:init 만으로 충분하다.
import "./load-env";
import { readFileSync } from "node:fs";
import mysql, { type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { connectionOptions } from "../src/lib/db";
import { splitSql } from "../src/lib/sql-split";
import { cleanTraitName, normalizeTraits } from "../src/lib/inven-player";

function parseTraitList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const COLUMNS: Record<string, string[]> = {
  Match_Details: [
    "detail_level TINYINT NOT NULL DEFAULT 0",
    "short_pass_try INT NULL", "short_pass_success INT NULL",
    "long_pass_try INT NULL", "long_pass_success INT NULL",
    "through_pass_try INT NULL", "through_pass_success INT NULL",
    "lobbed_through_pass_try INT NULL", "lobbed_through_pass_success INT NULL",
    "driven_pass_try INT NULL", "driven_pass_success INT NULL",
    "bouncing_pass_try INT NULL", "bouncing_pass_success INT NULL",
    "shots_in_box INT NULL", "goals_in_box INT NULL",
    "shots_out_box INT NULL", "goals_out_box INT NULL",
    "shots_heading INT NULL", "goals_heading INT NULL",
    "block_try INT NULL", "block_success INT NULL",
    "yellow_cards INT NULL", "red_cards INT NULL",
    "corner_kicks INT NULL", "offsides INT NULL", "dribble_distance INT NULL",
    "average_rating DECIMAL(5,3) NULL", "controller VARCHAR(16) NULL",
    "squad_rating_sum DECIMAL(6,2) NULL", "squad_rated TINYINT NULL",
  ],
  Match_Squad: [
    "grade TINYINT NULL",
    "goals INT NULL", "assists INT NULL", "shots INT NULL", "effective_shots INT NULL",
    "pass_try INT NULL", "pass_success INT NULL",
    "dribble_try INT NULL", "dribble_success INT NULL",
    "possession_try INT NULL", "possession_success INT NULL",
    "aerial_try INT NULL", "aerial_success INT NULL",
    "block_try INT NULL", "blocks INT NULL",
    "tackle_try INT NULL", "tackles INT NULL",
    "intercepts INT NULL", "yellow_cards INT NULL", "red_cards INT NULL",
  ],
  Matches: ["unavailable_at DATETIME NULL"],
  Squad_Plans: ["formation VARCHAR(16) NULL"],
  Users: ["ouid_checked_at DATETIME NULL", "division_checked_at DATETIME NULL", "trades_checked_at DATETIME NULL"],
  Players: [
    "nation VARCHAR(40) NULL", "main_position INT NULL", "main_ovr INT NULL",
    "skill_moves TINYINT NULL", "left_foot TINYINT NULL", "right_foot TINYINT NULL",
    "height_cm SMALLINT NULL", "weight_kg SMALLINT NULL", "traits JSON NULL", "info_updated_at DATETIME NULL", "info_checked_at DATETIME NULL",
  ],
};

async function main() {
  const database = process.env.DB_NAME ?? "fconline";
  const connection = await mysql.createConnection({ ...connectionOptions(), database });
  try {
    for (const [table, columns] of Object.entries(COLUMNS)) {
      const [rows] = await connection.query<RowDataPacket[]>(
        "SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?",
        [database, table],
      );
      const existing = new Set(rows.map((row) => String(row.name).toLowerCase()));
      const missing = columns.filter((column) => !existing.has(column.split(" ")[0].toLowerCase()));
      if (missing.length > 0) {
        await connection.query(`ALTER TABLE ${table} ${missing.map((column) => `ADD COLUMN ${column}`).join(", ")}`);
      }
      console.log(`${table}: 컬럼 ${missing.length}개 추가`);
    }
    // 새 테이블은 schema.sql의 CREATE TABLE IF NOT EXISTS가 만든다. 기존 테이블에는 영향이 없다.
    for (const statement of splitSql(readFileSync("sql/schema.sql", "utf8"))) await connection.query(statement);

    const [indexes] = await connection.query<RowDataPacket[]>(
      "SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'Players' AND INDEX_NAME = 'idx_players_position' LIMIT 1",
      [database],
    );
    if (indexes.length === 0) await connection.query("ALTER TABLE Players ADD INDEX idx_players_position (main_position)");

    // 팀 평점 합·인원(2026-11-22): 새 경기는 적재 때 저장하고, 이미 있는 경기는 여기서 한 번 채운다.
    const [filled] = await connection.query<ResultSetHeader>(
      `UPDATE Match_Details d
       JOIN (SELECT match_id, user_id, SUM(rating) AS total, COUNT(*) AS players
             FROM Match_Squad WHERE position <> 28 AND rating IS NOT NULL GROUP BY match_id, user_id) t
         ON t.match_id = d.match_id AND t.user_id = d.user_id
       SET d.squad_rating_sum = t.total, d.squad_rated = t.players
       WHERE d.squad_rated IS NULL`,
    );
    console.log(`팀 평점 합: ${filled.affectedRows}행 채움`);

    // 특성 이름 정리(2026-11-12): 예전 수집은 ", 패스 마스터"처럼 쉼표를 붙여 저장했고 일부는 잘렸다.
    // 10장 이상에 나온 이름과 특성 사전(Traits)의 이름을 아는 이름으로 보고 고친다. 이미 깨끗하면 바꾸지 않는다.
    const [traitRows] = await connection.query<RowDataPacket[]>("SELECT spid, traits FROM Players WHERE traits IS NOT NULL");
    const counts = new Map<string, number>();
    for (const row of traitRows) {
      for (const item of parseTraitList(row.traits)) {
        const name = cleanTraitName(String(item));
        if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    }
    const [dictionary] = await connection.query<RowDataPacket[]>("SELECT name FROM Traits");
    const known = new Set([...[...counts].filter(([, n]) => n >= 10).map(([name]) => name), ...dictionary.map((row) => String(row.name))]);
    let fixed = 0;
    for (const row of traitRows) {
      const before = parseTraitList(row.traits);
      const after = normalizeTraits(before, known);
      if (JSON.stringify(before) === JSON.stringify(after)) continue;
      await connection.query("UPDATE Players SET traits = ? WHERE spid = ?", [JSON.stringify(after), row.spid]);
      fixed += 1;
    }
    console.log(`특성 정리: ${fixed}장 수정`);
    console.log("완료");
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
