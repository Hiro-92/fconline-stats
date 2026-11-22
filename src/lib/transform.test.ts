import { describe, expect, it } from "vitest";
import { decodeGoalTime, deriveFormation, normalizeMatch, type RawMatch } from "./transform";

const P = 2 ** 24;

describe("decodeGoalTime (넥슨 공지 2023-12-04)", () => {
  it.each([
    [0, 0, "FIRST_HALF"],
    [P - 1, P - 1, "FIRST_HALF"],
    [P, 2700, "SECOND_HALF"],
    [2 * P - 1, 2700 + P - 1, "SECOND_HALF"],
    [2 * P, 5400, "EXTRA_FIRST"],
    [3 * P - 1, 5400 + P - 1, "EXTRA_FIRST"],
    [3 * P, 6300, "EXTRA_SECOND"],
    [4 * P - 1, 6300 + P - 1, "EXTRA_SECOND"],
    [4 * P, 7200, "SHOOTOUT"],
    [5 * P - 1, 7200 + P - 1, "SHOOTOUT"],
  ])("raw %i → %i초 (%s)", (raw, seconds, period) => {
    expect(decodeGoalTime(raw)).toEqual({ seconds, period });
  });

  it.each([[-1], [5 * P], [1.5]])("범위 밖 값 %d는 null", (raw) => {
    expect(decodeGoalTime(raw)).toBeNull();
  });
});

describe("deriveFormation", () => {
  const SUBS = [28, 28, 28];

  it("4-2-3-1", () => {
    expect(deriveFormation([0, 3, 4, 6, 7, 9, 11, 17, 18, 19, 25, ...SUBS])).toBe("4-2-3-1");
  });
  it("4-1-2-1-2", () => {
    expect(deriveFormation([0, 3, 4, 6, 7, 10, 13, 15, 18, 24, 26, ...SUBS])).toBe("4-1-2-1-2");
  });
  it("4-4-2: 비어 있는 줄은 표기하지 않는다", () => {
    expect(deriveFormation([0, 3, 4, 6, 7, 12, 13, 15, 16, 24, 26, ...SUBS])).toBe("4-4-2");
  });
  it("4-3-3: 윙어(RW, LW)는 공격 줄이다", () => {
    expect(deriveFormation([0, 3, 4, 6, 7, 13, 14, 15, 23, 25, 27])).toBe("4-3-3");
  });
  it("필드 플레이어가 10명이 아니면 null", () => {
    expect(deriveFormation([0, 3, 4, 6, 7, 25, ...SUBS])).toBeNull();
    expect(deriveFormation([])).toBeNull();
  });
  it("알 수 없는 포지션 코드가 있으면 null", () => {
    expect(deriveFormation([0, 3, 4, 6, 7, 9, 11, 17, 18, 19, 99])).toBeNull();
  });
});

function side(ouid: string, nickname: string, matchResult: string, goalRaws: number[]) {
  return {
    ouid,
    nickname,
    matchDetail: { matchResult, matchEndType: 0, foul: 2, possession: 55 },
    shoot: { shootTotal: 9, effectiveShootTotal: 5, goalTotal: goalRaws.length },
    shootDetail: [
      ...goalRaws.map((goalTime) => ({ goalTime, result: 3 })),
      { goalTime: 100, result: 1 },
    ],
    pass: { passTry: 120, passSuccess: 100 },
    defence: { tackleTry: 12, tackleSuccess: 7 },
    player: [
      { spId: 101000001, spPosition: 25, status: { spRating: 8.7 } },
      { spId: 101000002, spPosition: 28, status: { spRating: 0 } },
    ],
  };
}

const MATCH: RawMatch = {
  matchId: "m1",
  matchType: 50,
  matchDate: "2026-11-01T12:34:56",
  matchInfo: [side("a", "알파", "승", [P + 60, 300]), side("b", "베타", "패", [])],
};

describe("normalizeMatch", () => {
  it("매치와 양쪽 유저를 행으로 변환한다", () => {
    const out = normalizeMatch(MATCH);
    expect(out?.match).toEqual({ matchId: "m1", matchType: 50, matchDate: "2026-11-01 12:34:56" });
    expect(out?.sides.map((s) => [s.userId, s.nickname, s.result])).toEqual([
      ["a", "알파", "WIN"],
      ["b", "베타", "LOSE"],
    ]);
  });

  it("골만 골라 초 단위로 정렬한다", () => {
    expect(normalizeMatch(MATCH)?.sides[0].goalTimes).toEqual([300, 2760]);
  });

  it("승부차기 골은 goal_times에서 제외한다", () => {
    const m = { ...MATCH, matchInfo: [side("a", "알파", "승", [4 * P + 5, 10]), side("b", "베타", "패", [])] };
    expect(normalizeMatch(m)?.sides[0].goalTimes).toEqual([10]);
  });

  it("미출전 선수의 평점 0은 NULL로 저장한다", () => {
    expect(normalizeMatch(MATCH)?.sides[0].squad).toMatchObject([
      { spid: 101000001, position: 25, rating: 8.7 },
      { spid: 101000002, position: 28, rating: null },
    ]);
  });

  it("승부차기 슈팅은 슈팅 기록에서 뺀다", () => {
    const shot = (goalTime: number, result: number) => ({ goalTime, result, x: 0.9, y: 0.5, spId: 1 });
    const s = { ...side("a", "알파", "승", []), shootDetail: [shot(100, 3), shot(4 * 2 ** 24 + 5, 3)] };
    const out = normalizeMatch({ ...MATCH, matchInfo: [s, side("b", "베타", "패", [])] });
    expect(out?.sides[0].extras?.shots.map((row) => row.seconds)).toEqual([100]);
  });

  it("스탯이 null로 와도 0으로 처리한다", () => {
    const s = side("a", "알파", "승", []);
    const nulled = { ...s, shoot: { shootTotal: null, effectiveShootTotal: null, goalTotal: null } };
    const out = normalizeMatch({ ...MATCH, matchInfo: [nulled, side("b", "베타", "패", [])] });
    expect(out?.sides[0].stats.shots).toBe(0);
    expect(out?.sides[0].goals).toBe(0);
  });

  it("참가자가 2명이 아니면 null", () => {
    expect(normalizeMatch({ ...MATCH, matchInfo: [side("a", "알파", "승", [])] })).toBeNull();
  });

  it("승패 값을 알 수 없으면 null", () => {
    const m = { ...MATCH, matchInfo: [side("a", "알파", "?", []), side("b", "베타", "패", [])] };
    expect(normalizeMatch(m)).toBeNull();
  });
});
