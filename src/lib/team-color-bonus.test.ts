import { describe, expect, it } from "vitest";
import { ABILITY_GROUPS } from "./player-detail";
import { parseColorParam, parseTeamColorEffects } from "./team-color-bonus";

describe("parseTeamColorEffects", () => {
  it("전체 능력치는 all에 더한다", () => {
    const bonus = parseTeamColorEffects(["전체 능력치 +4"], ABILITY_GROUPS);
    expect(bonus.all).toBe(4);
    expect(bonus.perAbility).toEqual({});
    expect(bonus.applied).toEqual(["전체 능력치 +4"]);
  });

  it("능력치 이름이 맞으면 그 능력치에만 더한다", () => {
    const bonus = parseTeamColorEffects(["크로스 +3", "속력 +2"], ABILITY_GROUPS);
    expect(bonus.perAbility).toEqual({ crossing: 3, sprintspeed: 2 });
  });

  it("묶음 이름이면 묶음의 모든 능력치에 더한다", () => {
    const bonus = parseTeamColorEffects(["패스 +1"], ABILITY_GROUPS);
    expect(Object.keys(bonus.perAbility)).toHaveLength(6);
    expect(bonus.perAbility.vision).toBe(1);
  });

  it("어느 능력치인지 모르는 문구는 반영하지 않는다", () => {
    const bonus = parseTeamColorEffects(["체력 +2", "스루패스 관련 능력치 +20", "알 수 없음"], ABILITY_GROUPS);
    expect(bonus.all).toBe(0);
    expect(bonus.perAbility).toEqual({});
    expect(bonus.skipped).toEqual(["체력 +2", "스루패스 관련 능력치 +20", "알 수 없음"]);
  });
});

describe("parseColorParam", () => {
  it("ID와 단계를 읽는다", () => {
    expect(parseColorParam("123-2")).toEqual({ id: 123, level: 2 });
  });
  it("형식이 틀리면 null", () => {
    expect(parseColorParam("abc")).toBeNull();
    expect(parseColorParam(undefined)).toBeNull();
  });
});
