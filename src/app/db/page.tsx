// DB 탐색기: 테이블 구조, 키·제약·인덱스, 프로시저·트리거·이벤트 정의를 보고, 조회 전용 계정으로 SQL을 실행한다.
import { Explain } from "@/components/Explain";
import Link from "next/link";
import { SqlRunner, type SqlExample } from "@/components/SqlRunner";
import { getAdminPool } from "@/lib/db";
import { getReaderPool, getRoutines, getTableDetail, getTables, type ForeignKeyInfo } from "@/lib/db-explorer";

export const dynamic = "force-dynamic";

const KIND_LABELS = { PROCEDURE: "프로시저", FUNCTION: "함수", TRIGGER: "트리거", EVENT: "이벤트", VIEW: "뷰" } as const;

function examples(nickname: string): SqlExample[] {
  const nick = nickname.replace(/'/g, "''");
  return [
    {
      label: "내 최근 공식경기",
      sql: `SELECT m.match_date, d.result, d.goals, d.formation, d.possession,\n       d.shots, d.effective_shots, d.pass_success, d.pass_try\nFROM Users u\nJOIN Match_Details d ON d.user_id = u.user_id\nJOIN Matches m ON m.match_id = d.match_id\nWHERE u.nickname = '${nick}' AND m.match_type = 50\nORDER BY m.match_date DESC\nLIMIT 10`,
    },
    {
      label: "누적 전적 검증",
      sql: `-- 트리거가 쌓은 누적 전적과 실제 경기 수가 다른 유저(0행이면 정상)\nSELECT u.nickname, u.wins + u.draws + u.losses AS recorded, COUNT(d.match_id) AS actual\nFROM Users u\nLEFT JOIN Match_Details d ON d.user_id = u.user_id\nGROUP BY u.user_id, u.nickname, u.wins, u.draws, u.losses\nHAVING recorded <> actual`,
    },
    {
      label: "선발 급여 상위 카드",
      sql: `SELECT p.name, s.name AS season, p.salary, p.main_ovr, COUNT(*) AS starts\nFROM Match_Squad ms\nJOIN Players p ON p.spid = ms.spid\nLEFT JOIN Seasons s ON s.season_id = ms.spid DIV 1000000\nWHERE ms.position <> 28 AND p.salary IS NOT NULL\nGROUP BY p.spid, p.name, s.name, p.salary, p.main_ovr\nORDER BY starts DESC\nLIMIT 20`,
    },
    {
      label: "스쿼드 플래너 계획",
      sql: `SELECT sp.plan_id, u.nickname, sp.name, sp.salary_cap,\n       plan_salary_total(sp.plan_id) AS salary_total,\n       (SELECT COUNT(*) FROM Squad_Plan_Changes c WHERE c.plan_id = sp.plan_id) AS changes\nFROM Squad_Plans sp JOIN Users u ON u.user_id = sp.user_id`,
    },
    {
      label: "실행 계획(EXPLAIN)",
      sql: `EXPLAIN SELECT d.match_id, d.result\nFROM Match_Details d\nJOIN Users u ON u.user_id = d.user_id\nWHERE u.nickname = '${nick}'`,
    },
    {
      label: "권한 확인: 쓰기 시도",
      sql: `-- 조회 전용 계정이라 MySQL이 거부한다\nUPDATE Users SET wins = 0 WHERE nickname = '${nick}'`,
    },
    {
      label: "권한 확인: 프로시저 실행",
      sql: `-- 프로시저 실행 권한(EXECUTE)이 없어 거부된다\nCALL resync_user_records(@fixed)`,
    },
  ];
}

export default async function DbPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  // 구조 조회는 관리 계정의 고정 쿼리로 한다. 트리거·이벤트·프로시저 본문은 앱 계정 권한으로는 보이지 않기 때문이다.
  const pool = getAdminPool();
  const [tables, routines] = await Promise.all([getTables(pool), getRoutines(pool)]);
  const selectedName = typeof query.table === "string" ? query.table : tables.find((table) => table.name.toLowerCase() === "match_details")?.name ?? tables[0]?.name;
  const detail = selectedName ? await getTableDetail(pool, selectedName) : null;
  const totals = {
    tables: tables.length,
    rows: tables.reduce((sum, table) => sum + table.rows, 0),
    fks: tables.reduce((sum, table) => sum + table.foreignKeys, 0),
    procedures: routines.filter((routine) => routine.kind === "PROCEDURE").length,
    functions: routines.filter((routine) => routine.kind === "FUNCTION").length,
  };

  return (
    <div className="space-y-4">
      <section>
        <h1 className="text-xl font-bold leading-7 tracking-tight md:text-2xl">DB 탐색기</h1>
        <p className="mt-1.5 max-w-3xl text-sm text-muted">
          MySQL {process.env.DB_NAME ?? "fconline"}의 구조와 데이터를 information_schema에서 바로 읽어 보여 줍니다. 아래 SQL 실행기는 조회 전용 계정으로만 실행합니다.
        </p>
      </section>

      <section className="stat-strip stat-center grid-cols-3 md:grid-cols-5" aria-label="DB 요약">
        <Stat label="테이블" value={String(totals.tables)} />
        <Stat label="전체 행" value={totals.rows.toLocaleString()} />
        <Stat label="외래 키" value={String(totals.fks)} />
        <Stat label="프로시저" value={String(totals.procedures)} />
        <Stat label="함수" value={String(totals.functions)} />
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <section className="panel p-3 md:p-3 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto" aria-label="테이블 목록">
          <h2 className="panel-title mb-2 px-1">테이블</h2>
          <ul className="max-h-72 space-y-0.5 overflow-y-auto text-sm lg:max-h-none">
            {tables.map((table) => (
              <li key={table.name}>
                <Link
                  href={`/db?table=${encodeURIComponent(table.name)}`}
                  aria-current={table.name === detail?.name ? "page" : undefined}
                  className={`flex justify-between gap-2 rounded-md px-2 py-1.5 font-mono text-[13px] ${table.name === detail?.name ? "bg-brand-tint text-brand-ink" : "text-fg-2 hover:bg-raised"}`}
                >
                  <span className="truncate">{table.name}</span>
                  <span className="tabular shrink-0 text-xs text-faint">{table.rows.toLocaleString()}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        {detail ? (
          <section className="panel space-y-3" aria-label="테이블 상세">
            <div>
              <h2 className="font-mono text-xl font-semibold text-fg">{detail.name}</h2>
              <p className="tabular mt-1 text-xs text-muted">
                {tables.find((table) => table.name === detail.name)?.rows.toLocaleString()}행 · 컬럼 {detail.columns.length}개 · PK ({tables.find((table) => table.name === detail.name)?.primaryKey.join(", ")})
              </p>
            </div>

            <div className="scroll-row overflow-x-auto">
              <h3 className="mb-1.5 text-sm font-semibold text-fg">컬럼</h3>
              <table className="w-full text-left text-xs">
                <thead className="text-muted">
                  <tr className="[&>th]:pb-2 [&>th]:font-normal"><th className="pr-3">이름</th><th className="pr-3">타입</th><th className="pr-3">NULL</th><th className="pr-3">키</th><th className="pr-3">기본값</th><th>설명</th></tr>
                </thead>
                <tbody className="font-mono">
                  {detail.columns.map((column) => (
                    <tr key={column.name} className="border-t border-line">
                      <td className="py-1.5 pr-3 text-fg">{column.name}</td>
                      <td className="pr-3 text-fg-2">{column.type}</td>
                      <td className={`pr-3 ${column.nullable ? "text-faint" : "text-fg-2"}`}>{column.nullable ? "허용" : "NOT NULL"}</td>
                      <td className="pr-3 text-warn">{column.key}</td>
                      <td className="pr-3 text-muted">{column.defaultValue ?? ""}{column.extra ? ` ${column.extra}` : ""}</td>
                      <td className="font-sans text-muted">{column.comment}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <h3 className="mb-1.5 text-sm font-semibold text-fg">인덱스</h3>
                <ul className="space-y-0.5 font-mono text-xs text-fg-2">
                  {detail.indexes.map((index) => (
                    <li key={index.name}>{index.name}{index.unique ? " (UNIQUE)" : ""}: {index.columns.join(", ")}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="mb-1.5 text-sm font-semibold text-fg">CHECK 제약</h3>
                {detail.checks.length === 0 ? (
                  <p className="text-xs text-faint">없음</p>
                ) : (
                  <ul className="space-y-0.5 font-mono text-xs text-fg-2">
                    {detail.checks.map((check) => <li key={check.name}>{check.name}: {check.clause}</li>)}
                  </ul>
                )}
              </div>
              <ForeignKeys title="이 테이블이 참조하는 외래 키" keys={detail.foreignKeys} direction="out" />
              <ForeignKeys title="이 테이블을 참조하는 외래 키" keys={detail.referencedBy} direction="in" />
            </div>

            <div>
              <h3 className="mb-1.5 text-sm font-semibold text-fg">데이터 미리보기 (앞 10행)</h3>
              <div className="max-h-[320px] overflow-auto rounded-lg border border-line bg-ink">
                <table className="w-full text-left font-mono text-xs">
                  <thead className="sticky top-0 bg-raised text-muted">
                    <tr>{detail.sample.columns.map((column) => <th key={column} className="whitespace-nowrap px-2.5 py-1.5 font-medium">{column}</th>)}</tr>
                  </thead>
                  <tbody>
                    {detail.sample.rows.map((row, i) => (
                      <tr key={i} className="border-t border-line">
                        {row.map((value, j) => <td key={j} className="max-w-[240px] truncate whitespace-nowrap px-2.5 py-1.5 text-fg-2" title={value}>{value}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        ) : (
          <p className="panel py-12 text-center text-sm text-muted">테이블을 고르세요.</p>
        )}
      </div>

      <section className="panel" aria-label="프로시저와 트리거">
        <h2 className="panel-title">프로시저 · 함수 · 트리거 · 이벤트 · 뷰</h2>
                <ul className="space-y-1.5">
          {routines.map((routine) => (
            <li key={`${routine.kind}-${routine.name}`}>
              <details className="well px-3 py-2.5">
                <summary className="cursor-pointer text-sm hover:text-fg">
                  <span className="mr-2 rounded-md bg-raised px-1.5 py-0.5 text-xs font-semibold text-fg-2">{KIND_LABELS[routine.kind]}</span>
                  <span className="font-mono">{routine.signature || routine.name}</span>
                  {routine.detail && <span className="ml-2 text-xs text-faint">{routine.detail}</span>}
                </summary>
                <pre className="mt-2 max-h-[360px] overflow-auto whitespace-pre-wrap font-mono text-xs text-fg-2">{routine.definition}</pre>
              </details>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-label="SQL 실행기">
        <h2 className="panel-title mb-3">SQL 실행기 · 조회 전용 계정</h2>
        <SqlRunner examples={examples(process.env.MY_NICKNAME?.trim() || "sample_user")} enabled={getReaderPool() !== null} />
        <Explain className="mt-2">
          <p>조회 전용 계정(fc_reader, 역할 fc_read: SELECT·SHOW VIEW)으로 실행합니다. 쓰기, 구조 변경, 프로시저 실행은 앱이 막는 것이 아니라 MySQL 권한이 거부합니다.</p>
        </Explain>
        {getReaderPool() === null && (
          <p className="mt-2 text-xs text-warn">조회 전용 계정이 아직 없습니다. .env.local에 DB_READER_PASSWORD와 DB_APP_PASSWORD를 적고 npm.cmd run db:users를 실행하세요.</p>
        )}
      </section>
    </div>
  );
}

function ForeignKeys({ title, keys, direction }: { title: string; keys: ForeignKeyInfo[]; direction: "in" | "out" }) {
  return (
    <div>
      <h3 className="mb-1.5 text-sm font-semibold text-fg">{title}</h3>
      {keys.length === 0 ? (
        <p className="text-xs text-faint">없음</p>
      ) : (
        <ul className="space-y-0.5 font-mono text-xs text-fg-2">
          {keys.map((key) => (
            <li key={`${key.table}-${key.name}`}>
              {direction === "out" ? (
                <>({key.columns.join(", ")}) → <Link className="link" href={`/db?table=${encodeURIComponent(key.referencedTable)}`}>{key.referencedTable}</Link></>
              ) : (
                <><Link className="link" href={`/db?table=${encodeURIComponent(key.table)}`}>{key.table}</Link>({key.columns.join(", ")}) → ({key.referencedColumns.join(", ")})</>
              )}
              <span className="text-faint"> {key.onDelete === "CASCADE" ? "ON DELETE CASCADE" : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="stat-label">{label}</p>
      <p className="num mt-1.5 text-[24px] text-fg">{value}</p>
    </div>
  );
}
