import { describe, expect, it } from "vitest";
import { parseTier, peerBand, tierRangeLabel } from "./tiers";

describe("등급 구간", () => {
  it("URL 값을 구간으로 바꾸고 모르는 값은 전체로 본다", () => {
    expect(parseTier("pro")).toMatchObject({ from: 2300, to: 2500 });
    expect(parseTier(undefined)).toBeNull();
    expect(parseTier("없는값")).toBeNull();
    expect(parseTier(["pro"])).toBeNull();
  });

  it("같은 구간은 등급 코드 위아래 두 단계다", () => {
    expect(peerBand(2200)).toEqual({ from: 2000, to: 2400 });
    expect(peerBand(null)).toBeNull();
  });

  it("구간을 실제 등급 이름으로 표시한다", () => {
    expect(tierRangeLabel({ from: 2000, to: 2400 })).toBe("월드클래스1~프로2");
    expect(tierRangeLabel({ from: 2300, to: 2300 })).toBe("프로1");
    expect(tierRangeLabel(null)).toBe("전 등급");
  });

  it("코드가 비어 있는 곳은 건너뛴다", () => {
    // 1400~1600은 등급이 없다.
    expect(tierRangeLabel({ from: 1500, to: 1900 })).toBe("마스터1~마스터3");
    expect(tierRangeLabel({ from: 1400, to: 1600 })).toBe("전 등급");
  });
});
