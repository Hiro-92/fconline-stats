"use client";
// 읽기 전용 SQL 실행기. 예시를 누르면 입력창이 채워지고, 실행 결과나 MySQL 오류를 그대로 보여 준다.
import { useActionState, useState } from "react";
import { runSqlAction, type SqlActionState } from "@/app/db/actions";

export interface SqlExample {
  label: string;
  sql: string;
}

const INITIAL: SqlActionState = { status: "idle" };

export function SqlRunner({ examples, enabled }: { examples: SqlExample[]; enabled: boolean }) {
  const [state, action, pending] = useActionState(runSqlAction, INITIAL);
  // 폼 액션이 끝나면 React가 비제어 입력을 기본값으로 되돌리므로, 실행한 SQL이 남도록 상태로 관리한다.
  const [sql, setSql] = useState(examples[0]?.sql ?? "");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" aria-label="예시 SQL">
        {examples.map((example) => (
          <button
            key={example.label}
            type="button"
            onClick={() => setSql(example.sql)}
            className="btn btn-secondary h-7 px-2.5 text-xs"
          >
            {example.label}
          </button>
        ))}
      </div>
      <form action={action} className="space-y-2">
        <textarea
          name="sql"
          rows={7}
          maxLength={5000}
          spellCheck={false}
          value={sql}
          onChange={(event) => setSql(event.target.value)}
          aria-label="실행할 SQL"
          className="w-full rounded-lg border border-line-strong bg-ink p-3 font-mono text-sm text-fg focus:border-brand-ink focus:outline-none"
        />
        <div className="flex items-center gap-3">
          <button type="submit" disabled={!enabled || pending} className="btn btn-primary">
            {pending ? "실행 중…" : "실행"}
          </button>
          <p className="text-xs text-muted">조회 전용 계정 fc_reader로 실행 · 한 문장 · 5초 제한 · 결과 200행까지</p>
        </div>
      </form>
      <Result state={state} />
    </div>
  );
}

function Result({ state }: { state: SqlActionState }) {
  if (state.status === "idle") return null;
  if (state.status === "error") return <p role="alert" className="rounded-md border border-loss-line bg-loss-tint px-3 py-2 text-sm text-loss">{state.message}</p>;
  if (!state.ok) {
    return (
      <p role="alert" className="notice-warn">
        <span className="font-mono font-semibold">{state.code}</span> {state.message}
        {state.code === "ER_TABLEACCESS_DENIED_ERROR" || state.code === "ER_PROCACCESS_DENIED_ERROR" || state.code === "ER_DBACCESS_DENIED_ERROR" || state.code === "ER_SPECIFIC_ACCESS_DENIED_ERROR"
          ? " → 조회 전용 계정이라 MySQL 권한이 거부했습니다."
          : ""}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <p role="status" className="text-xs text-muted">
        {state.info ?? `${state.rowCount.toLocaleString()}행`}
        {state.truncated && ` 중 앞 ${state.rows.length}행만 표시`} · {state.elapsedMs}ms
      </p>
      {state.columns.length > 0 && (
        <div className="max-h-[480px] overflow-auto rounded-md border border-line">
          <table className="w-full text-left font-mono text-xs">
            <thead className="sticky top-0 bg-surface text-muted">
              <tr>{state.columns.map((column, i) => <th key={i} className="whitespace-nowrap px-2 py-1.5 font-medium">{column}</th>)}</tr>
            </thead>
            <tbody>
              {state.rows.map((row, i) => (
                <tr key={i} className="border-t border-line">
                  {row.map((value, j) => (
                    <td key={j} className={`max-w-[360px] truncate whitespace-nowrap px-2 py-1 ${value === null ? "text-faint" : "text-fg"}`} title={value ?? "NULL"}>
                      {value ?? "NULL"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
