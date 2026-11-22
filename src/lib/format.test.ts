import { describe, expect, it } from "vitest";
import { divisionName, formatGoalMinute, formatKst, outcomeLabel, positionName } from "./format";

describe("formatKst", () => {
  it("UTC를 KST로 바꾼다", () => {
    expect(formatKst("2026-11-04 15:00:46")).toBe("11.05 00:00");
  });
  it("값이 없으면 대시", () => {
    expect(formatKst(null)).toBe("-");
  });
});

describe("formatGoalMinute", () => {
  it("초를 분으로 내림한다", () => {
    expect(formatGoalMinute(364)).toBe("6'");
    expect(formatGoalMinute(4327)).toBe("72'");
  });
});

describe("outcomeLabel", () => {
  it("정상 종료는 결과만 표시한다", () => {
    expect(outcomeLabel("WIN", 0)).toBe("승");
    expect(outcomeLabel("DRAW", 0)).toBe("무");
    expect(outcomeLabel("LOSE", 0)).toBe("패");
  });
  it("몰수 경기를 구분한다", () => {
    expect(outcomeLabel("WIN", 1)).toBe("몰수승");
    expect(outcomeLabel("LOSE", 2)).toBe("몰수패");
  });
});

describe("코드 변환", () => {
  it("포지션", () => {
    expect(positionName(0)).toBe("GK");
    expect(positionName(25)).toBe("ST");
    expect(positionName(28)).toBe("SUB");
    expect(positionName(99)).toBe("?");
  });
  it("등급", () => {
    expect(divisionName(800)).toBe("슈퍼 챔피언스");
    expect(divisionName(1800)).toBe("마스터2");
    expect(divisionName(1)).toBeNull();
  });
});
