// data/salaries.csv의 급여를 Players에 반영한다. 오류가 있으면 아무것도 바꾸지 않는다.
// 사용법: npm run salary:import
import "./load-env";
import { readFileSync } from "node:fs";
import type { ResultSetHeader } from "mysql2/promise";
import { getPool } from "../src/lib/db";
import { parseSalaryCsv } from "../src/lib/salary-csv";

async function main() {
  const { rows, errors } = parseSalaryCsv(readFileSync("data/salaries.csv", "utf8"));
  if (errors.length > 0) {
    console.error(`CSV 오류 ${errors.length}건. 반영하지 않았습니다.\n${errors.join("\n")}`);
    process.exit(1);
  }

  const pool = getPool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const unknown: number[] = [];
    for (const row of rows) {
      const [result] = await connection.execute<ResultSetHeader>(
        "UPDATE Players SET salary = ?, salary_updated_at = UTC_TIMESTAMP() WHERE spid = ?",
        [row.salary, row.spid],
      );
      if (result.affectedRows === 0) unknown.push(row.spid);
    }
    await connection.commit();
    console.log(`급여 ${rows.length - unknown.length}건 반영${unknown.length ? `, 없는 spid ${unknown.join(", ")}` : ""}`);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
