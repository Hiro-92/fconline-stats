import { MoreRows } from "./Disclosure";
import { Explain } from "./Explain";
import type { WinCondition, WinConditionStat } from "@/lib/analytics";

const LABELS: Record<WinConditionStat, string> = {
  effectiveShots: "유효 슈팅이 더 많을 때",
  shots: "슈팅이 더 많을 때",
  shotAccuracy: "슈팅 정확도가 더 높을 때",
  possession: "점유율이 더 높을 때",
  passRate: "패스 성공률이 더 높을 때",
  passTry: "패스 시도가 더 많을 때",
  tackleTry: "태클 시도가 더 많을 때",
  tackleRate: "태클 성공률이 더 높을 때",
  fewerFouls: "파울이 더 적을 때",
};

const MIN_GAMES = 30;

/** 같은 경기의 두 팀을 비교한 승리 조건. 표본이 적으면 표시하지 않는다. */
export function WinConditions({ conditions, modeLabel, scopeLabel, bare = false }: { conditions: WinCondition[]; modeLabel: string; scopeLabel: string; /** 다른 패널 안에 접어 넣을 때 제목과 테두리를 뺀다. */ bare?: boolean }) {
  const shown = conditions.filter((row) => row.games >= MIN_GAMES);

  return (
    <section className={bare ? "" : "panel"}>
      {!bare && (
        <>
          <h2 className="panel-title mb-3">{modeLabel} 승리 조건</h2>
        </>
      )}
      {shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">지표별로 {MIN_GAMES}경기 이상이 모여야 표시합니다. 경기가 더 쌓이면 나타납니다.</p>
      ) : (
        <>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th scope="col" className="py-1 font-normal">조건</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">승률</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">패율</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">경기</th>
              </tr>
            </thead>
            <tbody>
              <MoreRows colSpan={4} initial={3} rows={shown.map((row) => (
                <tr key={row.stat} className="border-t border-line">
                  <td className="py-1.5">{LABELS[row.stat]}</td>
                  <td className="py-1.5 pl-3 text-right font-semibold">{row.winRate.toFixed(1)}%</td>
                  <td className="py-1.5 pl-3 text-right text-fg-2">{((100 * row.leaderLosses) / row.games).toFixed(1)}%</td>
                  <td className="py-1.5 pl-3 text-right text-muted">{row.games.toLocaleString()}</td>
                </tr>
              ))} />
            </tbody>
          </table>
          <Explain className="mt-2">
            <p>같은 경기의 두 팀을 비교해, 그 지표에서 앞선 쪽이 얼마나 이겼는지 봅니다. 효과가 큰 순입니다.</p>
            <p>상관관계입니다. 앞서가는 팀이 수비로 돌아서면 슈팅이나 점유율이 줄어들 수 있어, 원인과 결과가 바뀌어 보일 수 있습니다. 집계 범위: {scopeLabel}.</p>
          </Explain>
        </>
      )}
    </section>
  );
}
