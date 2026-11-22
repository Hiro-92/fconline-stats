// 팀컬러 효과 문구("전체 능력치 +4", "크로스 +3", "패스 +1")를 능력치 보너스로 바꾼다.
// 인벤의 효과 문구는 정형화되어 있지 않아, 능력치 이름이나 묶음 이름과 정확히 맞는 것만 반영하고 나머지는 '반영 안 함'으로 돌려준다.
import type { AbilityGroup } from "./player-detail";

export interface TeamColorBonus {
  /** 모든 능력치와 자리별 OVR에 더하는 값 */
  all: number;
  /** 능력치 키별로 더하는 값(all 제외) */
  perAbility: Record<string, number>;
  /** 반영한 효과 문구 */
  applied: string[];
  /** 어느 능력치인지 확정할 수 없어 반영하지 않은 효과 문구 */
  skipped: string[];
}

const EFFECT = /^(.+?)\s*\+(\d+)$/;

export function parseTeamColorEffects(effects: string[], groups: AbilityGroup[]): TeamColorBonus {
  const bonus: TeamColorBonus = { all: 0, perAbility: {}, applied: [], skipped: [] };
  const byItemLabel = new Map(groups.flatMap((group) => group.items.map((item) => [item.label, [item.key]] as const)));
  const byGroupLabel = new Map(groups.map((group) => [group.label, group.items.map((item) => item.key)] as const));

  for (const raw of effects) {
    const text = raw.trim();
    const match = EFFECT.exec(text);
    if (!match) {
      bonus.skipped.push(text);
      continue;
    }
    const [, target, amountText] = match;
    const amount = Number(amountText);
    if (target === "전체 능력치") {
      bonus.all += amount;
      bonus.applied.push(text);
      continue;
    }
    // 능력치 이름이 묶음 이름과 같으면(속력, 드리블) 그 능력치 하나에만 더한다.
    const keys = byItemLabel.get(target) ?? byGroupLabel.get(target);
    if (!keys) {
      bonus.skipped.push(text);
      continue;
    }
    for (const key of keys) bonus.perAbility[key] = (bonus.perAbility[key] ?? 0) + amount;
    bonus.applied.push(text);
  }
  return bonus;
}

/** URL의 color 값("팀컬러ID-단계")을 읽는다. 잘못된 값이면 null. */
export function parseColorParam(value: string | string[] | undefined): { id: number; level: number } | null {
  if (typeof value !== "string") return null;
  const match = /^(\d+)-(\d+)$/.exec(value);
  return match ? { id: Number(match[1]), level: Number(match[2]) } : null;
}
