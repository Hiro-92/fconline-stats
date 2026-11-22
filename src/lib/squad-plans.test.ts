import { describe, expect, it } from "vitest";
import type { Card, TeamColorRule } from "./recommendation";
import { buildColorIndex, makeSwapScorer, teamOvrWithColors } from "./squad-plans";

const card = (spid: number, clubs: string[], nation: string | null): Card => ({
  spid, name: `선수${spid}`, season: null, salary: 20, mainPosition: 25, mainOvr: 100, nation, clubs, abilities: {}, positionOvr: {},
});

// 단계가 빠진 팀컬러(스페인 3단계 없음)와 개별 능력치 효과도 섞는다.
const rules: TeamColorRule[] = [
  { id: 1, name: "첼시", type: 11, level: 1, requiredCount: 3, effects: ["전체 능력치 +1"] },
  { id: 1, name: "첼시", type: 11, level: 2, requiredCount: 5, effects: ["전체 능력치 +3", "태클 +2"] },
  { id: 2, name: "스페인", type: 12, level: 1, requiredCount: 3, effects: ["전체 능력치 +1"] },
  { id: 2, name: "스페인", type: 12, level: 2, requiredCount: 4, effects: ["전체 능력치 +2"] },
  { id: 2, name: "스페인", type: 12, level: 4, requiredCount: 6, effects: ["전체 능력치 +4"] },
  { id: 3, name: "리버풀", type: 11, level: 1, requiredCount: 2, effects: ["전체 능력치 +2"] },
];

describe("한 자리 교체 채점기", () => {
  it("모든 후보에서 teamOvrWithColors와 같은 팀 OVR을 낸다", () => {
    const others = [
      { final: 120, card: card(1, ["첼시"], "스페인") },
      { final: 118, card: card(2, ["첼시", "리버풀"], "스페인") },
      { final: null, card: card(3, ["첼시"], "잉글랜드") }, // OVR 미상은 평균에서 빠지지만 팀컬러 인원에는 든다
      { final: 115, card: card(4, ["리버풀"], "스페인") },
      { final: 117, card: undefined }, // 소속 정보 없음
      { final: 119, card: card(6, ["첼시"], "스페인") },
    ];
    const candidates = [
      { final: 130, card: card(10, ["첼시"], "스페인") },
      { final: 125, card: card(11, ["리버풀"], "프랑스") },
      { final: 140, card: card(12, [], null) },
      { final: null, card: card(13, ["첼시", "리버풀"], "스페인") },
      { final: 128, card: undefined },
    ];
    const score = makeSwapScorer(others, buildColorIndex(rules));
    for (const candidate of candidates) {
      expect(score(candidate.final, candidate.card)).toBe(teamOvrWithColors([...others, candidate], rules));
    }
  });
});
