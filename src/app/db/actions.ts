"use server";
// DB 탐색기의 SQL 실행. 조회 전용 계정으로만 실행하므로 쓰기는 MySQL 권한이 거부한다.
import { checkSqlInput, getReaderPool, runReadOnlySql, type SqlResult } from "@/lib/db-explorer";

export type SqlActionState = { status: "idle" } | { status: "error"; message: string } | ({ status: "done"; sql: string } & SqlResult);

export async function runSqlAction(_previous: SqlActionState, formData: FormData): Promise<SqlActionState> {
  const checked = checkSqlInput(formData.get("sql"));
  if (!checked.ok) return { status: "error", message: checked.message };
  const pool = getReaderPool();
  if (!pool) return { status: "error", message: "조회 전용 계정이 설정되지 않았습니다. .env.local에 DB_READER_PASSWORD를 적고 npm run db:users를 실행하세요." };
  try {
    return { status: "done", sql: checked.sql, ...(await runReadOnlySql(pool, checked.sql)) };
  } catch (error) {
    console.error(error);
    return { status: "error", message: "오류가 발생했습니다." };
  }
}
