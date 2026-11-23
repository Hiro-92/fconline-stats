import { describe, expect, it } from "vitest";
import { explainRecommendation, NO_EVIDENCE_PENALTY, shrinkCardGap, rankByEvidence, worseSamePlayer, type ExplainInput, type RoleStatsLike } from "./recruit-explain";
import type { Candidate, LineupCard } from "./recommendation";

const abilities = (overrides: Record<string, number> = {}) => ({
  finishing: 110, positioning: 110, composure: 110, ballcontrol: 110, dribbling: 110, acceleration: 110, sprintspeed: 110,
  shotpower: 110, agility: 110, headingaccuracy: 110, reactions: 110, ...overrides,
});

function slot(overrides: Partial<LineupCard> = {}): LineupCard {
  return {
    spid: 101000001, name: "지금선수", season: null, salary: 30, mainPosition: 25, mainOvr: 120, nation: null, clubs: [], abilities: abilities(),
    positionOvr: { "25": 120 }, position: 25, grade: 8, known: true, traits: [], weakFoot: 4, skillMoves: 4, heightCm: 185, ...overrides,
  };
}

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return {
    spid: 202000002, name: "후보", season: null, salary: 31, mainPosition: 25, mainOvr: 122, nation: null, clubs: [], abilities: abilities(),
    positionOvr: { "25": 122 }, appearances: 0, avgRating: null, prices: {}, traits: [], weakFoot: 4, skillMoves: 4, heightCm: 185, ...overrides,
  };
}

function stats(spid: number, apps: number, overrides: Partial<RoleStatsLike> = {}): RoleStatsLike {
  return {
    spid, season: "시즌", apps, users: 10, teamGap: null, rating: 7.5, goals: 1, assists: 0.4, effectiveShots: 1.7, passRate: 85, mistakes: 9,
    dribbleRate: 75, dribbles: 9, defActions: 0.5, aerialRate: 40, aerials: 2, ...overrides,
  };
}

const base = stats(0, 4000);
// 설명은 게임 안 설명(인벤 툴팁) 그대로다. 라인 브레이커와 체이서에는 (AI) 표시가 없다.
const traits = {
  "라인 브레이커": { description: "오프 더 볼 움직임을 통해 상대 최종 수비 라인을 효과적으로 무너뜨릴 수 있습니다.", isAi: false },
  "체이서": { description: "역습하는 상대 선수를 더 빨리 추격합니다.", isAi: false },
  "플레이 메이커": { description: "(AI) 팀의 중심이 되어 경기를 조율합니다.", isAi: true },
  "개인 플레이 선호": { description: "(AI) 패스를 잘 안합니다.", isAi: true },
  "강철몸": { description: "부상을 잘 당하지 않습니다.", isAi: false },
};

function input(overrides: Partial<ExplainInput> = {}): ExplainInput {
  return { slot: slot(), candidate: candidate(), focus: null, styles: [], traits, stats: { cards: [], mine: null, base }, matchType: 50, ...overrides };
}

describe("영입 권유 설명", () => {
  it("역할에 중요한 능력치 상승을 추천 이유로 말한다", () => {
    const out = explainRecommendation(input({ candidate: candidate({ abilities: abilities({ composure: 117, ballcontrol: 115, agility: 111 }) }) }));
    expect(out.reasons[0]).toBe("이 자리에서 체감이 큰 능력치가 높습니다: 침착성 +7, 볼 컨트롤 +5");
  });

  it("진단 약점을 메우는 능력치를 먼저 말하고 같은 능력치를 두 번 말하지 않는다", () => {
    const out = explainRecommendation(input({
      focus: { label: "제공권", abilities: ["headingaccuracy", "jumping"] },
      candidate: candidate({ abilities: abilities({ headingaccuracy: 118, composure: 114 }) }),
    }));
    expect(out.reasons[0]).toBe("진단에서 부족했던 부분(제공권)을 메웁니다: 헤더 +8");
    expect(out.reasons[1]).toBe("이 자리에서 체감이 큰 능력치가 높습니다: 침착성 +4");
  });

  it("새로 생기는 움직임 특성을 게임 안 설명과 함께 말하고, 내 성향과 맞으면 덧붙인다", () => {
    const out = explainRecommendation(input({ candidate: candidate({ traits: ["강철몸", "플레이 메이커", "라인 브레이커"] }), styles: [{ key: "through", ratio: 1.3 }] }));
    // (AI) 표시가 없어도 침투 같은 움직임 특성은 이유가 된다. 둘 다 성향에 맞아 카드에 적힌 순서대로 낸다.
    expect(out.reasons).toEqual([
      "플레이 메이커: 팀의 중심이 되어 경기를 조율합니다. 내 스루패스 성향(평균의 1.3배)과 맞습니다.",
      "라인 브레이커: 오프 더 볼 움직임을 통해 상대 최종 수비 라인을 효과적으로 무너뜨릴 수 있습니다. 내 스루패스 성향(평균의 1.3배)과 맞습니다.",
    ]);
    // 움직임과 무관한 특성은 이유로 쓰지 않는다.
    expect(out.reasons.join(" ")).not.toContain("강철몸");
  });

  it("단점이 될 수 있는 특성은 이유가 아니라 감수할 점으로 낸다", () => {
    const out = explainRecommendation(input({ candidate: candidate({ traits: ["개인 플레이 선호"] }) }));
    expect(out.reasons.join(" ")).not.toContain("개인 플레이");
    expect(out.tradeoffs).toEqual(["주의할 특성: 개인 플레이 선호: 패스를 잘 안합니다."]);
  });

  it("실전 표본이 충분하면 같은 자리 평균보다 좋은 기록을 예상되는 변화로, 나쁜 기록을 감수할 점으로 낸다", () => {
    const card = stats(202000002, 48, { rating: 8.1, effectiveShots: 2.4, mistakes: 10.5 });
    const out = explainRecommendation(input({ stats: { cards: [card], mine: stats(101000001, 39, { effectiveShots: 2.18 }), base } }));
    // 팀 동료 대비 평점이 없는 기록이라 평점 문장은 내지 않는다.
    expect(out.changes).toEqual(["경기당 유효 슈팅 2.40회 · 같은 자리 평균 1.70회 (지금 내 기록 2.18회)"]);
    expect(out.tradeoffs).toContain("경기당 미스 10.50회 · 같은 자리 평균 9.00회 (지금 내 기록 9.00회)");
    expect(out.confidence).toEqual({ level: "mid", apps: 48, users: 10 });
  });

  it("실전 표본이 모자라면 실전 기록을 쓰지 않고 신뢰도를 낮게 둔다", () => {
    const out = explainRecommendation(input({ stats: { cards: [stats(202000002, 6, { rating: 9 })], mine: null, base } }));
    expect(out.changes).toEqual([]);
    expect(out.confidence).toEqual({ level: "low", apps: 6, users: 10 });
  });

  it("낮아지는 능력치, 약발, 개인기, 키, 잃는 AI 특성을 감수할 점으로 낸다", () => {
    const out = explainRecommendation(input({
      slot: slot({ traits: ["체이서"], heightCm: 190 }),
      candidate: candidate({ abilities: abilities({ acceleration: 106 }), weakFoot: 3, skillMoves: 3, heightCm: 180 }),
    }));
    expect(out.tradeoffs).toEqual(["지금 선수보다 낮은 능력치: 가속력 −4", "약발 4 → 3", "개인기 4성 → 3성"]);
  });

  it("같은 선수의 다른 시즌 카드 실전 기록을 많이 쓰인 순으로 낸다", () => {
    const cards = [stats(202000002, 20), stats(303000002, 12, { season: "B", rating: 7.2 }), stats(404000002, 30, { season: "A", rating: 7.9 }), stats(505000002, 5, { season: "C" }), stats(606000009, 50, { season: "다른 선수" })];
    expect(explainRecommendation(input({ stats: { cards, mine: null, base } })).seasons).toEqual([
      { season: "A", apps: 30, users: 10, rating: 7.9, current: false },
      { season: "B", apps: 12, users: 10, rating: 7.2, current: false },
    ]);
  });

  it("다른 이유가 없으면 OVR 상승을 이유로 말한다", () => {
    expect(explainRecommendation(input()).reasons).toEqual(["이 자리 OVR이 2 높아 전반적인 보강입니다."]);
  });
});

describe("같은 선수의 다른 시즌 카드", () => {
  // 지금 카드 101000001과 선수 코드(하위 6자리)가 같은 다른 시즌 카드
  const sibling = candidate({ spid: 202000001 });

  it("실전 평점이 지금 카드보다 높지 않으면 뺀다", () => {
    const cards = [stats(202000001, 36, { rating: 6.0 }), stats(101000001, 104, { rating: 6.95 })];
    expect(worseSamePlayer(slot(), sibling, { cards, mine: null, base })).toBe(true);
    expect(worseSamePlayer(slot(), sibling, { cards: [stats(202000001, 36, { rating: 6.95 }), cards[1]], mine: null, base })).toBe(true);
  });

  it("실전 평점이 더 높으면 남긴다", () => {
    const cards = [stats(202000001, 36, { rating: 7.2 }), stats(101000001, 104, { rating: 6.95 })];
    expect(worseSamePlayer(slot(), sibling, { cards, mine: null, base })).toBe(false);
  });

  it("다른 구단주 기록이 모자라면 내 기록과 비교한다", () => {
    const cards = [stats(202000001, 20, { rating: 6.5 }), stats(101000001, 3, { rating: 5.0 })];
    expect(worseSamePlayer(slot(), sibling, { cards, mine: stats(101000001, 40, { rating: 7.0 }), base })).toBe(true);
  });

  it("어느 쪽이든 10경기 미만이거나 다른 선수면 판단하지 않는다", () => {
    expect(worseSamePlayer(slot(), sibling, { cards: [stats(202000001, 9, { rating: 5.0 }), stats(101000001, 100, { rating: 7.0 })], mine: null, base })).toBe(false);
    expect(worseSamePlayer(slot(), sibling, { cards: [stats(202000001, 30, { rating: 5.0 })], mine: stats(101000001, 5, { rating: 7.0 }), base })).toBe(false);
    expect(worseSamePlayer(slot(), candidate(), { cards: [stats(202000002, 30, { rating: 5.0 }), stats(101000001, 100, { rating: 7.0 })], mine: null, base })).toBe(false);
  });
});

describe("구단주 실력 보정과 구단주 수", () => {
  it("평점은 팀 동료 대비 값으로 비교한다", () => {
    // 평점 그대로는 평균보다 0.5 높지만(잘하는 구단주의 팀), 팀 동료 대비로는 평균보다 0.3 낮다.
    const card = stats(202000002, 40, { rating: 7.5, teamGap: -0.2, users: 6 });
    const out = explainRecommendation(input({ stats: { cards: [card], mine: null, base: stats(0, 4000, { rating: 7.0, teamGap: 0.1, users: 900 }) } }));
    // 차이 −0.30을 40경기만큼 믿어 당기면 −0.21(공식경기 기준)이다.
    expect(out.tradeoffs).toContain("팀 동료보다 평점 −0.20 · 같은 자리 평균 +0.10 (출전 수로 보정한 차이 −0.21)");
    expect(out.changes.some((text) => text.includes("평점"))).toBe(false);
  });

  it("한 구단주의 기록뿐이면 실전 기록을 쓰지 않는다", () => {
    const card = stats(202000002, 80, { users: 1, passRate: 95, teamGap: 0.8 });
    const out = explainRecommendation(input({ stats: { cards: [card], mine: null, base: stats(0, 4000, { teamGap: 0 }) } }));
    expect(out.changes).toEqual([]);
    expect(out.confidence).toEqual({ level: "low", apps: 80, users: 1 });
  });

  it("신뢰도는 경기 수와 구단주 수를 함께 본다", () => {
    const level = (apps: number, users: number) => explainRecommendation(input({ stats: { cards: [stats(202000002, apps, { users })], mine: null, base } })).confidence.level;
    expect(level(60, 5)).toBe("high");
    expect(level(60, 4)).toBe("mid");
    expect(level(25, 3)).toBe("mid");
    expect(level(25, 2)).toBe("low");
  });

  it("평점 차이는 출전 수로 보정한 값이 0.15 이상일 때만 말한다", () => {
    const base0 = stats(0, 4000, { teamGap: 0, users: 900 });
    const says = (apps: number, teamGap: number, matchType = 50) => {
      const out = explainRecommendation(input({ matchType, stats: { cards: [stats(202000002, apps, { teamGap, users: 6 })], mine: null, base: base0 } }));
      return [...out.changes, ...out.tradeoffs].some((text) => text.startsWith("팀 동료보다 평점"));
    };
    // 원래 차이 +0.20이라도 12경기로는 +0.09까지 당겨져 말하지 않는다. 100경기면 +0.17로 말한다.
    expect(shrinkCardGap(0.2, 12, 50)).toBeCloseTo(0.081, 2);
    expect(says(12, 0.2)).toBe(false);
    expect(says(100, 0.2)).toBe(true);
    // 감독모드는 카드 사이 차이가 더 작아 같은 100경기·+0.20도 말하지 않는다.
    expect(says(100, 0.2, 52)).toBe(false);
    // 보정 기준이 없는 모드는 말하지 않는다.
    expect(shrinkCardGap(0.5, 100, 99)).toBe(0);
  });

  it("팀 동료 대비 값이 없으면 평점 그대로 비교한 문장을 내지 않는다", () => {
    const out = explainRecommendation(input({ stats: { cards: [stats(202000002, 200, { rating: 8.5, teamGap: null, users: 6 })], mine: null, base: stats(0, 4000, { rating: 7.0, teamGap: null }) } }));
    expect([...out.changes, ...out.tradeoffs].some((text) => text.includes("평점"))).toBe(false);
  });

  it("다른 시즌 카드 비교도 팀 동료 대비 평점을 쓴다", () => {
    const sibling = candidate({ spid: 202000001 });
    // 평점은 후보가 높지만 팀 동료 대비로는 지금 카드가 낫다.
    const cards = [stats(202000001, 30, { rating: 7.3, teamGap: -0.1 }), stats(101000001, 60, { rating: 7.0, teamGap: 0.2 })];
    expect(worseSamePlayer(slot(), sibling, { cards, mine: null, base })).toBe(true);
    // 후보 기록이 한 구단주 것뿐이면 판단하지 않는다.
    expect(worseSamePlayer(slot(), sibling, { cards: [{ ...cards[0], users: 1 }, cards[1]], mine: null, base })).toBe(false);
  });
});

describe("실전 근거로 다시 줄 세우기", () => {
  const rec = (spid: number, score: number) => ({ candidate: candidate({ spid }), score });

  it("실전 기록이 없는 후보는 감점해, 점수 차가 감점보다 작으면 검증된 후보가 앞선다", () => {
    const evidence = { cards: [stats(303000003, 30)], mine: null, base };
    const ranked = rankByEvidence(slot(), [rec(202000002, 5), rec(303000003, 3)], evidence, 3);
    expect(ranked.map((row) => row.candidate.spid)).toEqual([303000003, 202000002]);
  });

  it("점수 차가 감점보다 크면 기록이 없어도 앞선다", () => {
    const evidence = { cards: [stats(303000003, 30)], mine: null, base };
    const ranked = rankByEvidence(slot(), [rec(202000002, 3 + NO_EVIDENCE_PENALTY + 1), rec(303000003, 3)], evidence, 3);
    expect(ranked.map((row) => row.candidate.spid)).toEqual([202000002, 303000003]);
  });

  it("한 구단주의 기록이나 10경기 미만 기록은 근거로 치지 않고, 같은 점수면 원래 순서를 지킨다", () => {
    const evidence = { cards: [stats(202000002, 40, { users: 1 }), stats(303000003, 9)], mine: null, base };
    const ranked = rankByEvidence(slot(), [rec(202000002, 4), rec(303000003, 4), rec(404000004, 1)], evidence, 2);
    expect(ranked.map((row) => row.candidate.spid)).toEqual([202000002, 303000003]);
  });

  it("지금 카드보다 못한 같은 선수 다른 시즌 카드는 뺀다", () => {
    const evidence = { cards: [stats(202000001, 30, { rating: 6.0 }), stats(101000001, 100, { rating: 7.0 })], mine: null, base };
    expect(rankByEvidence(slot(), [rec(202000001, 9), rec(303000003, 1)], evidence, 3).map((row) => row.candidate.spid)).toEqual([303000003]);
  });
});
