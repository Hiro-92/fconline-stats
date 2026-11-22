// 스쿼드 보강 추천의 순수 로직. 급여 한도, 팀컬러 유지, 플레이 성향을 차례로 적용한다.

/** 현재 인게임 선발 급여 한도. 넥슨이 비주기적으로 올리므로 화면에서 바꿀 수 있다. */
export const DEFAULT_SALARY_CAP = 315;

export interface Card {
  spid: number;
  name: string | null;
  season: string | null;
  salary: number | null;
  mainPosition: number | null;
  mainOvr: number | null;
  nation: string | null;
  clubs: string[];
  abilities: Record<string, number>;
  /** spPosition → 강화 전 OVR. 수집 전이면 비어 있다. */
  positionOvr: Record<string, number>;
  /** 선수 특성 이름. 수집 전이면 비어 있다. */
  traits?: string[];
  /** 약발(양발 중 낮은 쪽, 1~5) */
  weakFoot?: number | null;
  /** 개인기 등급(1~6) */
  skillMoves?: number | null;
  heightCm?: number | null;
}

/** 그 자리에서의 OVR. 자리별 값이 없으면 주 포지션 OVR로 대신한다. */
export function ovrAt(card: Card, position: number): number | null {
  return card.positionOvr[String(position)] ?? card.mainOvr;
}

export interface LineupCard extends Card {
  position: number;
  grade: number | null;
  known: boolean;
}

export interface Candidate extends Card {
  appearances: number;
  avgRating: number | null;
  prices: Record<string, number>;
}

export interface TeamColorRule {
  id: number;
  name: string;
  type: number;
  level: number;
  requiredCount: number;
  effects: string[];
}

const FAMILIES: number[][] = [
  [0],
  [1, 4, 5, 6],
  [2, 3],
  [7, 8],
  [9, 10, 11],
  [13, 14, 15],
  [12, 23],
  [16, 27],
  [17, 18, 19],
  [20, 21, 22, 24, 25, 26],
];

/** 같은 역할로 보는 자리들. 주 포지션이 이 안에 있는 선수만 후보로 삼는다. */
export function positionFamily(position: number): number[] {
  return FAMILIES.find((family) => family.includes(position)) ?? [position];
}

export interface ActiveColor {
  id: number;
  name: string;
  type: number;
  level: number;
  count: number;
  requiredCount: number;
  effects: string[];
}

export function matchesColor(card: Card, rule: { name: string; type: number }): boolean {
  return rule.type === 12 ? card.nation === rule.name : card.clubs.includes(rule.name);
}

/**
 * 선발 명단에서 활성화된 팀컬러를 찾는다. 팀컬러마다 달성한 최고 단계 하나만 낸다.
 * 단계가 높은 순, 같으면 인원이 많은 순이다. 인벤 정보가 없는 선수는 세지 못하므로 실제보다 낮게 나올 수 있다.
 */
export function activeTeamColors(lineup: Card[], rules: TeamColorRule[]): ActiveColor[] {
  // 규칙 981개를 선수마다 훑지 않고, 클럽·국적 이름으로 규칙을 바로 찾는다(메타 홈은 수천 팀을 센다).
  // 규칙 순서대로 판정하는 원래 방식과 결과·순서가 같도록, 닿은 규칙만 규칙 번호 순으로 다시 훑는다.
  const index = ruleIndexOf(rules);
  const counts = new Map<number, number>();
  for (const card of lineup) {
    const matched = new Set<number>(card.nation ? (index.nations.get(card.nation) ?? []) : []);
    for (const club of card.clubs) for (const order of index.clubs.get(club) ?? []) matched.add(order);
    for (const order of matched) counts.set(order, (counts.get(order) ?? 0) + 1);
  }
  const best = new Map<number, ActiveColor>();
  for (const order of [...counts.keys()].sort((a, b) => a - b)) {
    const rule = rules[order];
    const count = counts.get(order)!;
    if (count < rule.requiredCount) continue;
    const current = best.get(rule.id);
    if (!current || rule.level > current.level) {
      best.set(rule.id, { id: rule.id, name: rule.name, type: rule.type, level: rule.level, count, requiredCount: rule.requiredCount, effects: rule.effects });
    }
  }
  return [...best.values()].sort((a, b) => b.level - a.level || b.count - a.count);
}

interface RuleIndex {
  /** 클럽 이름 → 그 클럽을 보는 규칙 번호(rules 배열 위치) */
  clubs: Map<string, number[]>;
  /** 국적 → 그 국가를 보는 규칙 번호 */
  nations: Map<string, number[]>;
}

const ruleIndexes = new WeakMap<TeamColorRule[], RuleIndex>();

/** 같은 규칙 배열이면 색인을 한 번만 만든다. matchesColor와 같은 기준(국가형은 국적, 나머지는 소속 클럽)이다. */
function ruleIndexOf(rules: TeamColorRule[]): RuleIndex {
  const cached = ruleIndexes.get(rules);
  if (cached) return cached;
  const index: RuleIndex = { clubs: new Map(), nations: new Map() };
  rules.forEach((rule, order) => {
    const table = rule.type === 12 ? index.nations : index.clubs;
    table.set(rule.name, [...(table.get(rule.name) ?? []), order]);
  });
  ruleIndexes.set(rules, index);
  return index;
}

export interface ColorChange {
  id: number;
  name: string;
  from: number;
  /** 0이면 사라짐 */
  to: number;
}

/** 두 명단의 팀컬러 단계 차이. 떨어진 것과 오른(새로 생긴) 것을 나눠 단계 차이가 큰 순으로 낸다. */
export function colorChanges(before: ActiveColor[], after: ActiveColor[]): { lost: ColorChange[]; gained: ColorChange[] } {
  const level = (colors: ActiveColor[]) => new Map(colors.map((color) => [color.id, color]));
  const was = level(before);
  const now = level(after);
  const lost = before
    .filter((color) => (now.get(color.id)?.level ?? 0) < color.level)
    .map((color) => ({ id: color.id, name: color.name, from: color.level, to: now.get(color.id)?.level ?? 0 }));
  const gained = after
    .filter((color) => color.level > (was.get(color.id)?.level ?? 0))
    .map((color) => ({ id: color.id, name: color.name, from: was.get(color.id)?.level ?? 0, to: color.level }));
  const bySize = (a: ColorChange, b: ColorChange) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from);
  return { lost: lost.sort(bySize), gained: gained.sort(bySize) };
}

/** 이 선수를 교체해도 팀컬러 단계가 그대로인가. 활성 팀컬러가 없으면 유지할 것이 없으므로 참이다. */
export function keepsTeamColor(lineup: Card[], outgoing: Card, incoming: Card, color: ActiveColor | null): boolean {
  if (!color) return true;
  const after = lineup.filter((card) => card.spid !== outgoing.spid).concat(incoming);
  return after.filter((card) => matchesColor(card, color)).length >= color.requiredCount;
}

export type StyleKey = "through" | "long" | "direct" | "dribble" | "longShot" | "heading" | "tackle";

export interface StyleProfile {
  games: number;
  /** 같은 모드 전체 대비 배율. 1이면 평균이다. */
  ratios: Partial<Record<StyleKey, number>>;
}

export const STYLE_LABELS: Record<StyleKey, string> = {
  through: "스루패스",
  long: "롱패스",
  direct: "빠른 침투 패스",
  dribble: "드리블",
  longShot: "중거리 슈팅",
  heading: "헤더",
  tackle: "적극적인 태클",
};

type Line = "GK" | "DF" | "MF" | "FW";

function lineOf(position: number): Line {
  if (position === 0) return "GK";
  if (position <= 8) return "DF";
  return position <= 19 ? "MF" : "FW";
}

/**
 * 성향마다 그 자리에서 도움이 되는 능력치. 공격수에게 태클을 요구하지 않도록 자리 줄별로 나눈다.
 * 게임 지식에 따른 판단이며 데이터로 검증한 값이 아니다.
 */
const STYLE_ABILITIES: Record<Line, Partial<Record<StyleKey, string[]>>> = {
  GK: {},
  DF: {
    long: ["longpassing", "vision"],
    direct: ["longpassing", "sprintspeed"],
    heading: ["headingaccuracy", "jumping", "strength"],
    tackle: ["standingtackle", "slidingtackle", "marking", "interceptions"],
  },
  MF: {
    through: ["vision", "shortpassing", "reactions"],
    long: ["longpassing", "vision", "curve"],
    direct: ["longpassing", "sprintspeed"],
    dribble: ["dribbling", "ballcontrol", "agility", "balance"],
    longShot: ["longshots", "shotpower", "curve"],
    tackle: ["standingtackle", "interceptions", "aggression"],
  },
  FW: {
    through: ["acceleration", "sprintspeed", "positioning"],
    direct: ["sprintspeed", "acceleration"],
    dribble: ["dribbling", "ballcontrol", "agility", "balance"],
    longShot: ["longshots", "shotpower", "curve"],
    heading: ["headingaccuracy", "jumping", "strength"],
  },
};

/** 성향이 맞아도 이보다 OVR이 낮으면 보강이 아니므로 추천하지 않는다. */
const MAX_OVR_LOSS = 2;

/** 진단 약점 능력치 1 상승을 OVR 몇과 같게 볼까. 약점을 메우는 후보를 OVR만 높은 후보보다 조금 앞에 둔다. */
const FOCUS_WEIGHT = 0.5;

/** 평균보다 이만큼 이상 많이 쓰는 성향만 추천에 반영한다. */
const STYLE_THRESHOLD = 1.15;

/**
 * 이 자리의 후보가 될 수 있는지만 가볍게 본다(같은 자리군이 주 포지션이고, 이 자리 OVR이 MAX_OVR_LOSS보다 더 낮지 않음).
 * recommendForSlot의 같은 조건과 맞춰 두어, 능력치·시세를 불러오기 전에 후보를 거르는 데 쓴다.
 */
export function canCompete(slot: LineupCard, candidate: Card): boolean {
  if (candidate.mainPosition === null || !positionFamily(slot.position).includes(candidate.mainPosition)) return false;
  const mine = ovrAt(slot, slot.position);
  const theirs = ovrAt(candidate, slot.position);
  return mine === null || theirs === null || theirs - mine >= -MAX_OVR_LOSS;
}

export function strongStyles(profile: StyleProfile): { key: StyleKey; ratio: number }[] {
  return (Object.entries(profile.ratios) as [StyleKey, number][])
    .filter(([, ratio]) => ratio >= STYLE_THRESHOLD)
    .map(([key, ratio]) => ({ key, ratio }))
    .sort((a, b) => b.ratio - a.ratio);
}

function abilityAverage(card: Card, keys: string[]): number | null {
  const values = keys.map((key) => card.abilities[key]).filter((value): value is number => value !== undefined);
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}

export interface Recommendation {
  candidate: Candidate;
  ovrGain: number;
  styleGain: number;
  score: number;
  /** 내 카드와 같은 강화 단계의 시세. 없으면 null이다. */
  priceAtGrade: number | null;
  salaryAfter: number;
  reasons: string[];
}

export interface RecommendInput {
  slot: LineupCard;
  lineup: LineupCard[];
  candidates: Candidate[];
  salaryCap: number;
  color: ActiveColor | null;
  styles: { key: StyleKey; ratio: number }[];
  minAppearances: number;
  limit?: number;
  /** 진단에서 나온 약점을 메울 능력치. 있으면 이 능력치가 더 높은 후보를 앞에 둔다. */
  focus?: { label: string; abilities: string[] } | null;
}

export interface RecommendOutput {
  /** 선발 급여 합계. 모르는 선수가 있으면 null이고 한도를 판정할 수 없다. */
  salaryTotal: number | null;
  recommendations: Recommendation[];
  excludedBySalary: number;
  excludedByColor: number;
}

/**
 * 조건을 모두 통과한 후보를 점수 순으로 낸다. 강화 단계는 내 카드와 같다고 가정해 기본 OVR끼리 비교한다.
 * 점수 = OVR 상승 + 성향 능력치 상승 × 성향 강도 + 실전 평점 차이. 후보 표본이 적으면 평점을 넣지 않는다.
 */
export function recommendForSlot(input: RecommendInput): RecommendOutput {
  const { slot, lineup, salaryCap, color, styles, minAppearances } = input;
  const salaries = lineup.map((card) => card.salary);
  const salaryTotal = salaries.some((salary) => salary === null) ? null : salaries.reduce<number>((sum, salary) => sum + (salary ?? 0), 0);
  const family = positionFamily(slot.position);
  const inLineup = new Set(lineup.map((card) => card.spid));
  // 같은 선수의 다른 시즌 카드는 한 스쿼드에 함께 쓸 수 없다. spid 하위 6자리가 선수 코드다.
  const others = new Set(lineup.filter((card) => card.spid !== slot.spid).map((card) => card.spid % 1000000));

  let excludedBySalary = 0;
  let excludedByColor = 0;
  const recommendations: Recommendation[] = [];

  for (const candidate of input.candidates) {
    if (inLineup.has(candidate.spid) || others.has(candidate.spid % 1000000)) continue;
    if (candidate.mainPosition === null || !family.includes(candidate.mainPosition) || candidate.mainOvr === null || candidate.salary === null) continue;

    const salaryAfter = salaryTotal === null || slot.salary === null ? candidate.salary : salaryTotal - slot.salary + candidate.salary;
    if (salaryTotal !== null && salaryAfter > salaryCap) {
      excludedBySalary += 1;
      continue;
    }
    if (!keepsTeamColor(lineup, slot, candidate, color)) {
      excludedByColor += 1;
      continue;
    }

    // 주 포지션 값이 아니라 실제로 뛸 자리의 OVR끼리 비교한다.
    const mine = ovrAt(slot, slot.position);
    const theirs = ovrAt(candidate, slot.position);
    const ovrGain = mine === null || theirs === null ? 0 : theirs - mine;
    let styleGain = 0;
    const reasons: string[] = [];
    const lineAbilities = STYLE_ABILITIES[lineOf(slot.position)];
    for (const style of styles) {
      const keys = lineAbilities[style.key];
      if (!keys) continue;
      const myAbility = abilityAverage(slot, keys);
      const theirAbility = abilityAverage(candidate, keys);
      if (myAbility === null || theirAbility === null) continue;
      const gain = (theirAbility - myAbility) * Math.min(style.ratio, 2);
      styleGain += gain;
      if (theirAbility - myAbility >= 2) reasons.push(`${STYLE_LABELS[style.key]} 관련 능력치 +${(theirAbility - myAbility).toFixed(0)}`);
    }

    let focusGain = 0;
    if (input.focus) {
      const myAbility = abilityAverage(slot, input.focus.abilities);
      const theirAbility = abilityAverage(candidate, input.focus.abilities);
      if (myAbility !== null && theirAbility !== null) {
        focusGain = theirAbility - myAbility;
        if (focusGain >= 2) reasons.unshift(`${input.focus.label} 능력치 +${focusGain.toFixed(0)}`);
      }
    }

    const grade = slot.grade === null ? null : String(slot.grade);
    const priceAtGrade = grade === null ? null : candidate.prices[grade] ?? null;
    const hasRating = candidate.appearances >= minAppearances && candidate.avgRating !== null;
    const score = ovrGain + styleGain / Math.max(styles.length, 1) + focusGain * FOCUS_WEIGHT + (hasRating ? (candidate.avgRating! - 6.5) * 3 : 0);
    if (ovrGain < -MAX_OVR_LOSS || (ovrGain <= 0 && styleGain <= 0 && focusGain <= 0)) continue;
    if (ovrGain !== 0) reasons.unshift(`이 자리 OVR ${ovrGain > 0 ? "+" : ""}${ovrGain}`);
    if (hasRating) reasons.push(`실전 평점 ${candidate.avgRating!.toFixed(2)} (${candidate.appearances}회)`);

    recommendations.push({ candidate, ovrGain, styleGain, score, priceAtGrade, salaryAfter, reasons });
  }

  recommendations.sort((a, b) => b.score - a.score);
  return { salaryTotal, recommendations: recommendations.slice(0, input.limit ?? 3), excludedBySalary, excludedByColor };
}

const ALL_STATS = /^전체 능력치\s*\+(\d+)$/;

/** 효과 문구에서 '전체 능력치 +N'만 더한다. 개별 능력치 효과는 자리 OVR에 그대로 옮길 수 없어 빼 둔다. */
export function allStatBonus(effects: string[]): number {
  return effects.reduce((sum, effect) => sum + Number(ALL_STATS.exec(effect.trim())?.[1] ?? 0), 0);
}

export interface LineupEntry {
  final: number | null;
  card: Card | undefined;
}

/**
 * 팀 OVR = 선발마다 (최종 OVR + 소속된 활성 팀컬러의 '전체 능력치' 합)의 평균.
 * 팀컬러는 정한 인원을 채운 단계만 활성화되고, 효과는 그 팀컬러에 소속된 선수만 받는다. 여러 팀컬러에 소속되면 모두 더한다.
 */
export function teamOvrWithColors(entries: LineupEntry[], rules: TeamColorRule[]): number | null {
  const active = activeTeamColors(entries.flatMap((entry) => (entry.card ? [entry.card] : [])), rules);
  const values = entries
    .filter((entry) => entry.final !== null)
    .map((entry) => entry.final! + (entry.card ? active.filter((color) => matchesColor(entry.card!, color)).reduce((sum, color) => sum + allStatBonus(color.effects), 0) : 0));
  return values.length === 0 ? null : Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100) / 100;
}
