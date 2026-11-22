import "./load-env";
import { readFileSync } from "node:fs";
import mysql from "mysql2/promise";
import { connectionOptions } from "../src/lib/db";
import { splitSql } from "../src/lib/sql-split";

// 기존 데이터를 지우지 않는다. 여러 번 실행해도 안전하다.
// privileges.sql은 마지막에 둔다. 프로시저 파일이 함수를 지웠다 다시 만들면 함수별 실행 권한이 사라지기 때문이다.
const FILES = ["sql/schema.sql", "sql/views.sql", "sql/triggers.sql", "sql/procedures.sql", "sql/privileges.sql"];

async function main() {
  const database = process.env.DB_NAME ?? "fconline";
  if (!/^\w+$/.test(database)) throw new Error(`잘못된 DB 이름: ${database}`);

  const connection = await mysql.createConnection(connectionOptions());
  try {
    await connection.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` DEFAULT CHARACTER SET utf8mb4`);
    await connection.query(`USE \`${database}\``);
    for (const file of FILES) {
      const statements = splitSql(readFileSync(file, "utf8"));
      for (const statement of statements) await connection.query(statement);
      console.log(`${file}: ${statements.length}개 문장 실행`);
    }
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
