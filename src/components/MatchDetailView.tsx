import Link from "next/link";
import { finishingNote, lowestRatedStarters, trailingFactors } from "@/lib/diagnosis";
import { formatGoalMinute, formatKst, outcomeLabel, positionName } from "@/lib/format";
import type { LossFactor } from "@/lib/loss-factors";
import type { MatchDetail, MatchSide } from "@/lib/queries";

const REGULATION_SECONDS = 5400;
const HALF_SECONDS = 2700;

export function MatchDetailView({ detail, focusUserId, factors }: { detail: MatchDetail; focusUserId: string; factors?: LossFactor[] }) {
  // 조회 중인 유저를 항상 왼쪽에 둔다.
  const sides = [...detail.sides].sort((a, b) => Number(b.userId === focusUserId) - Number(a.userId === focusUserId));
  const [me, opponent] = sides;
  if (!me || !opponent) return <p className="py-10 text-center text-muted">경기 정보가 없습니다.</p>;

  return (
    <div className="space-y-3">
      <section className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center">
        <SideHeader side={me} />
        <div>
          {/* goals에는 자책골이 빠져 있으므로 상대의 자책골을 더한다. */}
          <p className="num text-4xl text-fg">{me.goals + opponent.ownGoals} : {opponent.goals + me.ownGoals}</p>
          {me.shootoutScore + opponent.shootoutScore > 0 && (
            <p className="text-sm text-fg-2">승부차기 {me.shootoutScore} : {opponent.shootoutScore}</p>
          )}
          <p className="text-xs text-muted">{formatKst(detail.matchDate)} (KST)</p>
        </div>
        <SideHeader side={opponent} />
      </section>

      {me.result === "LOSE" && <LossReasons me={me} opponent={opponent} factors={factors} />}

      <Timeline me={me} opponent={opponent} />

      <section aria-label="경기 스탯">
        <table className="w-full text-center text-sm">
          <tbody>
            {statRows(me, opponent).map(([label, left, right]) => (
              <tr key={label} className="border-t border-line">
                <td className="w-1/3 py-1.5">{left}</td>
                <th scope="row" className="w-1/3 py-1.5 text-xs font-normal text-muted">{label}</th>
                <td className="w-1/3 py-1.5">{right}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <Squad side={me} />
        <Squad side={opponent} />
      </section>
    </div>
  );
}

/** 진 경기의 패인 후보. 원인을 단정하지 않고 상대에 밀린 지표와 부진한 선수를 보여 준다. */
function LossReasons({ me, opponent, factors: judged }: { me: MatchSide; opponent: MatchSide; factors?: LossFactor[] }) {
  if (me.squad.length === 0) {
    return (
      <section aria-label="패인 후보" className="well p-3.5 text-sm text-fg-2">
        선수 기록이 없는 몰수패 경기라 패인을 분석할 수 없습니다.
      </section>
    );
  }

  const factors = trailingFactors(me, opponent).slice(0, 4);
  const low = lowestRatedStarters(me);
  const note = finishingNote(me, opponent);
  const misses = me.squad
    .filter((player) => player.position !== 28 && player.rating !== null && player.passTry !== null && player.passSuccess !== null)
    .map((player) => ({ player, miss: player.passTry! - player.passSuccess! }))
    .filter((row) => row.miss > 0)
    .sort((a, b) => b.miss - a.miss)
    .slice(0, 3);

  return (
    <section aria-label="패인 후보" className="well p-3.5">
      <h3 className="text-sm font-semibold text-loss">패인 후보</h3>
      {me.matchEndType !== 0 && <p className="mt-1 text-xs text-muted">몰수패 경기라 스탯이 경기 중간까지의 값입니다.</p>}
      {judged && judged.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-sm">
          {judged.slice(0, 3).map((factor) => (
            <li key={factor.key}>
              <span className="font-semibold">{factor.label}</span> <span className="text-fg-2">{factor.detail}</span>
            </li>
          ))}
        </ul>
      )}
      {note && <p className="mt-1 text-sm text-fg">{note}</p>}
      {misses.length > 0 && (
        <p className="mt-1 text-sm text-fg-2">
          패스 실패가 많았던 선발:{" "}
          {misses.map(({ player, miss }, index) => (
            <span key={player.spid}>
              {index > 0 && ", "}
              {positionName(player.position)} {player.name ?? `#${player.spid}`} {miss}개
            </span>
          ))}
        </p>
      )}
      <div className="mt-2 grid gap-3 md:grid-cols-2">
        <div>
          <p className="text-xs text-muted">상대에 밀린 지표 (나 : 상대)</p>
          {factors.length === 0 ? (
            <p className="mt-1 text-sm text-fg-2">스탯은 밀리지 않았습니다.</p>
          ) : (
            <ul className="mt-1 text-sm">
              {factors.map((factor) => <li key={factor.label}>{factor.label} {factor.mine} : {factor.theirs}</li>)}
            </ul>
          )}
        </div>
        <div>
          <p className="text-xs text-muted">평점이 낮았던 선발</p>
          <ul className="mt-1 text-sm">
            {low.map((player) => (
              <li key={player.spid}>
                <span className="mr-1 text-xs text-muted">{positionName(player.position)}</span>
                {player.name ?? `#${player.spid}`} {player.rating?.toFixed(1)}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function SideHeader({ side }: { side: MatchSide }) {
  return (
    <div className="min-w-0">
      <p className="truncate font-semibold">{side.nickname}</p>
      <p className="text-sm text-muted">
        {outcomeLabel(side.result, side.matchEndType)} · {side.formation ?? "포메이션 정보 없음"}
      </p>
    </div>
  );
}

function ratio(success: number, attempts: number): string {
  if (attempts === 0) return "-";
  return `${success}/${attempts} (${Math.round((100 * success) / attempts)}%)`;
}

function statRows(me: MatchSide, opponent: MatchSide): [string, string, string][] {
  return [
    ["점유율", `${me.possession}%`, `${opponent.possession}%`],
    ["슈팅", String(me.stats.shots), String(opponent.stats.shots)],
    ["유효 슈팅", String(me.stats.effectiveShots), String(opponent.stats.effectiveShots)],
    ["패스 성공", ratio(me.stats.passSuccess, me.stats.passTry), ratio(opponent.stats.passSuccess, opponent.stats.passTry)],
    ["태클 성공", ratio(me.stats.tackleSuccess, me.stats.tackleTry), ratio(opponent.stats.tackleSuccess, opponent.stats.tackleTry)],
    ["파울", String(me.stats.fouls), String(opponent.stats.fouls)],
    ["자책골", String(me.ownGoals), String(opponent.ownGoals)],
  ];
}

function Timeline({ me, opponent }: { me: MatchSide; opponent: MatchSide }) {
  const total = Math.max(REGULATION_SECONDS, ...me.goalTimes, ...opponent.goalTimes);
  const percent = (seconds: number) => `${(100 * seconds) / total}%`;

  return (
    <section aria-label="득점 타임라인">
      <h3 className="mb-1.5 text-sm font-semibold text-fg">득점 타임라인</h3>
      <div className="relative h-16" aria-hidden="true">
        <div className="absolute top-1/2 h-0.5 w-full bg-line-strong" />
        <div className="absolute top-1/4 h-1/2 w-px bg-draw-fill" style={{ left: percent(HALF_SECONDS) }} />
        {me.goalTimes.map((seconds, index) => (
          <Marker key={`me-${index}`} left={percent(seconds)} label={formatGoalMinute(seconds)} className="top-0 bg-win-fill" />
        ))}
        {opponent.goalTimes.map((seconds, index) => (
          <Marker key={`opp-${index}`} left={percent(seconds)} label={formatGoalMinute(seconds)} className="bottom-0 bg-loss-fill" />
        ))}
      </div>
      <p className="mt-1 text-xs text-muted">
        {me.nickname}: {goalList(me)} / {opponent.nickname}: {goalList(opponent)}
        {me.ownGoals + opponent.ownGoals > 0 && " · 자책골은 시각 정보가 없어 표시되지 않습니다."}
      </p>
    </section>
  );
}

function goalList(side: MatchSide): string {
  return side.goalTimes.length ? side.goalTimes.map(formatGoalMinute).join(", ") : "득점 없음";
}

function Marker({ left, label, className }: { left: string; label: string; className: string }) {
  return (
    <span className={`absolute -translate-x-1/2 rounded px-1 text-[10px] font-bold text-white ${className}`} style={{ left }}>
      {label}
    </span>
  );
}

function Squad({ side }: { side: MatchSide }) {
  return (
    <div>
      <h3 className="mb-1 truncate text-sm font-semibold">{side.nickname} 스쿼드</h3>
      {side.squad.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">선수 정보가 없습니다. (몰수 경기)</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th scope="col" className="py-1 font-normal">위치</th>
              <th scope="col" className="py-1 font-normal">선수</th>
              <th scope="col" className="py-1 text-right font-normal">평점</th>
            </tr>
          </thead>
          <tbody>
            {side.squad.map((player) => (
              <tr key={player.spid} className={`border-t border-line ${player.rating === null ? "text-muted" : ""}`}>
                <td className="py-1 text-xs text-muted">{positionName(player.position)}</td>
                <td className="py-1">
                  <Link href={`/players/${player.spid}`} className="hover:text-brand-ink hover:underline">
                    {player.name ?? `#${player.spid}`}
                    {player.season && <span className="ml-1 text-xs text-muted">{player.season}</span>}
                  </Link>
                </td>
                <td className="py-1 text-right">{player.rating === null ? "미출전" : player.rating.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
