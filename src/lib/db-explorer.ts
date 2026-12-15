// DB 탐색기: 스키마 구조(테이블·컬럼·키·제약·인덱스·프로시저)와 읽기 전용 SQL 실행.
// 구조는 information_schema에서 앱 계정으로 읽는다. 사용자가 입력한 SQL은 조회 전용 계정(fc_reader)으로만 실행해,
// 쓰기·구조 변경·프로시저 실행은 앱 코드가 아니라 MySQL 권한이 거부한다.
import mysql, { type Pool, type RowDataPacket } from "mysql2/promise";
import { connectionOptions } from "./db";

const SCHEMA = () => process.env.DB_NAME ?? "fconline";

export interface TableSummary {
  name: string;
  rows: number;
  columns: number;
  primaryKey: string[];
  foreignKeys: number;
  referencedBy: number;
  comment: string;
}

export async function getTables(pool: Pool): Promise<TableSummary[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT t.TABLE_NAME AS name, t.TABLE_COMMENT AS comment,
            (SELECT COUNT(*) FROM information_schema.COLUMNS c WHERE c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME) AS columns_,
            (SELECT GROUP_CONCAT(k.COLUMN_NAME ORDER BY k.ORDINAL_POSITION) FROM information_schema.KEY_COLUMN_USAGE k
              WHERE k.TABLE_SCHEMA = t.TABLE_SCHEMA AND k.TABLE_NAME = t.TABLE_NAME AND k.CONSTRAINT_NAME = 'PRIMARY') AS pk,
            (SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS r WHERE r.CONSTRAINT_SCHEMA = t.TABLE_SCHEMA AND r.TABLE_NAME = t.TABLE_NAME) AS fks,
            (SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS r WHERE r.CONSTRAINT_SCHEMA = t.TABLE_SCHEMA AND r.REFERENCED_TABLE_NAME = t.TABLE_NAME) AS refs
     FROM information_schema.TABLES t
     WHERE t.TABLE_SCHEMA = ? AND t.TABLE_TYPE = 'BASE TABLE'
     ORDER BY t.TABLE_NAME`,
    [SCHEMA()],
  );
  // TABLE_ROWS는 InnoDB 추정치라 정확한 행 수를 따로 센다. 이름은 information_schema에서 온 값만 쓴다.
  const counts = await Promise.all(
    rows.map(async (row) => {
      const [[count]] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM \`${String(row.name).replace(/`/g, "")}\``);
      return Number(count.n);
    }),
  );
  return rows.map((row, i) => ({
    name: row.name,
    rows: counts[i],
    columns: Number(row.columns_),
    primaryKey: row.pk ? String(row.pk).split(",") : [],
    foreignKeys: Number(row.fks),
    referencedBy: Number(row.refs),
    comment: row.comment ?? "",
  }));
}

export interface ColumnInfo {
  name: string;
  type: string;
  nullable: boolean;
  key: string;
  defaultValue: string | null;
  extra: string;
  comment: string;
}

export interface IndexInfo {
  name: string;
  columns: string[];
  unique: boolean;
}

export interface ForeignKeyInfo {
  name: string;
  table: string;
  columns: string[];
  referencedTable: string;
  referencedColumns: string[];
  onDelete: string;
}

export interface TableDetail {
  name: string;
  columns: ColumnInfo[];
  indexes: IndexInfo[];
  foreignKeys: ForeignKeyInfo[];
  referencedBy: ForeignKeyInfo[];
  checks: { name: string; clause: string }[];
  sample: { columns: string[]; rows: string[][] };
}

/** 표의 값을 화면에 그대로 보일 문자열로 바꾼다. NULL은 null로 둔다. */
export function displayValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

const SAMPLE_ROWS = 10;

/** 테이블 하나의 상세. 이름이 이 스키마의 테이블이 아니면 null이다. */
export async function getTableDetail(pool: Pool, requested: string): Promise<TableDetail | null> {
  // 테이블 이름의 대소문자 구분은 OS마다 다르다(Windows는 소문자로 저장, Linux는 정의한 대로 저장하고 구분).
  // 대소문자를 무시하고 찾은 뒤, 이후 조회에는 information_schema에 저장된 실제 이름을 쓴다.
  const [found] = await pool.query<RowDataPacket[]>(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE' AND LOWER(TABLE_NAME) = LOWER(?) ORDER BY TABLE_NAME = ? DESC LIMIT 1",
    [SCHEMA(), requested, requested],
  );
  if (found.length === 0) return null;
  const name: string = found[0].name;

  const [columns, statistics, fks, checks] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_KEY, COLUMN_DEFAULT, EXTRA, COLUMN_COMMENT
       FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
      [SCHEMA(), name],
    ),
    pool.query<RowDataPacket[]>(
      `SELECT INDEX_NAME, NON_UNIQUE, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS cols
       FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
       GROUP BY INDEX_NAME, NON_UNIQUE ORDER BY INDEX_NAME = 'PRIMARY' DESC, INDEX_NAME`,
      [SCHEMA(), name],
    ),
    pool.query<RowDataPacket[]>(
      `SELECT r.CONSTRAINT_NAME, r.TABLE_NAME, r.REFERENCED_TABLE_NAME, r.DELETE_RULE,
              GROUP_CONCAT(k.COLUMN_NAME ORDER BY k.ORDINAL_POSITION) AS cols,
              GROUP_CONCAT(k.REFERENCED_COLUMN_NAME ORDER BY k.ORDINAL_POSITION) AS ref_cols
       FROM information_schema.REFERENTIAL_CONSTRAINTS r
       JOIN information_schema.KEY_COLUMN_USAGE k
         ON k.CONSTRAINT_SCHEMA = r.CONSTRAINT_SCHEMA AND k.CONSTRAINT_NAME = r.CONSTRAINT_NAME AND k.TABLE_NAME = r.TABLE_NAME
       WHERE r.CONSTRAINT_SCHEMA = ? AND (r.TABLE_NAME = ? OR r.REFERENCED_TABLE_NAME = ?)
       GROUP BY r.CONSTRAINT_NAME, r.TABLE_NAME, r.REFERENCED_TABLE_NAME, r.DELETE_RULE
       ORDER BY r.TABLE_NAME, r.CONSTRAINT_NAME`,
      [SCHEMA(), name, name],
    ),
    pool.query<RowDataPacket[]>(
      `SELECT cc.CONSTRAINT_NAME, cc.CHECK_CLAUSE
       FROM information_schema.CHECK_CONSTRAINTS cc
       JOIN information_schema.TABLE_CONSTRAINTS tc ON tc.CONSTRAINT_SCHEMA = cc.CONSTRAINT_SCHEMA AND tc.CONSTRAINT_NAME = cc.CONSTRAINT_NAME
       WHERE cc.CONSTRAINT_SCHEMA = ? AND tc.TABLE_NAME = ? ORDER BY cc.CONSTRAINT_NAME`,
      [SCHEMA(), name],
    ),
  ]);
  const [sampleRows, sampleFields] = await pool.query<RowDataPacket[]>(`SELECT * FROM \`${name}\` LIMIT ${SAMPLE_ROWS}`);

  const toFk = (row: RowDataPacket): ForeignKeyInfo => ({
    name: row.CONSTRAINT_NAME,
    table: row.TABLE_NAME,
    columns: String(row.cols).split(","),
    referencedTable: row.REFERENCED_TABLE_NAME,
    referencedColumns: String(row.ref_cols).split(","),
    onDelete: row.DELETE_RULE,
  });
  const sampleColumns = sampleFields.map((field) => field.name);
  return {
    name,
    columns: columns[0].map((row) => ({
      name: row.COLUMN_NAME,
      type: row.COLUMN_TYPE,
      nullable: row.IS_NULLABLE === "YES",
      key: row.COLUMN_KEY,
      defaultValue: row.COLUMN_DEFAULT ?? null,
      extra: row.EXTRA ?? "",
      comment: row.COLUMN_COMMENT ?? "",
    })),
    indexes: statistics[0].map((row) => ({ name: row.INDEX_NAME, columns: String(row.cols).split(","), unique: Number(row.NON_UNIQUE) === 0 })),
    foreignKeys: fks[0].filter((row) => row.TABLE_NAME === name).map(toFk),
    referencedBy: fks[0].filter((row) => row.REFERENCED_TABLE_NAME === name && row.TABLE_NAME !== name).map(toFk),
    checks: checks[0].map((row) => ({ name: row.CONSTRAINT_NAME, clause: row.CHECK_CLAUSE })),
    sample: { columns: sampleColumns, rows: sampleRows.map((row) => sampleColumns.map((column) => displayValue(row[column]) ?? "NULL")) },
  };
}

export interface RoutineInfo {
  kind: "PROCEDURE" | "FUNCTION" | "TRIGGER" | "EVENT" | "VIEW";
  name: string;
  signature: string;
  detail: string;
  definition: string;
}

/** 프로시저·함수의 매개변수와 본문, 트리거·이벤트·뷰의 정의 */
export async function getRoutines(pool: Pool): Promise<RoutineInfo[]> {
  const [[routines], [params], [triggers], [events], [views]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      "SELECT ROUTINE_TYPE, ROUTINE_NAME, DTD_IDENTIFIER, ROUTINE_DEFINITION, SQL_DATA_ACCESS FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? ORDER BY ROUTINE_TYPE DESC, ROUTINE_NAME",
      [SCHEMA()],
    ),
    pool.query<RowDataPacket[]>(
      "SELECT SPECIFIC_NAME, PARAMETER_MODE, PARAMETER_NAME, DTD_IDENTIFIER FROM information_schema.PARAMETERS WHERE SPECIFIC_SCHEMA = ? AND PARAMETER_NAME IS NOT NULL ORDER BY SPECIFIC_NAME, ORDINAL_POSITION",
      [SCHEMA()],
    ),
    pool.query<RowDataPacket[]>(
      "SELECT TRIGGER_NAME, ACTION_TIMING, EVENT_MANIPULATION, EVENT_OBJECT_TABLE, ACTION_STATEMENT FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ?",
      [SCHEMA()],
    ),
    pool.query<RowDataPacket[]>(
      "SELECT EVENT_NAME, INTERVAL_VALUE, INTERVAL_FIELD, STATUS, LAST_EXECUTED, EVENT_DEFINITION FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ?",
      [SCHEMA()],
    ),
    pool.query<RowDataPacket[]>("SELECT TABLE_NAME, VIEW_DEFINITION FROM information_schema.VIEWS WHERE TABLE_SCHEMA = ?", [SCHEMA()]),
  ]);
  // 함수의 매개변수는 항상 입력이라 IN을 붙이지 않는다.
  const paramsOf = (name: string, isFunction: boolean) =>
    params
      .filter((row) => row.SPECIFIC_NAME === name)
      .map((row) => `${!isFunction && row.PARAMETER_MODE ? `${row.PARAMETER_MODE} ` : ""}${row.PARAMETER_NAME} ${row.DTD_IDENTIFIER}`);
  return [
    ...routines.map((row) => ({
      kind: row.ROUTINE_TYPE,
      name: row.ROUTINE_NAME,
      signature: `${row.ROUTINE_NAME}(${paramsOf(row.ROUTINE_NAME, row.ROUTINE_TYPE === "FUNCTION").join(", ")})${row.ROUTINE_TYPE === "FUNCTION" ? ` RETURNS ${row.DTD_IDENTIFIER}` : ""}`,
      detail: row.SQL_DATA_ACCESS,
      definition: row.ROUTINE_DEFINITION ?? "",
    })),
    ...triggers.map((row) => ({
      kind: "TRIGGER" as const,
      name: row.TRIGGER_NAME,
      signature: `${row.ACTION_TIMING} ${row.EVENT_MANIPULATION} ON ${row.EVENT_OBJECT_TABLE}`,
      detail: "",
      definition: row.ACTION_STATEMENT ?? "",
    })),
    ...events.map((row) => ({
      kind: "EVENT" as const,
      name: row.EVENT_NAME,
      signature: `EVERY ${row.INTERVAL_VALUE} ${row.INTERVAL_FIELD}`,
      detail: `${row.STATUS}, 마지막 실행 ${displayValue(row.LAST_EXECUTED) ?? "-"}`,
      definition: row.EVENT_DEFINITION ?? "",
    })),
    ...views.map((row) => ({ kind: "VIEW" as const, name: row.TABLE_NAME, signature: "", detail: "", definition: row.VIEW_DEFINITION ?? "" })),
  ];
}

export const MAX_SQL_LENGTH = 5000;
export const MAX_RESULT_ROWS = 200;
const TIMEOUT_MS = 5000;

export type SqlResult =
  | { ok: true; columns: string[]; rows: (string | null)[][]; rowCount: number; truncated: boolean; elapsedMs: number; info: string | null }
  | { ok: false; code: string; message: string };

/** 실행 전에 걸러 낼 입력. 권한 검사는 하지 않는다(MySQL이 한다). */
export function checkSqlInput(raw: unknown): { ok: true; sql: string } | { ok: false; message: string } {
  const sql = typeof raw === "string" ? raw.trim().replace(/;\s*$/, "") : "";
  if (sql.length === 0) return { ok: false, message: "SQL을 입력하세요." };
  if (sql.length > MAX_SQL_LENGTH) return { ok: false, message: `SQL은 ${MAX_SQL_LENGTH}자 이하로 입력하세요.` };
  return { ok: true, sql };
}

const holder = globalThis as unknown as { __readerPool?: Pool | null };

/** 조회 전용 계정의 풀. 비밀번호가 설정되지 않았으면 null이다. */
export function getReaderPool(): Pool | null {
  if (holder.__readerPool !== undefined) return holder.__readerPool;
  const password = process.env.DB_READER_PASSWORD;
  holder.__readerPool = password
    ? mysql.createPool({
        ...connectionOptions(),
        user: process.env.DB_READER_USER ?? "fc_reader",
        password,
        database: SCHEMA(),
        connectionLimit: 2,
        multipleStatements: false,
      })
    : null;
  return holder.__readerPool;
}

/** 조회 전용 계정으로 SQL 한 문장을 실행한다. 5초를 넘기면 중단하고, 결과는 200행까지만 돌려준다. */
export async function runReadOnlySql(pool: Pool, sql: string): Promise<SqlResult> {
  const connection = await pool.getConnection();
  try {
    await connection.query(`SET SESSION max_execution_time = ${TIMEOUT_MS}`);
    const started = performance.now();
    const [result, fields] = await connection.query({ sql, rowsAsArray: true });
    const elapsedMs = Math.round((performance.now() - started) * 10) / 10;
    if (!Array.isArray(result)) {
      const header = result as { affectedRows?: number; info?: string };
      return { ok: true, columns: [], rows: [], rowCount: header.affectedRows ?? 0, truncated: false, elapsedMs, info: header.info || "결과 집합이 없는 문장입니다." };
    }
    const rows = (result as unknown as unknown[][]).slice(0, MAX_RESULT_ROWS).map((row) => row.map(displayValue));
    return {
      ok: true,
      columns: (fields ?? []).map((field) => field.name),
      rows,
      rowCount: result.length,
      truncated: result.length > MAX_RESULT_ROWS,
      elapsedMs,
      info: null,
    };
  } catch (error) {
    const { code, sqlMessage, message } = error as { code?: string; sqlMessage?: string; message?: string };
    if (code || sqlMessage) return { ok: false, code: code ?? "ERROR", message: sqlMessage ?? message ?? "실행하지 못했습니다." };
    throw error;
  } finally {
    connection.release();
  }
}
