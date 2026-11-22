import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalizeMatch, type RawMatch } from "./transform";

// 넥슨 API의 실제 응답(ouid, 닉네임만 익명화). 기대값은 원본을 손으로 계산해 얻었다.
const raw = JSON.parse(readFileSync("src/lib/__fixtures__/match-detail.json", "utf8")) as RawMatch;

describe("실제 응답 변환", () => {
  const out = normalizeMatch(raw)!;
  const [first, second] = out.sides;

  it("매치 정보", () => {
    expect(out.match).toEqual({
      matchId: "6aeb462b98f297722b3b5edb",
      matchType: 50,
      matchDate: "2026-11-04 15:00:46",
    });
  });

  it("승패와 스코어", () => {
    expect([first.result, first.goals, first.ownGoals]).toEqual(["WIN", 3, 0]);
    expect([second.result, second.goals, second.ownGoals]).toEqual(["LOSE", 2, 0]);
    expect([first.shootoutScore, second.shootoutScore]).toEqual([0, 0]);
  });

  it("포메이션", () => {
    expect(first.formation).toBe("4-2-3-1");
    expect(second.formation).toBe("4-2-2-2");
  });

  it("득점 시각: 후반 값은 2^24를 빼고 2700초를 더한다", () => {
    expect(first.goalTimes).toEqual([364, 4327, 4788]);
    expect(second.goalTimes).toEqual([1813, 4536]);
  });

  it("스탯", () => {
    expect(first.stats).toMatchObject({ shots: 5, effectiveShots: 4, passTry: 111, passSuccess: 103, tackleTry: 18, tackleSuccess: 7 });
  });

  it("18명 전원을 저장하고 미출전 평점은 NULL이다", () => {
    expect(first.squad).toHaveLength(18);
    expect(first.squad.filter((player) => player.rating === null)).toHaveLength(7);
    expect(first.squad[0]).toMatchObject({ spid: 868001419, position: 11, rating: 6.5 });
  });

  it("선수별 기록과 강화 단계를 읽는다", () => {
    // 실제 응답: passTry 16, passSuccess 14, intercept 1, tackleTry 4, tackle 1, spGrade 11
    expect(first.squad[0].record).toMatchObject({ grade: 11, passTry: 16, passSuccess: 14, intercepts: 1, tackleTry: 4, tackles: 1, dribbleTry: 7, dribbleSuccess: 7, possessionTry: 5, possessionSuccess: 3 });
  });

  it("패스 유형과 슈팅 기록을 읽고 합계가 원본과 맞는다", () => {
    const extras = first.extras!;
    expect(extras).toMatchObject({ shortPassTry: 90, shortPassSuccess: 87, throughPassTry: 11, throughPassSuccess: 7, shotsInBox: 4, goalsInBox: 2, controller: "gamepad" });
    expect(extras.shots.length).toBeGreaterThan(0);
    expect(extras.shots.filter((shot) => shot.result === 3).length).toBe(first.goalTimes.length);
    expect(extras.shots[0]).toMatchObject({ spid: 877165153, inBox: true, hitPost: false, assistSpid: 866231443 });
  });
});
