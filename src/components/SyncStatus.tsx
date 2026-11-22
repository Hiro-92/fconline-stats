"use client";
// "동기화" 버튼. 화면은 저장된 데이터를 먼저 보여 주고, 이 버튼을 눌렀을 때만 넥슨 API로 새 경기를 받는다.
// 같은 유저·모드는 3분에 한 번만 받을 수 있어 그동안 버튼을 막고 남은 시간을 보여 준다.
// 버튼을 연타해도 서버가 DB의 갱신권으로 다시 막으므로 API 호출은 늘지 않는다.
import { useActionState, useEffect, useState } from "react";
import { syncUserAction, type SyncActionState } from "@/app/users/[nickname]/actions";

interface Props {
  nickname: string;
  mode: string;
  /** UTC "YYYY-MM-DD HH:mm:ss". 없으면 바로 동기화할 수 있다. */
  nextSyncAt: string | null;
  intervalMinutes: number;
}

function toTime(utc: string): number {
  return new Date(`${utc.replace(" ", "T")}Z`).getTime();
}

const TONE: Record<SyncActionState["status"], string> = {
  idle: "text-muted",
  synced: "text-up",
  cooldown: "text-muted",
  limit: "text-warn",
  error: "text-loss",
};

export function SyncStatus({ nickname, mode, nextSyncAt, intervalMinutes }: Props) {
  const initial: SyncActionState = { status: "idle", message: "", nextSyncAt };
  const [state, action, pending] = useActionState(syncUserAction, initial);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const until = state.nextSyncAt ?? nextSyncAt;
  const remaining = until && now !== null ? Math.max(0, Math.ceil((toTime(until) - now) / 1000)) : 0;
  const waiting = remaining > 0;
  const label = pending ? "동기화 중…" : waiting ? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")} 후 동기화 가능` : "동기화";

  return (
    <form action={action} className="inline-flex flex-wrap items-center justify-end gap-2">
      <input type="hidden" name="nickname" value={nickname} />
      <input type="hidden" name="mode" value={mode} />
      <button
        type="submit"
        disabled={pending || waiting}
        title={`넥슨 API에서 이 모드의 새 경기를 받습니다. 같은 구단주·모드는 ${intervalMinutes}분에 한 번만 받을 수 있습니다.`}
        className="btn btn-primary h-8 text-[13px] disabled:bg-line-strong disabled:text-fg-2 disabled:opacity-100"
      >
        {label}
      </button>
      {state.status !== "idle" && (
        <span role={state.status === "error" ? "alert" : "status"} className={`text-xs ${TONE[state.status]}`}>
          {state.message}
        </span>
      )}
    </form>
  );
}
