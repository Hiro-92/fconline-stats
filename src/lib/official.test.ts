import { describe, expect, it } from "vitest";
import { classifyLoss, decisivePowerGap, summarizeLosses, type Baselines, type MatchRow, type PowerGapBucket } from "./loss-factors";
import { activeTeamColors, colorChanges, keepsTeamColor, positionFamily, recommendForSlot, strongStyles, type Candidate, type LineupCard, type TeamColorRule } from "./recommendation";

// 전력 차 2~5 구간은 강한 팀이 무승부 뺀 경기의 55%만 이겨 승패를 가르지 않고, 5 이상은 75%를 이긴다.
const gaps: PowerGapBucket[] = [
  { label: "2 미만", min: 0, max: 2, games: 100, wins: 40, losses: 40 },
  { label: "2~5", min: 2, max: 5, games: 100, wins: 44, losses: 36 },
  { label: "5 이상", min: 5, max: null, games: 100, wins: 60, losses: 20 },
];
const base: Baselines = { games: 100, effectiveSd: 2, shotsSd: 3, passRateSd: 5, tackleRateSd: 10, powerGames: 100, powerSd: 4, gaps };

function row(overrides: Partial<MatchRow> = {}): MatchRow {
  return {
    matchId: "m", matchDate: "2026-11-01 00:00:00", opponent: "상대", result: "LOSE", formation: "4-2-3-1",
    goals: 1, conceded: 2, shots: 8, effectiveShots: 4, passRate: 85, tackleRate: 50, redCards: 0,
    oppShots: 8, oppEffectiveShots: 4, oppPassRate: 85, oppTackleRate: 50, oppRedCards: 0,
    power: 120, oppPower: 120, squadValue: null, oppSquadValue: null, salaryTotal: null, oppSalaryTotal: null,
    ...overrides,
  };
}

describe("패인 판정", () => {
  it("평소 차이보다 크게 벌어진 항목만 심한 순으로 낸다", () => {
    const factors = classifyLoss(row({ passRate: 75, oppPassRate: 85, effectiveShots: 3, oppEffectiveShots: 4, goals: 0, conceded: 1 }), base);
    // 패스 차이 10 / 표준편차 5 = 2배. 유효 슈팅 차이 1 / 2 = 0.5배는 평소 범위라 빠진다.
    expect(factors.map((factor) => factor.key)).toEqual(["pass"]);
    expect(factors[0].severity).toBe(2);
  });

  it("상대 전력이 높고 그 전력 차 구간에서 강한 팀이 실제로 많이 이겼으면 전력 열세를 낸다", () => {
    const factors = classifyLoss(row({ power: 110, oppPower: 120 }), base);
    expect(factors[0]).toMatchObject({ key: "power", severity: 2.5 });
    expect(factors[0].detail).toContain("110.0 : 120.0");
    expect(factors[0].detail).toContain("전력 차 5 이상 경기에서 강한 팀 승 75%");
  });

  it("전력 차가 승패를 가르지 않은 구간이면 표준편차로 크게 벌어져도 전력 열세를 내지 않는다", () => {
    // 차이 4 / 표준편차 4 = 1배지만 2~5 구간은 강한 팀 승 55%다.
    expect(classifyLoss(row({ power: 116, oppPower: 120 }), base).map((factor) => factor.key)).not.toContain("power");
    // 경기 수가 모자란 구간도 믿지 않는다.
    const thin = gaps.map((gap) => ({ ...gap, games: gap.min === 5 ? 20 : gap.games }));
    expect(classifyLoss(row({ power: 110, oppPower: 120 }), { ...base, gaps: thin }).map((factor) => factor.key)).not.toContain("power");
    // 내가 더 강했으면 내지 않는다.
    expect(decisivePowerGap({ power: 120, oppPower: 110 }, gaps)).toBeNull();
    expect(classifyLoss(row({ power: 110, oppPower: 120 }), { ...base, gaps: undefined }).map((factor) => factor.key)).not.toContain("power");
  });

  it("전력을 모르면 전력 항목을 내지 않는다", () => {
    expect(classifyLoss(row({ power: null, oppPower: null }), base).map((factor) => factor.key)).not.toContain("power");
    expect(classifyLoss(row({ power: 100, oppPower: 120 }), { ...base, powerGames: 5 }).map((factor) => factor.key)).not.toContain("power");
  });

  it("기회가 밀리지 않았는데 졌으면 결정력을 낸다", () => {
    const keys = classifyLoss(row({ effectiveShots: 5, oppEffectiveShots: 3, goals: 0, conceded: 1 }), base).map((factor) => factor.key);
    expect(keys).toContain("finishing");
  });

  it("퇴장은 가장 먼저 낸다", () => {
    const factors = classifyLoss(row({ redCards: 1, oppRedCards: 0, passRate: 80, oppPassRate: 85 }), base);
    expect(factors[0].key).toBe("red");
  });

  it("허용한 유효 슈팅이 대부분 실점이면 낸다", () => {
    expect(classifyLoss(row({ goals: 0, conceded: 3, effectiveShots: 2, oppEffectiveShots: 3 }), base).map((factor) => factor.key)).toContain("defense");
  });

  it("기준 표본이 모자라면 판정하지 않는다", () => {
    expect(classifyLoss(row({ passRate: 50 }), { ...base, games: 10 })).toEqual([]);
  });

  it("반복되는 패인을 많은 순으로 세고 승리 경기는 뺀다", () => {
    // 유효 슈팅이 1개 밀린 경기다. 평소 범위라 공격 기회 부족으로 세지 않고, 밀렸으므로 결정력 부족도 아니다.
    const lost = { effectiveShots: 3 };
    const summary = summarizeLosses([
      row({ ...lost, passRate: 70 }),
      row({ ...lost, passRate: 70, power: 100 }),
      row({ ...lost, result: "WIN", passRate: 70 }),
      row(lost),
    ], base);
    expect(summary.losses).toBe(3);
    expect(summary.classified).toBe(2);
    expect(summary.factors.map((factor) => [factor.key, factor.count])).toEqual([["pass", 2], ["power", 1]]);
  });
});

function card(spid: number, overrides: Partial<LineupCard> = {}): LineupCard {
  return { spid, name: `선수${spid}`, season: null, salary: 20, mainPosition: 25, mainOvr: 100, nation: "대한민국", clubs: [], abilities: {}, positionOvr: {}, position: 25, grade: 8, known: true, ...overrides };
}

function candidate(spid: number, overrides: Partial<Candidate> = {}): Candidate {
  return { spid, name: `후보${spid}`, season: null, salary: 20, mainPosition: 25, mainOvr: 110, nation: "브라질", clubs: [], abilities: {}, positionOvr: {}, appearances: 0, avgRating: null, prices: {}, ...overrides };
}

const rules: TeamColorRule[] = [
  { id: 1, name: "첼시", type: 11, level: 1, requiredCount: 3, effects: ["전체 능력치 +1"] },
  { id: 1, name: "첼시", type: 11, level: 2, requiredCount: 5, effects: ["전체 능력치 +3"] },
  { id: 2, name: "대한민국", type: 12, level: 1, requiredCount: 2, effects: ["전체 능력치 +1"] },
];

describe("팀컬러", () => {
  const chelsea = (spid: number) => card(spid, { clubs: ["첼시"], nation: "잉글랜드" });

  it("달성한 최고 단계를 찾고 단계가 높은 순이다", () => {
    const lineup = [chelsea(1), chelsea(2), chelsea(3), chelsea(4), chelsea(5), card(6), card(7)];
    expect(activeTeamColors(lineup, rules).map((color) => [color.name, color.level, color.count])).toEqual([["첼시", 2, 5], ["대한민국", 1, 2]]);
  });

  it("필요 인원에 못 미치면 활성화하지 않는다", () => {
    expect(activeTeamColors([chelsea(1), chelsea(2)], rules)).toEqual([]);
  });

  it("교체 후 인원이 필요 인원 이상이면 유지된다", () => {
    const lineup = [chelsea(1), chelsea(2), chelsea(3), chelsea(4)];
    const [color] = activeTeamColors(lineup, rules);
    expect(keepsTeamColor(lineup, lineup[0], candidate(9), color)).toBe(true); // 4명 → 3명, 1단계 필요 3명
    expect(keepsTeamColor(lineup.slice(0, 3), lineup[0], candidate(9), color)).toBe(false);
    expect(keepsTeamColor(lineup.slice(0, 3), lineup[0], candidate(9, { clubs: ["첼시"] }), color)).toBe(true);
    expect(keepsTeamColor(lineup, lineup[0], candidate(9), null)).toBe(true);
  });

  it("교체 전후의 팀컬러 단계 변화를 떨어진 것과 오른 것으로 나눈다", () => {
    const before = activeTeamColors([chelsea(1), chelsea(2), chelsea(3), chelsea(4), chelsea(5), card(6)], rules); // 첼시 2단계
    const after = activeTeamColors([chelsea(1), chelsea(2), chelsea(3), card(6), card(7)], rules); // 첼시 1단계, 대한민국 1단계
    expect(colorChanges(before, after)).toEqual({
      lost: [{ id: before[0].id, name: "첼시", from: 2, to: 1 }],
      gained: [{ id: after.find((color) => color.name === "대한민국")!.id, name: "대한민국", from: 0, to: 1 }],
    });
    expect(colorChanges(before, before)).toEqual({ lost: [], gained: [] });
    expect(colorChanges(before, []).lost).toEqual([{ id: before[0].id, name: "첼시", from: 2, to: 0 }]);
  });
});

describe("추천", () => {
  const lineup = [card(1, { salary: 30, abilities: { vision: 80, shortpassing: 80, acceleration: 80, reactions: 80 } }), ...Array.from({ length: 10 }, (_, i) => card(i + 2, { position: 3, mainPosition: 3, salary: 28 }))];
  // 합계 30 + 280 = 310
  const input = { slot: lineup[0], lineup, salaryCap: 315, color: null, styles: [], minAppearances: 5 };

  it("급여 한도를 넘는 후보를 빼고 몇 명을 뺐는지 알려 준다", () => {
    const out = recommendForSlot({ ...input, candidates: [candidate(100, { salary: 35 }), candidate(101, { salary: 36 })] });
    expect(out.salaryTotal).toBe(310);
    expect(out.recommendations.map((row) => row.candidate.spid)).toEqual([100]); // 310 - 30 + 35 = 315
    expect(out.recommendations[0].salaryAfter).toBe(315);
    expect(out.excludedBySalary).toBe(1);
  });

  it("한도를 바꾸면 결과가 바뀐다", () => {
    const out = recommendForSlot({ ...input, salaryCap: 320, candidates: [candidate(101, { salary: 36 })] });
    expect(out.recommendations.map((row) => row.candidate.spid)).toEqual([101]);
  });

  it("팀컬러가 깨지는 후보를 뺀다", () => {
    const chelseaLineup = [card(1, { clubs: ["첼시"], salary: 20 }), card(2, { clubs: ["첼시"], salary: 20 }), card(3, { clubs: ["첼시"], salary: 20 })];
    const [color] = activeTeamColors(chelseaLineup, rules);
    const out = recommendForSlot({ ...input, slot: chelseaLineup[0], lineup: chelseaLineup, color, candidates: [candidate(100), candidate(101, { clubs: ["첼시"] })] });
    expect(out.recommendations.map((row) => row.candidate.spid)).toEqual([101]);
    expect(out.excludedByColor).toBe(1);
  });

  it("같은 역할 자리의 선수만 후보로 삼는다", () => {
    expect(positionFamily(25)).toContain(24);
    expect(positionFamily(25)).not.toContain(3);
    const out = recommendForSlot({ ...input, candidates: [candidate(100, { mainPosition: 3 }), candidate(101, { mainPosition: 24 })] });
    expect(out.recommendations.map((row) => row.candidate.spid)).toEqual([101]);
  });

  it("이미 쓰는 선수와 같은 선수의 다른 시즌 카드는 추천하지 않는다", () => {
    // 하위 6자리가 같으면 같은 선수다.
    const out = recommendForSlot({ ...input, lineup: [card(1, { salary: 20 }), card(800000002, { salary: 20 })], candidates: [candidate(800000002), candidate(900000002), candidate(103)] });
    expect(out.recommendations.map((row) => row.candidate.spid)).toEqual([103]);
  });

  it("플레이 성향에 맞는 후보를 앞에 둔다", () => {
    const styles = [{ key: "through" as const, ratio: 1.5 }];
    const runner = (value: number) => ({ acceleration: value, sprintspeed: value, positioning: value });
    const slot = { ...lineup[0], abilities: runner(80) };
    const fast = candidate(100, { mainOvr: 100, abilities: runner(100) });
    const other = candidate(101, { mainOvr: 102, abilities: runner(70) });
    const out = recommendForSlot({ ...input, slot, lineup: [slot, ...lineup.slice(1)], styles, candidates: [other, fast] });
    expect(out.recommendations[0].candidate.spid).toBe(100);
    expect(out.recommendations[0].reasons).toContain("스루패스 관련 능력치 +20");
  });

  it("자리에 맞지 않는 성향은 반영하지 않는다", () => {
    const styles = [{ key: "tackle" as const, ratio: 2 }];
    const tackler = { standingtackle: 120, slidingtackle: 120, marking: 120, interceptions: 120, aggression: 120 };
    const plain = { standingtackle: 30, slidingtackle: 30, marking: 30, interceptions: 30, aggression: 30 };
    const striker = { ...lineup[0], abilities: plain };
    const out = recommendForSlot({ ...input, slot: striker, lineup: [striker, ...lineup.slice(1)], styles, candidates: [candidate(100, { mainOvr: 100, abilities: tackler })] });
    expect(out.recommendations).toEqual([]);
  });

  it("성향이 맞아도 OVR이 크게 낮으면 추천하지 않는다", () => {
    const styles = [{ key: "through" as const, ratio: 2 }];
    const fast = { acceleration: 120, sprintspeed: 120, positioning: 120 };
    const out = recommendForSlot({ ...input, styles, candidates: [candidate(100, { mainOvr: 97, abilities: fast }), candidate(101, { mainOvr: 98, abilities: fast })] });
    // 내 OVR은 100이다. 2 낮은 후보까지만 허용하므로 3 낮은 후보(100번)는 빠진다.
    expect(out.recommendations.map((row) => row.candidate.spid)).toEqual([101]);
  });

  it("주 포지션 OVR이 아니라 뛸 자리의 OVR로 비교한다", () => {
    // 후보의 주 포지션 OVR은 110이지만 ST 자리에서는 95라 내 선수(100)보다 낮다.
    const out = recommendForSlot({ ...input, candidates: [candidate(100, { mainPosition: 24, positionOvr: { 25: 95 } }), candidate(101, { mainPosition: 24, mainOvr: 104, positionOvr: { 25: 104 } })] });
    expect(out.recommendations.map((row) => [row.candidate.spid, row.ovrGain])).toEqual([[101, 4]]);
  });

  it("OVR도 성향도 나아지지 않으면 추천하지 않는다", () => {
    const out = recommendForSlot({ ...input, candidates: [candidate(100, { mainOvr: 90 })] });
    expect(out.recommendations).toEqual([]);
  });

  it("내 카드와 같은 강화 단계의 시세를 보여 준다", () => {
    const out = recommendForSlot({ ...input, candidates: [candidate(100, { prices: { 8: 5000000, 9: 9000000 } })] });
    expect(out.recommendations[0].priceAtGrade).toBe(5000000);
  });

  it("급여를 모르는 선수가 있으면 한도로 거르지 않고 합계를 null로 둔다", () => {
    const out = recommendForSlot({ ...input, lineup: [lineup[0], card(2, { salary: null })], candidates: [candidate(100, { salary: 99 })] });
    expect(out.salaryTotal).toBeNull();
    expect(out.recommendations).toHaveLength(1);
  });

  it("진단 약점 능력치가 높은 후보를 앞에 두고 이유에 적는다", () => {
    const focus = { label: "제공권", abilities: ["headingaccuracy", "jumping", "strength"] };
    const air = (value: number) => ({ headingaccuracy: value, jumping: value, strength: value });
    const slot = { ...lineup[0], abilities: air(70) };
    const tall = candidate(100, { mainOvr: 101, abilities: air(90) }); // OVR +1, 제공권 +20 → 1 + 20 × 0.5 = 11
    const plain = candidate(101, { mainOvr: 104, abilities: air(70) }); // OVR +4
    const out = recommendForSlot({ ...input, slot, lineup: [slot, ...lineup.slice(1)], focus, candidates: [plain, tall] });
    expect(out.recommendations.map((row) => row.candidate.spid)).toEqual([100, 101]);
    expect(out.recommendations[0].reasons).toEqual(["이 자리 OVR +1", "제공권 능력치 +20"]);
    // OVR이 같아도 약점 능력치가 나아지면 후보가 된다.
    const same = recommendForSlot({ ...input, slot, lineup: [slot, ...lineup.slice(1)], focus, candidates: [candidate(102, { mainOvr: 100, abilities: air(80) })] });
    expect(same.recommendations).toHaveLength(1);
    expect(recommendForSlot({ ...input, slot, lineup: [slot, ...lineup.slice(1)], candidates: [candidate(102, { mainOvr: 100, abilities: air(80) })] }).recommendations).toEqual([]);
  });

  it("평균보다 많이 쓰는 성향만 고른다", () => {
    expect(strongStyles({ games: 10, ratios: { through: 1.5, long: 1.0, dribble: 1.2 } }).map((style) => style.key)).toEqual(["through", "dribble"]);
  });
});
