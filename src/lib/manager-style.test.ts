import { describe, expect, it } from "vitest";
import { judgeManagerStyle, managerStyleAdvice, MIN_STYLE_PEERS, rankText, type ManagerStyleRow } from "./manager-style";

/** i번째 다른 구단주: 모든 값이 i에 비례한다(0..n-1) */
function peers(n: number): ManagerStyleRow[] {
  return Array.from({ length: n }, (_, i) => ({
    userId: `p${i}`,
    games: 20,
    values: { throughShare: i, shortShare: i, passTry: 100 + i, possession: 40 + i * 0.5, dribbleDistance: 1000 + i * 10 },
  }));
}

const me = (values: Partial<ManagerStyleRow["values"]>, games = 20): ManagerStyleRow => ({
  userId: "me",
  games,
  values: { throughShare: 20, shortShare: 20, passTry: 120, possession: 50, dribbleDistance: 1200, ...values },
});

describe("감독모드 플레이 스타일 판정", () => {
  it("경기나 비교할 구단주가 모자라면 판정하지 않는다", () => {
    expect(judgeManagerStyle("me", [me({}, 9), ...peers(40)])).toBeNull();
    expect(judgeManagerStyle("me", [me({}), ...peers(MIN_STYLE_PEERS - 1)])).toBeNull();
    expect(judgeManagerStyle("nobody", peers(40))).toBeNull();
  });

  it("이긴 쪽의 반대 끝 25% 안에 들면 승률 낮은 쪽이다", () => {
    // 다른 구단주 40명(0~39). 스루패스 5는 하위 12.5%(높을수록 이김 → 낮은 쪽), 짧은 패스 35는 상위 12.5%(낮을수록 이김 → 높은 쪽).
    const style = judgeManagerStyle("me", [me({ throughShare: 5, shortShare: 35 }), ...peers(40)])!;
    const row = (key: string) => style.findings.find((finding) => finding.key === key)!;
    expect(style.peers).toBe(40);
    expect(row("throughShare")).toMatchObject({ mine: 5, below: 0.125, losingSide: true });
    expect(row("shortShare")).toMatchObject({ below: 0.875, losingSide: true });
    // 가운데(20)는 판정하지 않는다.
    expect(row("passTry").losingSide).toBe(false);
    expect(rankText(row("throughShare"))).toBe("하위 13%");
    expect(rankText(row("shortShare"))).toBe("상위 13%");
  });

  it("승률 낮은 쪽 지표에 맞춰 찬스 메이킹·빌드업 플레이를 권하고, 없으면 권하지 않는다", () => {
    const style = judgeManagerStyle("me", [me({ throughShare: 5, shortShare: 35, possession: 59 }), ...peers(40)]);
    const advice = managerStyleAdvice(style);
    expect(advice.map((row) => [row.menu, row.change, row.source])).toEqual([
      ["찬스 메이킹", "앞 공간 침투", "style"],
      ["빌드업 플레이", "빠른 빌드업", "style"],
    ]);
    expect(advice[1].why).toContain("짧은 패스 비중 상위 13%");
    expect(advice[1].why).toContain("점유율 상위");
    expect(managerStyleAdvice(judgeManagerStyle("me", [me({}), ...peers(40)]))).toEqual([]);
    expect(managerStyleAdvice(null)).toEqual([]);
  });
});
