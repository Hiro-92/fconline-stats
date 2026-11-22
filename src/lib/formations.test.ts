import { describe, expect, it } from "vitest";
import { FORMATIONS, minCostAssignment, placeFormation, type PlacementPlayer } from "./formations";

describe("포메이션 프리셋", () => {
  it("모두 골키퍼 포함 11자리이고 줄 인원이 이름과 맞는다", () => {
    for (const formation of FORMATIONS) {
      expect(formation.positions).toHaveLength(11);
      expect(new Set(formation.positions).size).toBe(11);
      expect(formation.positions).toContain(0);
      const outfield = formation.name.split("-").map(Number).reduce((sum, count) => sum + count, 0);
      expect(outfield).toBe(10);
    }
  });
});

describe("최소 비용 배정", () => {
  it("합이 가장 작은 배정을 찾는다", () => {
    expect(minCostAssignment([[4, 1, 3], [2, 0, 5], [3, 2, 2]])).toEqual([1, 0, 2]);
  });
});

describe("자동 배치", () => {
  const player = (slot: number, ovr: Record<number, number>, lockedTo: number | null = null): PlacementPlayer => ({
    slot,
    position: slot,
    ovrAt: (position) => ovr[position] ?? null,
    lockedTo,
  });

  it("자리별 OVR 합이 큰 쪽으로 옮기고 골키퍼는 그대로 둔다", () => {
    // 25(ST)에서 뛰던 선수는 RW가 더 높고, 23(RW)에서 뛰던 선수는 ST가 더 높다.
    const players = [player(0, { 0: 90 }), player(25, { 23: 120, 25: 100 }), player(23, { 23: 95, 25: 110 })];
    expect(placeFormation(players, [0, 23, 25])).toEqual([[0, 0], [25, 23], [23, 25]]);
  });

  it("바꿔 넣은 선수는 같은 역할군 자리에만 둔다", () => {
    const players = [player(0, { 0: 90 }), player(25, { 3: 150, 25: 100 }, 25), player(3, { 3: 90, 25: 80 })];
    expect(placeFormation(players, [0, 3, 25])).toEqual([[0, 0], [25, 25], [3, 3]]);
  });

  it("둘 곳이 없으면 null", () => {
    const players = [player(0, { 0: 90 }), player(25, {}, 25), player(24, {}, 24)];
    expect(placeFormation(players, [0, 3, 25])).toBeNull();
  });
});
