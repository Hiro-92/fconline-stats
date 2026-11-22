// 통합 테스트 전용 DB 준비. 본 DB(fconline)는 건드리지 않는다.
import { readFileSync } from "node:fs";
import { config } from "dotenv";
import mysql, { type Pool } from "mysql2/promise";
import { connectionOptions } from "./db";
import { splitSql } from "./sql-split";

config({ path: ".env.local", quiet: true });

const TEST_DB = "fconline_test";

/**
 * 리더보드 이벤트는 만들자마자 한 번 실행되어 테스트의 적재와 잠금이 엇갈릴 수 있다(간헐적 교착 상태).
 * 만든 뒤에 ALTER로 미루면 그 사이에 첫 실행이 시작될 수 있으므로, 테스트 DB에서는 처음부터 1시간 뒤에 시작하도록 만든다.
 * 본 DB의 일정(sql/procedures.sql)은 바꾸지 않는다.
 */
function delayEvent(statement: string): string {
  if (!/^\s*CREATE EVENT/i.test(statement)) return statement;
  return statement.replace(/ON SCHEDULE EVERY 1 HOUR/i, "ON SCHEDULE EVERY 1 HOUR STARTS CURRENT_TIMESTAMP + INTERVAL 1 HOUR");
}

export async function createTestDb(): Promise<Pool> {
  const admin = await mysql.createConnection(connectionOptions());
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB}`);
  await admin.query(`CREATE DATABASE ${TEST_DB} DEFAULT CHARACTER SET utf8mb4`);
  await admin.query(`USE ${TEST_DB}`);
  for (const file of ["schema", "views", "triggers", "procedures"]) {
    for (const statement of splitSql(readFileSync(`sql/${file}.sql`, "utf8"))) await admin.query(delayEvent(statement));
  }
  await admin.end();
  return mysql.createPool({ ...connectionOptions(), database: TEST_DB, connectionLimit: 5 });
}

export async function dropTestDb(pool?: Pool): Promise<void> {
  await pool?.end();
  const admin = await mysql.createConnection(connectionOptions());
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB}`);
  await admin.end();
}

export async function clearTables(pool: Pool): Promise<void> {
  const connection = await pool.getConnection();
  await connection.query("SET FOREIGN_KEY_CHECKS = 0");
  for (const table of ["Squad_Plan_Positions", "Squad_Plan_Changes", "Squad_Plans", "Match_Shots", "Match_Squad", "Match_Details", "Matches", "Player_Position_Ovr", "Player_Abilities", "Player_Clubs", "Player_Prices", "Trades", "Players", "Seasons", "Traits", "Team_Color_Levels", "Team_Colors", "Leaderboard_Users", "Leaderboard_Formations", "User_Tiers", "User_Mode_Sync", "Users", "Api_Usage", "Query_Cache"]) {
    await connection.query(`DELETE FROM ${table}`);
  }
  await connection.query("SET FOREIGN_KEY_CHECKS = 1");
  connection.release();
}

export { TEST_DB };
