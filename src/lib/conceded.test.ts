import { describe, expect, it } from "vitest";
import { buildFindings, comparable, formatConceded, recruitTargets, tacticAdvice, type ConcededKey, type ConcededProfile, type ConcededSide } from "./conceded";
import type { PositionMistake } from "./official";
import type { LineupCard } from "./recommendation";

/** 모든 지표의 평균 1, 표준편차 1인 수비 기록. 필요한 지표만 덮어쓴다. */
function sideOf(games: number, means: Partial<Record<ConcededKey, number>> = {}, sds: Partial<Record<ConcededKey, number>> = {}, totals = { conceded: 100, effective: 200 }): ConcededSide {
  const keys: ConcededKey[] = ["conceded", "oppEffective", "oppBoxShots", "concededInBox", "oppOutShots", "concededOutBox", "concededHeading", "oppThrough", "lateConceded", "oppPossession", "tackleRate"];
  return {
    games,
    concededTotal: totals.conceded,
    oppEffectiveTotal: totals.effective,
    means: { ...Object.fromEntries(keys.map((key) => [key, 1])), allowedFinishing: (100 * totals.conceded) / totals.effective, ...means },
    sds: { ...Object.fromEntries(keys.map((key) => [key, 1])), ...sds },
  };
}

const profileOf = (mine: ConcededSide, base: ConcededSide = sideOf(1000)): ConcededProfile => ({ mine, base });
const find = (profile: ConcededProfile, key: ConcededKey) => buildFindings(profile).find((row) => row.key === key)!;

function card(spid: number, position: number, ovr: number): LineupCard {
  return { spid, name: `선수${spid}`, season: null, salary: 20, mainPosition: position, mainOvr: ovr, nation: null, clubs: [], abilities: {}, positionOvr: {}, position, grade: 5, known: true };
}

function mistake(position: number, clearlyHigh: boolean, gap = 2): PositionMistake {
  return {
    position, topSpid: null, topName: null, games: 20, mistakes: 6, passMiss: 3, possessionLost: 2, dribbleFail: 1, passRate: 80, rating: 6.5, attackPoints: 0, defensiveActions: 3,
    baseGames: 100, baseMistakes: 6 - gap, basePassRate: 85, baseRating: 6.7, gap, clearlyHigh,
  };
}

describe("실점 진단 판정", () => {
  it("경기 수가 모자라면 판정하지 않는다", () => {
    expect(comparable(profileOf(sideOf(9)))).toBe(false);
    expect(buildFindings(profileOf(sideOf(9, { concededHeading: 5 })))).toEqual([]);
    expect(comparable({ mine: sideOf(10), base: sideOf(29) })).toBe(false);
    expect(comparable({ mine: sideOf(10), base: null })).toBe(false);
  });

  it("표준오차의 2.5배 이상 나쁠 때만 나쁨이다", () => {
    // 표준오차 = sqrt(1/100 + 1/10000) = 0.1005. 0.25 차이는 2.49배, 0.26 차이는 2.59배다.
    expect(find(profileOf(sideOf(100, { concededInBox: 1.25 }), sideOf(10000)), "concededInBox")).toMatchObject({ worse: false });
    expect(find(profileOf(sideOf(100, { concededInBox: 1.26 }), sideOf(10000)), "concededInBox")).toMatchObject({ worse: true, mine: 1.26, base: 1, judged: true });
  });

  it("태클 성공률은 낮을수록 나쁘다", () => {
    expect(find(profileOf(sideOf(100, { tackleRate: 45 }), sideOf(10000, { tackleRate: 55 })), "tackleRate").worse).toBe(true);
    expect(find(profileOf(sideOf(100, { tackleRate: 65 }), sideOf(10000, { tackleRate: 55 })), "tackleRate").worse).toBe(false);
  });

  it("표본 오차를 넘어도 차이가 작으면 나쁨이 아니다", () => {
    // 점유율 2.2%p 차이: 표준오차 0.1이라 22배지만 5%p보다 작다.
    expect(find(profileOf(sideOf(100, { oppPossession: 52.2 }), sideOf(10000, { oppPossession: 50 })), "oppPossession")).toMatchObject({ worse: false });
    expect(find(profileOf(sideOf(100, { oppPossession: 55 }), sideOf(10000, { oppPossession: 50 })), "oppPossession")).toMatchObject({ worse: true });
    // 경기당 지표는 20%: 1.19는 표준오차의 1.9배라 원래 아니고, 기준을 키우면 차이 비율만 남는다.
    expect(find(profileOf(sideOf(100, { oppThrough: 11.5 }, { oppThrough: 0.5 }), sideOf(10000, { oppThrough: 10 }, { oppThrough: 0.5 })), "oppThrough")).toMatchObject({ worse: false });
    expect(find(profileOf(sideOf(100, { oppThrough: 12 }, { oppThrough: 0.5 }), sideOf(10000, { oppThrough: 10 }, { oppThrough: 0.5 })), "oppThrough")).toMatchObject({ worse: true });
  });

  it("유효 슈팅 대비 실점은 슈팅 수로 판정한다", () => {
    // 기준 50%, 내 유효 슈팅 100개면 표준오차 5%p. 63%는 2.6배다.
    const mine = sideOf(20, {}, {}, { conceded: 63, effective: 100 });
    const base = sideOf(1000, {}, {}, { conceded: 500, effective: 1000 });
    expect(find(profileOf(mine, base), "allowedFinishing")).toMatchObject({ worse: true, mine: 63, base: 50 });
    expect(find(profileOf(sideOf(20, {}, {}, { conceded: 62, effective: 100 }), base), "allowedFinishing").worse).toBe(false);
  });

  it("나쁜 지표를 나쁜 정도 순으로 먼저 둔다", () => {
    const rows = buildFindings(profileOf(sideOf(100, { oppThrough: 1.3, concededInBox: 1.6 }), sideOf(10000)));
    expect(rows.filter((row) => row.worse).map((row) => row.key)).toEqual(["concededInBox", "oppThrough"]);
    expect(rows.map((row) => row.key)).not.toContain("conceded");
  });

  it("경기당 값과 비율의 자릿수가 다르다", () => {
    expect(formatConceded(0.256)).toBe("0.26");
    expect(formatConceded(52.41)).toBe("52.4");
  });
});

describe("영입 권유 자리", () => {
  const lineup = [card(1, 0, 90), card(2, 4, 95), card(3, 6, 92), card(4, 10, 93), card(5, 25, 99)];

  it("박스 안 실점이 많으면 OVR이 낮은 센터백을 고른다", () => {
    const findings = buildFindings(profileOf(sideOf(100, { concededInBox: 1.6 }), sideOf(10000)));
    const [target] = recruitTargets(findings, [], lineup);
    expect(target).toMatchObject({ source: "concededInBox" });
    expect(target.slot.spid).toBe(3);
    expect(target.reason).toContain("박스 안 실점이 경기당 1.60골로 기준 1.00골");
  });

  it("헤딩·중거리 실점은 값이 나빠도 판정하지 않아 권유의 근거가 되지 않는다", () => {
    const findings = buildFindings(profileOf(sideOf(100, { concededHeading: 3, concededOutBox: 3 }), sideOf(10000)));
    expect(find({ mine: sideOf(100, { concededHeading: 3 }), base: sideOf(10000) }, "concededHeading")).toMatchObject({ worse: false, judged: false, mine: 3 });
    expect(findings.some((row) => row.worse)).toBe(false);
    // 뚜렷한 약점이 없을 때처럼 OVR이 낮은 자리를 고른다.
    expect(recruitTargets(findings, [], lineup).map((target) => target.source)).not.toContain("concededHeading");
    expect(tacticAdvice(findings, [])).toEqual([]);
  });

  it("모드마다 신뢰도가 낮은 지표는 판정하지 않는다: 공식경기 75분 이후 실점, 감독모드 박스 안 실점", () => {
    const profile = profileOf(sideOf(100, { lateConceded: 3, concededInBox: 1.6 }), sideOf(10000));
    const judgedOf = (matchType: number | undefined, key: ConcededKey) => buildFindings(profile, matchType).find((row) => row.key === key)!;
    expect(judgedOf(50, "lateConceded")).toMatchObject({ judged: false, worse: false });
    expect(judgedOf(50, "concededInBox")).toMatchObject({ judged: true, worse: true });
    expect(judgedOf(52, "concededInBox")).toMatchObject({ judged: false, worse: false });
    expect(judgedOf(52, "lateConceded")).toMatchObject({ judged: true, worse: true });
    // 모드를 모르면 공통 목록(헤딩·중거리)만 뺀다.
    expect(judgedOf(undefined, "lateConceded").judged).toBe(true);
    expect(recruitTargets(buildFindings(profile, 52), [], lineup).map((target) => target.source)).not.toContain("concededInBox");
  });

  it("같은 자리는 한 번만 고르고, 진단 → 미스 순이며 최대 3자리다", () => {
    const findings = buildFindings(profileOf(sideOf(100, { concededInBox: 1.6, oppBoxShots: 1.5, oppOutShots: 1.5 }), sideOf(10000)));
    const targets = recruitTargets(findings, [mistake(25, true), mistake(0, true)], lineup);
    expect(targets.map((target) => [target.slot.spid, target.source])).toEqual([[3, "concededInBox"], [2, "oppBoxShots"], [4, "oppOutShots"]]);
  });

  it("뚜렷한 약점이 없으면 미스가 많은 자리, 그것도 없으면 OVR이 낮은 자리다", () => {
    expect(recruitTargets([], [mistake(25, true), mistake(4, false)], lineup).map((target) => [target.slot.spid, target.source])).toEqual([[5, "mistakes"]]);
    expect(recruitTargets([], [], lineup).map((target) => target.slot.spid)).toEqual([1, 3, 4]);
  });
});

describe("전술 권유", () => {
  it("뚜렷이 나쁜 지표가 없으면 권하지 않는다", () => {
    expect(tacticAdvice(buildFindings(profileOf(sideOf(100), sideOf(10000))), [mistake(25, true)])).toEqual([]);
  });

  it("스루패스 허용이 많으면 깊이를 낮추고 수비형 미드필더를 수비 가담으로 둔다", () => {
    const advice = tacticAdvice(buildFindings(profileOf(sideOf(100, { oppThrough: 1.5 }), sideOf(10000))), []);
    expect(advice.map((row) => [row.area, row.menu, row.target ?? null, row.change])).toEqual([
      ["team", "깊이", null, "낮추기"],
      ["player", "수비 시", "수비형 미드필더", "수비 가담"],
    ]);
  });

  it("같은 메뉴를 다르게 바꾸라는 권유가 겹치면 근거가 더 뚜렷한 쪽만 남긴다", () => {
    // 중거리 슈팅 허용(볼 탈취 압박)보다 태클 성공률(후퇴)이 더 나쁘다.
    const findings = buildFindings(profileOf(sideOf(100, { oppOutShots: 1.3, tackleRate: 45 }), sideOf(10000, { tackleRate: 55 })));
    const styles = tacticAdvice(findings, []).filter((row) => row.menu === "수비 스타일");
    expect(styles.map((row) => row.change)).toEqual(["후퇴"]);
  });

  it("다른 진단의 권유를 더하고, 이 모드에서 쓰지 않을 지표 규칙은 뺀다(감독모드의 볼 점유)", () => {
    const findings = buildFindings(profileOf(sideOf(100, { oppPossession: 60 }), sideOf(10000, { oppPossession: 50 })));
    expect(tacticAdvice(findings, []).map((row) => row.change)).toContain("볼 점유");
    const style = { area: "team" as const, menu: "빌드업 플레이", change: "빠른 빌드업", why: "", strength: 2, source: "style" as const };
    const advice = tacticAdvice(findings, [], [style], ["oppPossession"]);
    expect(advice.map((row) => [row.menu, row.change])).toEqual([["빌드업 플레이", "빠른 빌드업"]]);
    // 같은 메뉴에 더 뚜렷한 근거(수비 쪽 미스, 2.5)가 있으면 그쪽이 남는다.
    expect(tacticAdvice([], [mistake(5, true)], [style]).map((row) => row.change)).toEqual(["롱볼"]);
  });
  it("수비 쪽 자리에서 미스가 뚜렷이 많으면 롱볼 빌드업을 권한다", () => {
    expect(tacticAdvice([], [mistake(5, true)]).map((row) => [row.menu, row.change])).toEqual([["빌드업 플레이", "롱볼"]]);
    expect(tacticAdvice([], [mistake(25, true), mistake(5, false)])).toEqual([]);
  });
});
