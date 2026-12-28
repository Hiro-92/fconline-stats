import { describe, expect, it } from "vitest";
import { MODE_UNJUDGED_KEYS, UNJUDGED_KEYS } from "./conceded";
import { describeReview, judgeReadmission, READMIT_MIN_PAIRS, READMIT_R, reviewUnjudged } from "./unjudged-review";

const ok = (r: number, n = READMIT_MIN_PAIRS) => ({ r, n });

describe("판정 제외 지표 복귀 판단", () => {
  it("두 나누기 모두 r ≥ 0.4이고 쌍이 충분해야 복귀다", () => {
    expect(judgeReadmission([ok(0.4), ok(0.55)])).toBe("readmit");
    expect(judgeReadmission([ok(0.41), ok(0.39)])).toBe("keep");
    expect(judgeReadmission([ok(0.21), ok(-0.04)])).toBe("keep");    // 11/22 헤딩 실점 값
  });

  it("쌍이 모자라거나 r이 없으면 판단을 미룬다", () => {
    expect(judgeReadmission([ok(0.6, READMIT_MIN_PAIRS - 1), ok(0.6)])).toBe("insufficient");
    expect(judgeReadmission([{ r: null, n: 50 }, ok(0.6)])).toBe("insufficient");
  });

  it("기준값은 문서의 결정과 같다", () => {
    expect(READMIT_R).toBe(0.4);
  });

  it("모드의 제외 지표를 모두 다루고, 모드 전용 지표는 scope로 구분한다", () => {
    const byMetric = {
      interleaved: { concededHeading: ok(0.45, 60), concededOutBox: ok(0.06, 60), lateConceded: ok(0.5, 60) },
      chronological: { concededHeading: ok(0.42, 60), concededOutBox: ok(0.03, 60), lateConceded: ok(0.3, 60) },
    };
    const rows = reviewUnjudged(50, byMetric);
    expect(rows.map((row) => row.key)).toEqual([...UNJUDGED_KEYS, ...MODE_UNJUDGED_KEYS[50]]);
    expect(rows.find((row) => row.key === "concededHeading")).toMatchObject({ scope: "common", status: "readmit" });
    expect(rows.find((row) => row.key === "concededOutBox")).toMatchObject({ scope: "common", status: "keep" });
    expect(rows.find((row) => row.key === "lateConceded")).toMatchObject({ scope: "mode", status: "keep" });
  });

  it("잰 값이 없는 지표는 판단 보류다", () => {
    const rows = reviewUnjudged(52, { interleaved: {}, chronological: {} });
    expect(rows.every((row) => row.status === "insufficient")).toBe(true);
    expect(rows.some((row) => row.key === "concededInBox" && row.scope === "mode")).toBe(true);
  });

  it("요약 문장에 두 나누기 값과 판단이 들어간다", () => {
    const [row] = reviewUnjudged(50, {
      interleaved: { concededHeading: ok(0.21, 46) },
      chronological: { concededHeading: ok(-0.04, 46) },
    });
    expect(describeReview(row)).toBe("헤딩 실점: 번갈아 r=0.21(n=46) / 앞·뒤 r=-0.04(n=46) → 판정 제외 유지");
  });
});
