import { formatStyle, MIN_STYLE_GAMES, MIN_STYLE_PEERS, rankText, STYLE_TAIL, type ManagerStyle } from "@/lib/manager-style";
import { Explain } from "./Explain";

/** 감독모드 진단 탭: 전술 설정이 만드는 경기 방식을 다른 감독모드 구단주와 비교한다. */
export function ManagerStyleDiagnosis({ style, games }: { style: ManagerStyle | null; games: number }) {
  const losing = style?.findings.filter((row) => row.losingSide) ?? [];
  return (
    <section className="panel space-y-3">
      <h2 className="panel-title">어떻게 경기하나 (감독모드 플레이 스타일)</h2>
      {!style ? (
        <p className="well p-3.5 text-sm text-muted">
          상세 기록이 있는 감독모드 경기가 {MIN_STYLE_GAMES}경기 이상이고 비교할 구단주가 {MIN_STYLE_PEERS}명 이상이면 진단합니다. 지금 내 경기는 {games}경기입니다.
        </p>
      ) : (
        <>
          <p className="text-sm text-fg-2">
            {losing.length === 0
              ? "승률이 낮았던 쪽으로 치우친 경기 방식이 없습니다."
              : `${losing.map((row) => row.label).join(", ")}이(가) 승률이 낮았던 쪽으로 치우쳐 있습니다. 분석 탭의 전술 권유를 확인하세요.`}
          </p>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th scope="col" className="py-1 font-normal">지표 (경기당)</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">나</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">중앙값</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">위치</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">이긴 쪽</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">판정</th>
              </tr>
            </thead>
            <tbody>
              {style.findings.map((row) => (
                <tr key={row.key} className="border-t border-line">
                  <td className="py-1.5">{row.label}</td>
                  <td className="py-1.5 pl-3 text-right font-semibold">{formatStyle(row.mine, row.unit)}</td>
                  <td className="py-1.5 pl-3 text-right text-fg-2">{formatStyle(row.median, row.unit)}</td>
                  <td className="py-1.5 pl-3 text-right text-fg-2">{rankText(row)}</td>
                  <td className="py-1.5 pl-3 text-right text-xs text-muted">{row.winDirection === 1 ? "높을수록" : "낮을수록"}</td>
                  <td className={`py-1.5 pl-3 text-right text-xs ${row.losingSide ? "font-semibold text-loss" : ""}`}>{row.losingSide ? "승률 낮은 쪽" : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <Explain>
        <p>감독모드는 AI가 선수를 움직이므로 구단주가 바꿀 수 있는 것은 스쿼드와 전술 설정입니다. 그래서 전술 설정이 만드는 팀의 경기 방식을 상세 기록이 {MIN_STYLE_GAMES}경기 이상인 다른 감독모드 구단주{style ? ` ${style.peers}명` : ""}과 비교합니다.</p>
        <p>지표는 수집한 감독모드 경기에서 검증해 골랐습니다. 같은 구단주의 경기를 둘로 나눠도 같은 경향이 나오고, 앞 절반의 값이 뒤 절반의 승률과 관계가 있었던 지표만 씁니다. 스루패스 비중이 높을수록, 짧은 패스·패스 시도·드리블 거리·점유율이 낮을수록 이후 승률이 높았습니다(상관 0.27~0.37). 슈팅 수나 태클 성공률은 같은 구단주 안에서도 경기마다 달라 쓰지 않습니다.</p>
        <p>이긴 쪽의 반대 끝 {Math.round(STYLE_TAIL * 100)}% 안에 들면 &apos;승률 낮은 쪽&apos;으로 판정합니다. 상관관계이고 인과를 검증한 값이 아닙니다. 스쿼드 전력도 함께 영향을 줄 수 있습니다.</p>
      </Explain>
    </section>
  );
}
