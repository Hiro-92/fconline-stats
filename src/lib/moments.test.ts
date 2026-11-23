import { describe, expect, it } from "vitest";
import { meanOf, sampleSdOf, subtractSums, toSums } from "./moments";

/** 값 목록을 SQL이 내는 것과 같은 열(x_n, x_s, x_q)로 바꾼다. */
const moments = (values: number[]) => ({ x_n: values.length, x_s: values.reduce((s, v) => s + v, 0), x_q: values.reduce((s, v) => s + v * v, 0) });

function sd(values: number[]): number {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / (values.length - 1));
}

describe("개수·합·제곱합", () => {
  it("문자열 DECIMAL과 NULL을 숫자로 바꾸고 이름 열은 뺀다", () => {
    expect(toSums({ scope: "all", games: 3, x_s: "12.5000", x_q: null }, ["scope"])).toEqual({ games: 3, x_s: 12.5, x_q: 0 });
    expect(toSums(undefined)).toEqual({});
  });

  it("전체에서 일부를 빼면 나머지 값만으로 계산한 평균·표본 표준편차와 같다", () => {
    const all = [3, 7, 1, 8, 2, 6, 80.25, 64.5];
    const part = [7, 8, 80.25];
    const rest = [3, 1, 2, 6, 64.5];
    const left = subtractSums({ games: 8, ...moments(all) }, { games: 3, ...moments(part) });
    expect(left.games).toBe(5);
    expect(meanOf(left, "x")).toBeCloseTo(rest.reduce((s, v) => s + v, 0) / rest.length, 10);
    expect(sampleSdOf(left, "x")).toBeCloseTo(sd(rest), 10);
    // 한쪽에만 있는 열은 0으로 본다.
    expect(subtractSums({ a: 2 }, {})).toEqual({ a: 2 });
    expect(subtractSums({}, { a: 2 })).toEqual({ a: -2 });
  });

  it("값이 1개면 표준편차가 없고, 없으면 평균도 없다(SQL의 STDDEV_SAMP·AVG와 같다)", () => {
    expect(meanOf(moments([4]), "x")).toBe(4);
    expect(sampleSdOf(moments([4]), "x")).toBeNull();
    expect(meanOf(moments([]), "x")).toBeNull();
    expect(meanOf({}, "x")).toBeNull();
  });

  it("값이 모두 같으면 소수 뺄셈 오차 없이 0이다", () => {
    const all = moments([80.1, 80.1, 80.1, 33.3]);
    const left = subtractSums(all, moments([33.3]));
    expect(sampleSdOf(left, "x")).toBe(0);
  });
});
