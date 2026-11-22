// 역할과 계정을 만든다(root로 실행). 여러 번 실행해도 안전하고, 비밀번호를 바꾸면 그 값으로 갱신한다.
// 사용법: .env.local에 DB_READER_PASSWORD, DB_APP_PASSWORD를 적은 뒤 npm run db:users
//   fc_reader@localhost → 역할 fc_read (조회 전용: DB 탐색기, Workbench)
//   fc_app@localhost    → 역할 fc_write (웹 앱·스크립트: 읽기·쓰기·프로시저 실행, 구조 변경 불가)
import "./load-env";
import { readFileSync } from "node:fs";
import mysql from "mysql2/promise";
import { connectionOptions } from "../src/lib/db";
import { splitSql } from "../src/lib/sql-split";

const ACCOUNTS = [
  { user: "fc_reader", role: "fc_read", env: "DB_READER_PASSWORD" },
  { user: "fc_app", role: "fc_write", env: "DB_APP_PASSWORD" },
] as const;

async function main() {
  const missing = ACCOUNTS.filter((account) => !process.env[account.env]);
  if (missing.length > 0) {
    throw new Error(`.env.local에 ${missing.map((account) => account.env).join(", ")}를 적은 뒤 다시 실행하세요.`);
  }
  const connection = await mysql.createConnection(connectionOptions());
  try {
    for (const statement of splitSql(readFileSync("sql/privileges.sql", "utf8"))) await connection.query(statement);
    for (const account of ACCOUNTS) {
      const password = process.env[account.env]!;
      await connection.query("CREATE USER IF NOT EXISTS ?@'localhost' IDENTIFIED BY ?", [account.user, password]);
      await connection.query("ALTER USER ?@'localhost' IDENTIFIED BY ?", [account.user, password]);
      await connection.query(`GRANT ${account.role} TO ?@'localhost'`, [account.user]);
      await connection.query(`SET DEFAULT ROLE ${account.role} TO ?@'localhost'`, [account.user]);
      const [grants] = await connection.query<mysql.RowDataPacket[]>("SHOW GRANTS FOR ?@'localhost' USING " + account.role, [account.user]);
      console.log(`${account.user}:`);
      for (const row of grants) console.log(`  ${Object.values(row)[0]}`);
    }
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
