// 실점 진단과 그 결과로 내는 영입·전술 권유의 순수 로직. 서버와 클라이언트 양쪽에서 쓴다.
// 권유는 진단 지표에서 규칙으로 고른 후보다. 경기 기록과 전술 사이의 인과를 검증한 값이 아니다.
import type { PositionMistake } from "./official";
import { ovrAt, type LineupCard } from "./recommendation";

export type ConcededKey =
  | "conceded"
  | "oppEffective"
  | "oppBoxShots"
  | "concededInBox"
  | "oppOutShots"
  | "concededOutBox"
  | "concededHeading"
  | "oppThrough"
  | "lateConceded"
  | "oppPossession"
  | "tackleRate"
  | "allowedFinishing";

export type ConcededGroup = "where" | "when" | "how";

export interface ConcededSide {
  games: number;
  concededTotal: number;
  oppEffectiveTotal: number;
  /** 경기당 평균. 유효 슈팅당 실점(allowedFinishing)은 합계로 낸 비율(%)이다. */
  means: Partial<Record<ConcededKey, number | null>>;
  sds: Partial<Record<ConcededKey, number | null>>;
}

export interface ConcededProfile {
  mine: ConcededSide | null;
  base: ConcededSide | null;
}

export const CONCEDED_LABELS: Record<ConcededKey, string> = {
  conceded: "경기당 실점",
  oppEffective: "상대 유효 슈팅",
  oppBoxShots: "박스 안 슈팅 허용",
  concededInBox: "박스 안 실점",
  oppOutShots: "중거리 슈팅 허용",
  concededOutBox: "중거리 실점",
  concededHeading: "헤딩 실점",
  oppThrough: "상대 스루패스 성공",
  lateConceded: "75분 이후 실점",
  oppPossession: "상대 점유율(%)",
  tackleRate: "내 태클 성공률(%)",
  allowedFinishing: "유효 슈팅 대비 실점(%)",
};

const GROUPS: Record<ConcededKey, ConcededGroup> = {
  conceded: "where",
  oppEffective: "how",
  oppBoxShots: "where",
  concededInBox: "where",
  oppOutShots: "where",
  concededOutBox: "where",
  concededHeading: "where",
  oppThrough: "how",
  lateConceded: "when",
  oppPossession: "how",
  tackleRate: "how",
  allowedFinishing: "how",
};

/** 판정할 지표의 순서. 경기당 실점은 머리 숫자로 따로 보여 주므로 판정 목록에 넣지 않는다. */
export const FINDING_KEYS: ConcededKey[] = [
  "concededInBox",
  "oppBoxShots",
  "concededOutBox",
  "oppOutShots",
  "concededHeading",
  "lateConceded",
  "oppThrough",
  "oppEffective",
  "oppPossession",
  "tackleRate",
  "allowedFinishing",
];

/**
 * 표에는 보여 주지만 '나쁨'으로 판정하지 않는 지표. 판정하지 않으므로 영입·전술 권유의 근거도 되지 않는다.
 * 2026-11-22 안정성 검증(docs/diagnosis-stability.md): 같은 구단주의 경기를 둘로 나눴을 때 두 절반의 z 상관이
 * 헤딩 실점 0.21 / −0.04, 중거리 실점 0.06 / 0.03(공식경기 번갈아 / 앞·뒤)으로 재현되지 않았다.
 * 경기당 0~1골인 드문 사건이라 구단주당 20~50경기로는 우연과 구분되지 않는다.
 */
export const UNJUDGED_KEYS: ConcededKey[] = ["concededHeading", "concededOutBox"];

/**
 * 모드마다 더 빼는 지표. 2026-11-23 보정 실험(docs/diagnosis-stability.md)에서 30경기 기준 신뢰도
 * (구단주 값 중 실제 차이의 비율)가 0에 가까웠다: 공식경기 75분 이후 실점 0.00~0.13, 감독모드 박스 안 실점 0.00~0.13.
 * 키는 matchType(50 공식경기, 52 감독모드)이다.
 */
export const MODE_UNJUDGED_KEYS: Record<number, ConcededKey[]> = {
  50: ["lateConceded"],
  52: ["concededInBox"],
};

/** 이 모드에서 판정하지 않는 지표. 모드를 모르면 공통 목록만 쓴다. */
export function unjudgedKeys(matchType?: number): ConcededKey[] {
  return [...UNJUDGED_KEYS, ...(matchType === undefined ? [] : (MODE_UNJUDGED_KEYS[matchType] ?? []))];
}

/** 값이 높을수록 좋은 지표 */
const HIGHER_IS_BETTER: ConcededKey[] = ["tackleRate"];

export const MIN_CONCEDED_GAMES = 10;
export const MIN_CONCEDED_BASE = 30;
/** 같은 구간 비교와 같은 기준이다. 차이가 표준오차의 2.5배 이상이어야 뚜렷하다고 본다. */
const CLEAR_Z = 2.5;

/** 비율(%) 지표. 최소 차이를 %p로 본다. */
const PERCENT_KEYS: ConcededKey[] = ["oppPossession", "tackleRate", "allowedFinishing"];
/** 비율 지표는 기준보다 5%p 이상 나빠야 의미 있는 차이로 본다. */
export const MIN_GAP_POINTS = 5;
/** 경기당 지표는 기준보다 20% 이상 나빠야 의미 있는 차이로 본다. */
export const MIN_GAP_RATIO = 0.2;

/**
 * 표본 오차를 넘었더라도 차이가 너무 작으면 권유의 근거로 쓰지 않는다.
 * 점유율처럼 경기마다 변동이 작은 지표는 2%p 차이도 통계적으로는 뚜렷하게 나와서, 크기 기준을 함께 본다.
 */
function largeEnough(key: ConcededKey, mine: number, base: number): boolean {
  const gap = (HIGHER_IS_BETTER.includes(key) ? -1 : 1) * (mine - base);
  if (PERCENT_KEYS.includes(key)) return gap >= MIN_GAP_POINTS;
  return base > 0 ? gap / base >= MIN_GAP_RATIO : gap > 0;
}

export interface ConcededFinding {
  key: ConcededKey;
  group: ConcededGroup;
  label: string;
  mine: number;
  base: number;
  /** 나쁜 쪽으로 몇 표준오차 벌어졌나. 양수가 나쁨이다. */
  z: number | null;
  /** 표본 오차를 넘고, 차이도 최소 크기(비율 5%p, 경기당 20%) 이상으로 나쁜가 */
  worse: boolean;
  /** 판정하는 지표인가. 재현되지 않는 지표(unjudgedKeys)는 false이고 worse도 늘 false다. */
  judged: boolean;
}

export function comparable(profile: ConcededProfile): boolean {
  return (profile.mine?.games ?? 0) >= MIN_CONCEDED_GAMES && (profile.base?.games ?? 0) >= MIN_CONCEDED_BASE;
}

function zOf(key: ConcededKey, mine: ConcededSide, base: ConcededSide): number | null {
  const a = mine.means[key];
  const b = base.means[key];
  if (a === null || a === undefined || b === null || b === undefined) return null;
  const sign = HIGHER_IS_BETTER.includes(key) ? -1 : 1;
  if (key === "allowedFinishing") {
    // 비율은 슈팅 하나를 시행으로 보는 이항 근사로 표준오차를 낸다.
    const p = b / 100;
    if (mine.oppEffectiveTotal === 0 || p <= 0 || p >= 1) return null;
    const se = 100 * Math.sqrt((p * (1 - p)) / mine.oppEffectiveTotal);
    return (sign * (a - b)) / se;
  }
  const sa = mine.sds[key];
  const sb = base.sds[key];
  if (sa === null || sa === undefined || sb === null || sb === undefined) return null;
  const se = Math.sqrt((sa * sa) / mine.games + (sb * sb) / base.games);
  if (se <= 0) return null;
  return (sign * (a - b)) / se;
}

/** 지표마다 내 값과 기준값을 비교한다. 뚜렷이 나쁜 지표를 나쁜 정도 순으로 먼저 둔다. */
export function buildFindings(profile: ConcededProfile, matchType?: number): ConcededFinding[] {
  if (!comparable(profile)) return [];
  const mine = profile.mine!;
  const base = profile.base!;
  const rows: ConcededFinding[] = [];
  const unjudged = unjudgedKeys(matchType);
  for (const key of FINDING_KEYS) {
    const a = mine.means[key];
    const b = base.means[key];
    if (a === null || a === undefined || b === null || b === undefined) continue;
    const z = zOf(key, mine, base);
    const judged = !unjudged.includes(key);
    rows.push({ key, group: GROUPS[key], label: CONCEDED_LABELS[key], mine: a, base: b, z, worse: judged && z !== null && z >= CLEAR_Z && largeEnough(key, a, b), judged });
  }
  return rows.sort((x, y) => Number(y.worse) - Number(x.worse) || (y.worse ? (y.z ?? 0) - (x.z ?? 0) : 0));
}

// ---------- 영입 권유 ----------

/** 영입 후보를 고를 때 더 볼 능력치. 게임 지식에 따른 기준이다. */
export interface RecruitFocus {
  label: string;
  abilities: string[];
}

export interface RecruitTarget {
  slot: LineupCard;
  reason: string;
  focus: RecruitFocus | null;
  /** 이 권유를 낸 진단 지표. 없으면 OVR이 낮은 자리라서 고른 것이다. */
  source: ConcededKey | "mistakes" | "ovr";
}

const CENTER_BACKS = [1, 4, 5, 6];
const DEFENSIVE_MIDS = [9, 10, 11, 13, 14, 15];
const FULL_BACKS = [2, 3, 7, 8];

const FOCUS: Record<"aerial" | "boxDefense" | "pace" | "screen" | "keeper", RecruitFocus> = {
  aerial: { label: "제공권", abilities: ["headingaccuracy", "jumping", "strength"] },
  boxDefense: { label: "박스 안 수비", abilities: ["standingtackle", "marking", "reactions"] },
  pace: { label: "뒷공간 커버", abilities: ["sprintspeed", "acceleration", "interceptions"] },
  screen: { label: "중원 차단", abilities: ["interceptions", "standingtackle", "marking"] },
  keeper: { label: "선방", abilities: ["gkdiving", "gkreflexes", "gkpositioning", "gkhandling"] },
};

/** 경기당 값은 작아서 소수 둘째 자리까지, 10 이상(비율 %)은 첫째 자리까지 쓴다. */
export function formatConceded(value: number): string {
  return Math.abs(value) >= 10 ? value.toFixed(1) : value.toFixed(2);
}

const one = formatConceded;

/**
 * 진단 지표마다 어느 자리를 어떤 능력치로 보강할지. 위에서부터 먼저 고른다.
 * 헤딩·중거리 실점 규칙은 판정 제외(UNJUDGED_KEYS) 중이라 지금은 쓰이지 않는다. 표본이 쌓여 다시 판정하게 되면 그대로 살아난다.
 */
const RULES: { key: ConcededKey; positions: number[]; focus: RecruitFocus; text: (f: ConcededFinding) => string }[] = [
  { key: "concededHeading", positions: CENTER_BACKS, focus: FOCUS.aerial, text: (f) => `헤딩 실점이 경기당 ${one(f.mine)}골로 기준 ${one(f.base)}골보다 많습니다.` },
  { key: "allowedFinishing", positions: [0], focus: FOCUS.keeper, text: (f) => `상대 유효 슈팅의 ${one(f.mine)}%가 실점이 됩니다. 기준은 ${one(f.base)}%입니다.` },
  { key: "concededInBox", positions: CENTER_BACKS, focus: FOCUS.boxDefense, text: (f) => `박스 안 실점이 경기당 ${one(f.mine)}골로 기준 ${one(f.base)}골보다 많습니다.` },
  { key: "oppBoxShots", positions: CENTER_BACKS, focus: FOCUS.boxDefense, text: (f) => `박스 안 슈팅을 경기당 ${one(f.mine)}개 내줍니다. 기준은 ${one(f.base)}개입니다.` },
  { key: "oppThrough", positions: CENTER_BACKS, focus: FOCUS.pace, text: (f) => `상대 스루패스가 경기당 ${one(f.mine)}번 통합니다. 기준은 ${one(f.base)}번입니다.` },
  { key: "concededOutBox", positions: DEFENSIVE_MIDS, focus: FOCUS.screen, text: (f) => `중거리 실점이 경기당 ${one(f.mine)}골로 기준 ${one(f.base)}골보다 많습니다.` },
  { key: "oppOutShots", positions: DEFENSIVE_MIDS, focus: FOCUS.screen, text: (f) => `중거리 슈팅을 경기당 ${one(f.mine)}개 내줍니다. 기준은 ${one(f.base)}개입니다.` },
];

const MAX_TARGETS = 3;

function weakestAt(lineup: LineupCard[], positions: number[], taken: Set<number>): LineupCard | null {
  const pool = lineup.filter((card) => positions.includes(card.position) && !taken.has(card.position));
  if (pool.length === 0) return null;
  return pool.sort((a, b) => (ovrAt(a, a.position) ?? 999) - (ovrAt(b, b.position) ?? 999))[0];
}

/**
 * 보강할 자리를 고른다. 실점 진단에서 뚜렷이 나쁜 지표 → 미스가 뚜렷이 많은 자리 → OVR이 낮은 자리 순이다.
 * 같은 자리는 한 번만 고르고 최대 3자리다.
 */
export function recruitTargets(findings: ConcededFinding[], mistakes: PositionMistake[], lineup: LineupCard[]): RecruitTarget[] {
  const targets: RecruitTarget[] = [];
  const taken = new Set<number>();
  const push = (target: RecruitTarget) => {
    if (targets.length >= MAX_TARGETS || taken.has(target.slot.position)) return;
    taken.add(target.slot.position);
    targets.push(target);
  };
  const bad = new Map(findings.filter((f) => f.worse).map((f) => [f.key, f]));

  for (const rule of RULES) {
    const finding = bad.get(rule.key);
    if (!finding) continue;
    const slot = weakestAt(lineup, rule.positions, taken);
    if (slot) push({ slot, reason: rule.text(finding), focus: rule.focus, source: rule.key });
  }

  const byPosition = new Map(lineup.map((card) => [card.position, card]));
  for (const row of [...mistakes].filter((m) => m.clearlyHigh).sort((a, b) => (b.gap ?? 0) - (a.gap ?? 0))) {
    const slot = byPosition.get(row.position);
    if (slot) push({ slot, reason: `경기당 미스가 ${one(row.mistakes)}회로 같은 자리 평균 ${one(row.baseMistakes ?? 0)}회보다 뚜렷이 많습니다.`, focus: null, source: "mistakes" });
  }

  if (targets.length === 0) {
    for (const slot of lineup.filter((card) => ovrAt(card, card.position) !== null).sort((a, b) => ovrAt(a, a.position)! - ovrAt(b, b.position)!)) {
      push({ slot, reason: "뚜렷한 약점이 없어 이 자리 OVR이 낮은 선수부터 봅니다.", focus: null, source: "ovr" });
    }
  }
  return targets;
}

// ---------- 전술 권유 ----------

export type TacticArea = "team" | "player";

export interface TacticAdvice {
  area: TacticArea;
  /** 인게임 메뉴 이름. 예: 깊이, 수비 스타일 */
  menu: string;
  /** 개인 전술이면 대상 자리. 예: 풀백 */
  target?: string;
  change: string;
  why: string;
  /** 근거 지표가 얼마나 뚜렷한가. 같은 메뉴를 다르게 바꾸라는 권유가 겹치면 큰 쪽만 남긴다. */
  strength: number;
  /** 근거: 실점 지표, 수비 쪽 미스, 감독모드 플레이 스타일(manager-style.ts) */
  source: ConcededKey | "mistakes" | "style";
}

type Rule = Omit<TacticAdvice, "strength" | "source" | "why"> & { why: string };

/** 권유마다 앞에 붙이는 근거 문장. 겹친 권유가 빠져도 남은 권유만으로 이유를 알 수 있게 한다. */
const EVIDENCE: Partial<Record<ConcededKey, (f: ConcededFinding) => string>> = {
  oppThrough: (f) => `상대 스루패스가 경기당 ${one(f.mine)}번 통합니다(기준 ${one(f.base)}).`,
  oppBoxShots: (f) => `박스 안 슈팅을 경기당 ${one(f.mine)}개 내줍니다(기준 ${one(f.base)}).`,
  concededInBox: (f) => `박스 안 실점이 경기당 ${one(f.mine)}골입니다(기준 ${one(f.base)}).`,
  oppOutShots: (f) => `중거리 슈팅을 경기당 ${one(f.mine)}개 내줍니다(기준 ${one(f.base)}).`,
  concededOutBox: (f) => `중거리 실점이 경기당 ${one(f.mine)}골입니다(기준 ${one(f.base)}).`,
  concededHeading: (f) => `헤딩 실점이 경기당 ${one(f.mine)}골입니다(기준 ${one(f.base)}).`,
  lateConceded: (f) => `75분 이후 실점이 경기당 ${one(f.mine)}골입니다(기준 ${one(f.base)}).`,
  oppPossession: (f) => `상대 점유율이 평균 ${one(f.mine)}%입니다(기준 ${one(f.base)}%).`,
  tackleRate: (f) => `태클 성공률이 ${one(f.mine)}%입니다(기준 ${one(f.base)}%).`,
};

const TACTIC_RULES: Partial<Record<ConcededKey, Rule[]>> = {
  oppThrough: [
    { area: "team", menu: "깊이", change: "낮추기", why: "수비 라인을 내려 뒷공간을 줄입니다." },
    { area: "player", menu: "수비 시", target: "수비형 미드필더", change: "수비 가담", why: "패스 길목을 미드필더가 먼저 막게 합니다." },
  ],
  oppBoxShots: [
    { area: "team", menu: "수비 폭", change: "좁히기", why: "중앙 간격을 좁힙니다." },
    { area: "player", menu: "공격 시", target: "풀백", change: "공격 가담 자제", why: "풀백이 올라간 뒤 생기는 측면 뒷공간을 줄입니다." },
  ],
  concededInBox: [{ area: "team", menu: "수비 폭", change: "좁히기", why: "중앙 간격을 좁힙니다." }],
  oppOutShots: [
    { area: "team", menu: "수비 스타일", change: "볼 탈취 압박", why: "박스 앞에서 슈팅할 시간을 줄입니다." },
    { area: "player", menu: "수비 시", target: "중앙 미드필더", change: "수비 가담", why: "박스 앞 공간을 미드필더가 지키게 합니다." },
  ],
  concededOutBox: [
    { area: "team", menu: "수비 스타일", change: "볼 탈취 압박", why: "박스 앞에서 슈팅할 시간을 줄입니다." },
    { area: "player", menu: "수비 시", target: "중앙 미드필더", change: "수비 가담", why: "박스 앞 공간을 미드필더가 지키게 합니다." },
  ],
  concededHeading: [
    { area: "player", menu: "수비 시", target: "풀백", change: "수비 가담", why: "크로스를 올리는 선수를 풀백이 먼저 막게 합니다." },
    { area: "team", menu: "수비 폭", change: "좁히기", why: "박스 안 인원을 늘려 헤딩 경합에서 수적 우위를 둡니다." },
  ],
  lateConceded: [{ area: "team", menu: "수비 스타일", change: "균형", why: "전방 압박·지속적인 압박을 쓰고 있다면 체력 소모를 줄입니다." }],
  oppPossession: [
    { area: "team", menu: "빌드업 플레이", change: "느린 빌드업", why: "공을 오래 가져 상대 공격 시간을 줄입니다." },
    { area: "team", menu: "찬스 메이킹", change: "볼 점유", why: "급한 전진 패스로 공을 내주는 장면을 줄입니다." },
  ],
  tackleRate: [{ area: "team", menu: "수비 스타일", change: "후퇴", why: "무리한 경합보다 자리를 지키고 기다립니다." }],
};

const DEFENSIVE_POSITIONS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

/** 뚜렷이 나쁜 지표와 미스가 많은 수비 자리에서 전술 변경 후보를 낸다. 같은 메뉴(대상)에 다른 권유가 겹치면 근거가 더 뚜렷한 쪽만 남긴다. */
/**
 * 전술 권유. extra는 다른 진단(감독모드 플레이 스타일)에서 낸 권유이고, skip은 이 모드에서 쓰지 않을 실점 지표 규칙이다.
 * 감독모드는 점유율이 높을수록 승률이 낮았으므로(docs/diagnosis-stability.md) 상대 점유율의 "볼 점유" 규칙을 쓰지 않는다.
 */
export function tacticAdvice(findings: ConcededFinding[], mistakes: PositionMistake[], extra: TacticAdvice[] = [], skip: ConcededKey[] = []): TacticAdvice[] {
  const all: TacticAdvice[] = [...extra];
  for (const finding of findings.filter((f) => f.worse && !skip.includes(f.key))) {
    for (const rule of TACTIC_RULES[finding.key] ?? []) {
      all.push({ ...rule, why: `${EVIDENCE[finding.key]?.(finding) ?? ""} ${rule.why}`.trim(), strength: finding.z ?? 0, source: finding.key });
    }
  }
  const backline = mistakes.filter((row) => row.clearlyHigh && DEFENSIVE_POSITIONS.includes(row.position));
  if (backline.length > 0) {
    all.push({
      area: "team",
      menu: "빌드업 플레이",
      change: "롱볼",
      why: `수비 쪽 자리(${backline.length}곳)에서 미스가 뚜렷이 많습니다. 뒤에서 짧게 돌리다 뺏기는 장면을 줄입니다.`,
      strength: CLEAR_Z,
      source: "mistakes",
    });
  }

  const best = new Map<string, TacticAdvice>();
  for (const advice of all.sort((a, b) => b.strength - a.strength)) {
    const slot = `${advice.area}:${advice.menu}:${advice.target ?? ""}`;
    if (!best.has(slot)) best.set(slot, advice);
  }
  return [...best.values()];
}

export const TACTIC_AREA_LABELS: Record<TacticArea, string> = { team: "팀 전술", player: "개인 전술" };
export const GROUP_LABELS: Record<ConcededGroup, string> = { where: "어디서", when: "언제", how: "어떻게" };
