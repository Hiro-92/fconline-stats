import mysql, { type Pool } from "mysql2/promise";

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined) throw new Error(`환경 변수 ${name}이(가) 없습니다. .env.local을 확인하세요.`);
  return value;
}

export function connectionOptions() {
  return {
    host: process.env.DB_HOST ?? "127.0.0.1",
    port: Number(process.env.DB_PORT ?? 3306),
    user: required("DB_USER"),
    password: process.env.DB_PASSWORD ?? "",
    charset: "utf8mb4",
    // DATETIME을 UTC 문자열 그대로 다룬다. 서버 시간대에 따라 값이 바뀌지 않게 한다.
    dateStrings: true,
    timezone: "Z",
  };
}

/**
 * 웹 앱과 수집 스크립트가 쓰는 계정. DB_APP_PASSWORD가 있으면 권한을 줄인 fc_app(읽기·쓰기·프로시저 실행, 구조 변경 불가)으로,
 * 없으면 DB_USER로 접속한다. 스키마 변경(db:init, db:migrate)과 테스트 DB는 connectionOptions()의 DB_USER를 그대로 쓴다.
 */
export function appConnectionOptions() {
  const base = connectionOptions();
  const password = process.env.DB_APP_PASSWORD;
  return password ? { ...base, user: process.env.DB_APP_USER ?? "fc_app", password } : base;
}

// 개발 서버의 핫 리로드로 풀이 중복 생성되지 않도록 전역에 보관한다.
const holder = globalThis as unknown as { __dbPool?: Pool; __adminPool?: Pool };

export function getPool(): Pool {
  holder.__dbPool ??= mysql.createPool({
    ...appConnectionOptions(),
    database: process.env.DB_NAME ?? "fconline",
    connectionLimit: 10,
  });
  return holder.__dbPool;
}

/**
 * 관리 계정(DB_USER) 풀. DB 탐색기가 트리거·이벤트·프로시저 본문 같은 메타데이터를 읽을 때만 쓴다.
 * 이 풀에는 코드에 고정된 information_schema 조회만 보내고, 사용자 입력은 절대 보내지 않는다.
 */
export function getAdminPool(): Pool {
  holder.__adminPool ??= mysql.createPool({
    ...connectionOptions(),
    database: process.env.DB_NAME ?? "fconline",
    connectionLimit: 2,
  });
  return holder.__adminPool;
}
