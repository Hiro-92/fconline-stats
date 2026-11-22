// DB 탐색기의 구조 조회와 SQL 실행 결과 형식을 테스트 DB에서 검증한다.
// 권한 거부는 MySQL 계정이 필요해 여기서 다루지 않고, npm run db:users 뒤 화면에서 확인한다.
import type { Pool } from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { checkSqlInput, getRoutines, getTableDetail, getTables, runReadOnlySql } from "./db-explorer";
import { createTestDb, dropTestDb, TEST_DB } from "./test-db";

let pool: Pool;

beforeAll(async () => {
  pool = await createTestDb();
  vi.stubEnv("DB_NAME", TEST_DB);
  await pool.query("INSERT INTO Users (user_id, nickname) VALUES ('a', '알파'), ('b', '베타')");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await dropTestDb(pool);
});

describe("구조 조회", () => {
  it("테이블 25개와 정확한 행 수, PK, 외래 키 수를 낸다", async () => {
    const tables = await getTables(pool);
    expect(tables).toHaveLength(25);
    const users = tables.find((table) => table.name.toLowerCase() === "users")!;
    expect(users).toMatchObject({ rows: 2, primaryKey: ["user_id"], foreignKeys: 0 });
    expect(users.referencedBy).toBe(5);
    expect(tables.reduce((sum, table) => sum + table.foreignKeys, 0)).toBe(19);
  });

  it("테이블 상세에 컬럼, 인덱스, 외래 키, CHECK, 미리보기가 있다", async () => {
    const detail = (await getTableDetail(pool, "squad_plan_changes"))!;
    expect(detail.columns.map((column) => column.name)).toEqual(["plan_id", "position", "out_spid", "in_spid", "changed_at"]);
    expect(detail.foreignKeys.map((key) => [key.columns.join(), key.referencedTable.toLowerCase(), key.onDelete]).sort()).toEqual([
      ["in_spid", "players", "NO ACTION"],
      ["out_spid", "players", "NO ACTION"],
      ["plan_id", "squad_plans", "CASCADE"],
    ]);
    expect(detail.checks.map((check) => check.name).sort()).toEqual(["chk_change_differs", "chk_change_position"]);
    expect(detail.indexes[0]).toMatchObject({ name: "PRIMARY", columns: ["plan_id", "position"], unique: true });

    const users = (await getTableDetail(pool, "users"))!;
    expect(users.sample.rows).toHaveLength(2);
    expect(users.referencedBy.length).toBe(5);
  });

  it("스키마에 없는 이름은 null이고 SQL로 해석되지 않는다", async () => {
    await expect(getTableDetail(pool, "users`; DROP TABLE users; --")).resolves.toBeNull();
    expect((await getTables(pool)).some((table) => table.name.toLowerCase() === "users")).toBe(true);
  });

  it("프로시저 10개, 함수 3개, 트리거, 이벤트, 뷰를 매개변수와 함께 낸다", async () => {
    const routines = await getRoutines(pool);
    expect(routines.filter((routine) => routine.kind === "PROCEDURE")).toHaveLength(10);
    expect(routines.filter((routine) => routine.kind === "FUNCTION")).toHaveLength(3);
    expect(routines.find((routine) => routine.name === "set_plan_change")!.signature).toBe(
      "set_plan_change(IN p_user_id varchar(64), IN p_plan_id int, IN p_position int, IN p_in_spid bigint, OUT p_salary_total int)",
    );
    expect(routines.find((routine) => routine.name === "grade_bonus")!.signature).toBe("grade_bonus(p_grade int) RETURNS int");
    expect(routines.map((routine) => routine.kind)).toEqual(expect.arrayContaining(["TRIGGER", "EVENT", "VIEW"]));
  });
});

describe("SQL 실행", () => {
  it("결과 열과 행을 문자열로 돌려주고 NULL은 null로 둔다", async () => {
    const result = await runReadOnlySql(pool, "SELECT user_id, nickname, last_synced_at FROM Users ORDER BY user_id");
    expect(result).toMatchObject({ ok: true, columns: ["user_id", "nickname", "last_synced_at"], rowCount: 2, truncated: false });
    if (result.ok) expect(result.rows).toEqual([["a", "알파", null], ["b", "베타", null]]);
  });

  it("200행을 넘으면 잘라서 원래 행 수와 함께 알린다", async () => {
    const result = await runReadOnlySql(pool, "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 250) SELECT i FROM n");
    expect(result).toMatchObject({ ok: true, rowCount: 250, truncated: true });
    if (result.ok) expect(result.rows).toHaveLength(200);
  });

  it("MySQL 오류는 코드와 메시지로 돌려주고, 여러 문장은 실행하지 않는다", async () => {
    await expect(runReadOnlySql(pool, "SELECT * FROM no_such_table")).resolves.toMatchObject({ ok: false, code: "ER_NO_SUCH_TABLE" });
    await expect(runReadOnlySql(pool, "SELECT 1; DELETE FROM Users")).resolves.toMatchObject({ ok: false, code: "ER_PARSE_ERROR" });
    expect((await runReadOnlySql(pool, "SELECT COUNT(*) FROM Users")).ok).toBe(true);
  });

  it("입력을 다듬고 빈 값과 너무 긴 SQL을 거절한다", () => {
    expect(checkSqlInput("  SELECT 1;  ")).toEqual({ ok: true, sql: "SELECT 1" });
    expect(checkSqlInput("   ").ok).toBe(false);
    expect(checkSqlInput("x".repeat(5001)).ok).toBe(false);
  });
});
