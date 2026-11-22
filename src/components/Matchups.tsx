import { MoreRows } from "./Disclosure";
import { Explain } from "./Explain";
import type { Matchup } from "@/lib/analytics";

export const MIN_MATCHUP_GAMES = 5;

function signed(value: number): string {
  const rounded = Math.round(value);
  return rounded > 0 ? `+${rounded}` : String(rounded);
}

/** 우위가 0이면 무색, 클수록 진하다. 파랑은 행 포메이션 우세, 빨강은 열세. 값은 항상 글자로도 표시한다. */
function cellColor(advantage: number): string {
  const strength = Math.min(1, Math.abs(advantage) / 30);
  const alpha = (0.08 + 0.42 * strength).toFixed(2);
  return advantage >= 0 ? `rgb(91 155 255 / ${alpha})` : `rgb(255 107 116 / ${alpha})`;
}

/** 전체 포메이션 상성표. 많이 쓰인 포메이션끼리 교차한다. */
export function MatchupGrid({ matchups, size = 6 }: { matchups: Matchup[]; size?: number }) {
  const usage = new Map<string, number>();
  for (const row of matchups) usage.set(row.myFormation, (usage.get(row.myFormation) ?? 0) + row.games);
  const formations = [...usage.entries()].sort((a, b) => b[1] - a[1]).slice(0, size).map(([formation]) => formation);
  const lookup = new Map(matchups.map((row) => [`${row.myFormation}|${row.oppFormation}`, row]));

  if (formations.length === 0) return <p className="py-6 text-center text-sm text-muted">아직 집계할 경기가 없습니다.</p>;

  return (
    <div className="scroll-row overflow-x-auto">
      <table className="w-full min-w-[36rem] border-separate border-spacing-0.5 text-center text-xs">
        <thead>
          <tr>
            <th scope="col" className="p-1 text-left font-normal text-muted">내 포메이션 \ 상대</th>
            {formations.map((formation) => (
              <th key={formation} scope="col" className="p-1 font-medium text-fg-2">{formation}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {formations.map((mine) => (
            <tr key={mine}>
              <th scope="row" className="p-1 text-left font-medium text-fg-2">{mine}</th>
              {formations.map((theirs) => {
                const row = lookup.get(`${mine}|${theirs}`);
                if (!row || row.games < MIN_MATCHUP_GAMES) {
                  return (
                    <td key={theirs} className="rounded p-1.5 text-faint" title={`${row?.games ?? 0}경기: 표본 부족`}>
                      <span aria-label={`표본 부족, ${row?.games ?? 0}경기`}>-</span>
                    </td>
                  );
                }
                return (
                  <td
                    key={theirs}
                    className="rounded p-1.5 text-fg"
                    style={{ background: cellColor(row.advantage) }}
                    title={`${mine} vs ${theirs}: ${row.games}전 ${row.wins}승 ${row.draws}무 ${row.losses}패`}
                  >
                    <span className="block font-semibold">{signed(row.advantage)}</span>
                    <span className="block text-[10px] text-fg-2">{row.games}전</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <Explain className="mt-2">
        <p>숫자는 상성 우위(승률 − 패율, %p)입니다. 양수(파랑)는 내 포메이션 우세, 음수(빨강)는 열세이며 0이 호각입니다. {MIN_MATCHUP_GAMES}경기 미만은 표시하지 않습니다.</p>
      </Explain>
    </div>
  );
}

/** 유저 한 명의 상성 목록. 표본이 적은 행은 흐리게 표시한다. */
export function MatchupList({ matchups, limit = 10 }: { matchups: Matchup[]; limit?: number }) {
  if (matchups.length === 0) return <p className="py-4 text-sm text-muted">집계할 경기가 없습니다.</p>;
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs text-muted">
        <tr>
          <th scope="col" className="py-1 font-normal">내 포메이션</th>
          <th scope="col" className="py-1 font-normal">상대</th>
          <th scope="col" className="py-1 text-right font-normal">전적</th>
          <th scope="col" className="py-1 text-right font-normal">승률</th>
          <th scope="col" className="py-1 text-right font-normal">우위</th>
        </tr>
      </thead>
      <tbody>
        <MoreRows
          colSpan={5}
          rows={matchups.slice(0, limit).map((row) => (
            <tr key={`${row.myFormation}|${row.oppFormation}`} className={`border-t border-line ${row.games < MIN_MATCHUP_GAMES ? "text-faint" : ""}`}>
              <td className="py-1.5">{row.myFormation}</td>
              <td className="py-1.5">{row.oppFormation}</td>
              <td className="py-1.5 text-right">{row.wins}승 {row.draws}무 {row.losses}패</td>
              <td className="py-1.5 text-right">{row.winRate.toFixed(0)}%</td>
              <td className={`py-1.5 text-right font-semibold ${row.games < MIN_MATCHUP_GAMES ? "" : row.advantage > 0 ? "text-win" : row.advantage < 0 ? "text-loss" : ""}`}>{signed(row.advantage)}</td>
            </tr>
          ))}
        />
      </tbody>
    </table>
  );
}
