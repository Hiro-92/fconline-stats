import { describe, expect, it } from "vitest";
import { parseSeasonList, refreshCutoff } from "./inven-refresh";

describe("라이브 시즌 재수집 인자", () => {
  it("시즌 번호와 live를 함께 받고 중복은 하나로 센다", () => {
    expect(parseSeasonList("300, 325,300")).toEqual({ ids: [300, 325], live: false });
    expect(parseSeasonList("LIVE")).toEqual({ ids: [], live: true });
    expect(parseSeasonList("live,863")).toEqual({ ids: [863], live: true });
  });

  it("빈 값이나 숫자가 아닌 값은 오류다", () => {
    expect(() => parseSeasonList(" , ")).toThrow("--seasons");
    expect(() => parseSeasonList("26 LIVE")).toThrow("시즌 번호가 아닙니다");
    expect(() => parseSeasonList("300;325")).toThrow("시즌 번호가 아닙니다");
  });

  it("기준일은 KST 0시를 UTC로 바꾸고, 없으면 KST 오늘이다", () => {
    expect(refreshCutoff("2026-11-24")).toBe("2026-11-23 15:00:00");
    // UTC 11/24 16:00은 KST 11/25 01:00이라 오늘은 11/25다.
    expect(refreshCutoff(undefined, new Date("2026-11-24T16:00:00Z"))).toBe("2026-11-24 15:00:00");
    expect(refreshCutoff(undefined, new Date("2026-11-24T14:00:00Z"))).toBe("2026-11-23 15:00:00");
    expect(() => refreshCutoff("2026/11/24")).toThrow("YYYY-MM-DD");
    expect(() => refreshCutoff("2026-13-40")).toThrow("YYYY-MM-DD");
    expect(() => refreshCutoff("2026-02-30")).toThrow("실제 날짜");
    expect(() => refreshCutoff("2026-11-31")).toThrow("실제 날짜");
    expect(refreshCutoff("2028-02-29")).toBe("2028-02-28 15:00:00"); // 윤년
  });
});
