"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { formatKst, outcomeLabel } from "@/lib/format";
import type { LossFactor } from "@/lib/loss-factors";
import type { MatchDetail, RecentMatch } from "@/lib/queries";
import { MatchDetailView } from "./MatchDetailView";

/** 처음에 보여 줄 경기 수. 나머지는 "더 불러오기"로 이어서 보여 준다(이미 받아 둔 경기라 다시 조회하지 않는다). */
const INITIAL_MATCHES = 10;
const BORDER = { WIN: "border-l-win", DRAW: "border-l-draw", LOSE: "border-l-loss" } as const;
const TEXT = { WIN: "text-win", DRAW: "text-fg-2", LOSE: "text-loss" } as const;

export function MatchList({ matches, focusUserId, lossFactors }: { matches: RecentMatch[]; focusUserId: string; lossFactors?: Record<string, LossFactor[]> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const latestRequest = useRef<string | null>(null);
  const [detail, setDetail] = useState<MatchDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(INITIAL_MATCHES);

  async function open(matchId: string) {
    latestRequest.current = matchId;
    setDetail(null);
    setFailed(false);
    dialog.current?.showModal();
    try {
      const response = await fetch(`/api/matches/${matchId}`);
      if (!response.ok) throw new Error(String(response.status));
      const data = (await response.json()) as MatchDetail;
      if (latestRequest.current === matchId) setDetail(data);
    } catch {
      if (latestRequest.current === matchId) setFailed(true);
    }
  }

  return (
    <>
      <ul className="overflow-hidden rounded-xl border border-line bg-surface">
        {matches.slice(0, shown).map((match) => (
          <li key={match.matchId} className={`grid grid-cols-[minmax(0,1fr)_6.5rem] items-center border-l-[3px] md:grid-cols-6 [&+&]:border-t [&+&]:border-t-line ${BORDER[match.result]}`}>
            {/* 칸을 같은 폭으로 나눠 가운데 정렬한다(넓은 화면에서 가운데가 비지 않게). */}
            <button
              type="button"
              onClick={() => open(match.matchId)}
              aria-label={`${formatKst(match.matchDate)} ${match.opponentNickname} 상대 경기 상세 보기`}
              className="grid min-h-14 grid-cols-3 items-center py-2.5 text-center text-sm transition-colors hover:bg-raised md:col-span-5 md:grid-cols-5"
            >
              <span className={`text-[15px] font-bold ${TEXT[match.result]}`}>{outcomeLabel(match.result, match.matchEndType)}</span>
              <span>
                <span className="num text-2xl">{match.goals}<span className="mx-1 text-faint">:</span>{match.opponentGoals}</span>
                {match.shootoutScore + match.opponentShootoutScore > 0 && (
                  <span className="block text-xs font-normal text-muted">PK {match.shootoutScore}:{match.opponentShootoutScore}</span>
                )}
              </span>
              <span className="hidden font-medium text-fg-2 md:block">{match.formation ?? "-"}</span>
              <span className="hidden text-muted md:block">vs {match.opponentFormation ?? "-"}</span>
              <span className="tabular text-xs text-faint">{formatKst(match.matchDate)}</span>
            </button>
            <Link
              prefetch={false}
              href={`/users/${encodeURIComponent(match.opponentNickname)}`}
              className="truncate px-2 text-center text-sm font-medium text-fg-2 hover:text-brand-ink hover:underline"
            >
              {match.opponentNickname}
            </Link>
          </li>
        ))}
      </ul>
      {matches.length > shown && (
        <button
          type="button"
          onClick={() => setShown(shown + INITIAL_MATCHES)}
          className="btn btn-secondary mt-3 h-10 w-full text-muted hover:text-fg"
        >
          지난 경기 더 불러오기 ({matches.length - shown}경기 더)
        </button>
      )}

      <dialog
        ref={dialog}
        aria-label="경기 상세"
        className="m-auto w-[min(56rem,95vw)] rounded-xl border border-line-strong bg-surface p-0 text-fg shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="panel-title">경기 상세</h2>
          <button type="button" onClick={() => dialog.current?.close()} className="btn btn-quiet h-8">
            닫기
          </button>
        </div>
        <div className="max-h-[80vh] overflow-y-auto p-4">
          {failed && <p role="alert" className="py-10 text-center text-loss">오류가 발생했습니다.</p>}
          {!failed && !detail && <p role="status" className="py-10 text-center text-muted">불러오는 중…</p>}
          {detail && <MatchDetailView detail={detail} focusUserId={focusUserId} factors={lossFactors?.[detail.matchId]} />}
        </div>
      </dialog>
    </>
  );
}
