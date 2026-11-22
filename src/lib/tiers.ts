// 등급 구간. 코드는 작을수록 높은 등급이다. 서버와 클라이언트 양쪽에서 쓴다.
import { divisionName } from "./format";

export interface TierRange {
  from: number;
  to: number;
}

export const TIER_GROUPS = [
  { key: "master", label: "마스터 이상", from: 800, to: 1900 },
  { key: "worldclass", label: "월드클래스", from: 2000, to: 2200 },
  { key: "pro", label: "프로", from: 2300, to: 2500 },
  { key: "semipro", label: "세미프로 이하", from: 2600, to: 3100 },
] as const;

export type TierGroup = (typeof TIER_GROUPS)[number];
export type TierKey = TierGroup["key"];

/** URL 값을 등급 구간으로 바꾼다. 없거나 모르는 값이면 전체(null)다. */
export function parseTier(value: string | string[] | undefined): TierGroup | null {
  return TIER_GROUPS.find((group) => group.key === value) ?? null;
}

/** 등급 코드 위아래 두 단계. 내 등급과 그 주변 구간을 비교 대상으로 삼는다. */
const PEER_SPREAD = 200;

export function peerBand(division: number | null): TierRange | null {
  return division === null ? null : { from: division - PEER_SPREAD, to: division + PEER_SPREAD };
}

/** 구간에 실제로 있는 등급 이름으로 표시한다. 코드가 건너뛰는 곳이 있어 양 끝을 찾아 쓴다. */
export function tierRangeLabel(range: TierRange | null): string {
  if (range === null) return "전 등급";
  const names: string[] = [];
  for (let code = range.from; code <= range.to; code += 100) {
    const name = divisionName(code);
    if (name !== null) names.push(name);
  }
  if (names.length === 0) return "전 등급";
  return names.length === 1 ? names[0] : `${names[0]}~${names[names.length - 1]}`;
}
