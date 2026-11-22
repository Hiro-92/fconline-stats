// 구간 메타 집계를 손으로 계산한 값과 비교한다.
import { describe, expect, it } from "vitest";
import { summarizeMeta } from "./meta";
import type { Card, TeamColorRule } from "./recommendation";

const card = (spid: number, clubs: string[], nation: string | null = null): Card => ({
  spid, name: null, season: null, salary: null, mainPosition: null, mainOvr: null, nation, clubs, abilities: {}, positionOvr: {},
});

const rules: TeamColorRule[] = [
  { id: 1, name: "첼시", type: 11, level: 1, requiredCount: 2, effects: [] },
  { id: 1, name: "첼시", type: 11, level: 2, requiredCount: 3, effects: [] },
  { id: 2, name: "잉글랜드", type: 12, level: 1, requiredCount: 2, effects: [] },
];

// 1~3: 첼시·잉글랜드, 4: 첼시, 5~6: 소속 없음, 7: 정보 없음
const cards = new Map([
  [1, card(1, ["첼시"], "잉글랜드")], [2, card(2, ["첼시"], "잉글랜드")], [3, card(3, ["첼시"])],
  [4, card(4, ["첼시"])], [5, card(5, [])], [6, card(6, [])],
]);

const side = (result: string, spids: number[], power: number | null = 120, value: number | null = null) => ({
  // 전력은 선발 9명 이상의 OVR을 알 때만 쓴다. 이 시험에서는 전력이 있는 팀을 11명 모두 아는 팀으로 둔다.
  result, power, ovrKnown: power === null ? 0 : 11, value, valueKnown: value === null ? 0 : spids.length, spids,
});

describe("summarizeMeta", () => {
  const meta = summarizeMeta(
    [
      side("WIN", [1, 2, 3], 130, 300), // 첼시 2단계, 잉글랜드 1단계
      side("LOSE", [1, 4, 5], 110), // 첼시 1단계
      side("DRAW", [5, 6, 7], null), // 팀컬러 없음, 7번은 정보 없음
    ],
    cards,
    rules,
  );

  it("팀컬러별 사용 팀 수, 비율, 평균 단계, 무승부를 뺀 승률을 낸다", () => {
    expect(meta.teamColors.map((color) => [color.name, color.sides, Number(color.share.toFixed(1)), color.averageLevel, color.winRate])).toEqual([
      ["첼시", 2, 66.7, 1.5, 50],
      ["잉글랜드", 1, 33.3, 1, 100],
    ]);
  });

  it("팀컬러 없는 팀, 카드 정보 비율, 전력·구단가치 평균을 아는 팀만으로 낸다", () => {
    expect(meta).toMatchObject({ sides: 3, noColorSides: 1, powerSides: 2, averagePower: 120, valueSides: 1, averageValue: 300 });
    expect(meta.cardCoverage).toBeCloseTo((100 * 8) / 9);
  });

  it("팀이 없으면 비율을 0으로 둔다", () => {
    expect(summarizeMeta([], cards, rules)).toMatchObject({ sides: 0, cardCoverage: 0, averagePower: null, averageValue: null, teamColors: [] });
  });
});
