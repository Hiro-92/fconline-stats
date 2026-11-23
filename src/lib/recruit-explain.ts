// 영입 권유 한 건의 설명: 추천 이유, 예상되는 변화, 감수할 점, 근거 신뢰도.
// 좋다/나쁘다로 자르지 않고, 내 팀의 문제와 후보의 강점(능력치·특성·실전 기록)을 이어서 말한다.
// 능력치와 특성의 연결은 게임 지식에 따른 기준이고, 실전 기록은 이 서비스가 수집한 경기 기준이다.
import { ABILITY_GROUPS } from "./ability-labels";
import { ovrAt, STYLE_LABELS, type Candidate, type LineupCard, type StyleKey } from "./recommendation";

export interface TraitInfo {
  description: string;
  isAi: boolean;
}

/** 한 역할에서의 실전 기록(경기당 평균, *Rate는 %) */
export interface RoleStatsLike {
  spid: number;
  season: string | null;
  apps: number;
  /** 이 기록을 만든 구단주 수 */
  users: number;
  /** 같은 경기 같은 팀 동료(본인 제외) 평균 평점과의 차이 */
  teamGap: number | null;
  rating: number | null;
  goals: number | null;
  assists: number | null;
  effectiveShots: number | null;
  passRate: number | null;
  mistakes: number | null;
  dribbleRate: number | null;
  dribbles: number | null;
  defActions: number | null;
  aerialRate: number | null;
  aerials: number | null;
}

export interface ExplainInput {
  slot: LineupCard;
  candidate: Candidate;
  /** 진단에서 나온 약점을 메울 능력치 묶음 */
  focus: { label: string; abilities: string[] } | null;
  styles: { key: StyleKey; ratio: number }[];
  traits: Record<string, TraitInfo>;
  stats: { cards: RoleStatsLike[]; mine: RoleStatsLike | null; base: RoleStatsLike | null };
  /** 50 공식경기, 52 감독모드. 평점 차이를 보정하는 기준이 모드마다 다르다(CARD_GAP_PRIOR). */
  matchType: number;
}

export type Confidence = "high" | "mid" | "low";

export interface RecruitExplanation {
  reasons: string[];
  changes: string[];
  tradeoffs: string[];
  /** 후보가 이 역할에서 다른 구단주에게 쓰인 경기 수와 그에 따른 근거 신뢰도 */
  confidence: { level: Confidence; apps: number; users: number };
  /** 같은 선수의 다른 시즌 카드 실전 기록(10경기·2명 이상, 많이 쓰인 순 최대 2개). current는 지금 그 자리에 쓰는 카드다. */
  seasons: { season: string; apps: number; users: number; rating: number; current: boolean }[];
}

/** 실전 기록을 근거로 쓰는 최소 경기 수와 구단주 수. 이보다 적으면 능력치·특성으로만 설명한다. */
export const MIN_STATS_APPS = 10;
/** 한 구단주의 기록은 카드보다 그 사람의 실력·습관을 보여 주므로 쓰지 않는다. */
export const MIN_STATS_USERS = 2;
const HIGH_APPS = 50;
const HIGH_USERS = 5;
const MID_APPS = 20;
const MID_USERS = 3;

/** 실전 기록을 근거로 쓸 만한가 */
export const usable = (row: RoleStatsLike | null | undefined): row is RoleStatsLike => Boolean(row) && row!.apps >= MIN_STATS_APPS && row!.users >= MIN_STATS_USERS;

/**
 * 같은 역할 안에서 카드 사이의 실제 차이(tau)와 출전 한 번의 팀 동료 대비 평점 변동(sd). 키는 matchType이다.
 * 2026-11-23 검증(docs/diagnosis-stability.md): 카드 기록을 쓴 구단주로 둘로 나누면 두 그룹 값의 상관이
 * 공식경기 0.11~0.20, 감독모드 0 근처였다. 원래 값이 ±0.15 이상인 카드가 다른 그룹에서도 같은 방향인 비율은 50~58%였고,
 * 아래 기준으로 평균 쪽으로 당긴 값이 ±0.15 이상인 카드는 공식경기에서 65~71%였다.
 */
export const CARD_GAP_PRIOR: Record<number, { tau: number; sd: number }> = {
  50: { tau: 0.208, sd: 0.876 },
  52: { tau: 0.106, sd: 0.752 },
};

/** 같은 역할 평균과의 평점 차이를 출전 수만큼만 믿고 0 쪽으로 당긴다(empirical Bayes). 기준이 없는 모드는 0이다. */
export function shrinkCardGap(edge: number, apps: number, matchType: number): number {
  const prior = CARD_GAP_PRIOR[matchType];
  if (!prior || apps <= 0) return 0;
  const tau2 = prior.tau * prior.tau;
  return (edge * tau2) / (tau2 + (prior.sd * prior.sd) / apps);
}

/** 두 기록의 평점 차이. 둘 다 팀 동료 대비 값이 있으면 그것으로, 없으면 평점 그대로 비교한다. */
function ratingEdge(a: RoleStatsLike, b: RoleStatsLike): number | null {
  if (a.teamGap !== null && b.teamGap !== null) return a.teamGap - b.teamGap;
  return a.rating !== null && b.rating !== null ? a.rating - b.rating : null;
}

/**
 * 같은 선수의 다른 시즌 카드인데, 이 역할의 실전 평점이 지금 카드보다 높지 않으면 true(추천에서 뺀다).
 * 지금 카드의 기록은 다른 구단주 기록을 먼저 쓰고, 모자라면 내 기록을 쓴다. 양쪽 모두 MIN_STATS_APPS 이상일 때만 판단한다.
 */
export function worseSamePlayer(slot: LineupCard, candidate: Candidate, stats: ExplainInput["stats"]): boolean {
  if (candidate.spid === slot.spid || candidate.spid % 1000000 !== slot.spid % 1000000) return false;
  const theirs = stats.cards.find((row) => row.spid === candidate.spid);
  if (!usable(theirs)) return false;
  const others = stats.cards.find((row) => row.spid === slot.spid);
  const current = usable(others) ? others : stats.mine && stats.mine.apps >= MIN_STATS_APPS ? stats.mine : null;
  if (!current) return false;
  const edge = ratingEdge(theirs, current);
  return edge !== null && edge <= 0;
}

/**
 * 실전 기록(이 역할, MIN_STATS_APPS경기·MIN_STATS_USERS명 이상)이 없는 후보에 주는 감점. 점수 단위는 이 자리 OVR 1이다.
 * 능력치로만 좋아 보이는 카드가 실제로 검증된 카드보다 앞서지 않게 한다. OVR이 이만큼보다 더 높으면 그래도 앞선다.
 */
export const NO_EVIDENCE_PENALTY = 3;

/**
 * 추천 후보를 실전 근거까지 반영해 다시 줄 세운다.
 * 1) 같은 선수의 다른 시즌 카드가 실전 기록에서 지금 카드보다 낫지 않으면 뺀다(worseSamePlayer).
 * 2) 이 역할의 실전 기록이 없는 후보는 NO_EVIDENCE_PENALTY만큼 감점한다. 점수가 같으면 원래 순서를 지킨다.
 */
export function rankByEvidence<T extends { candidate: Candidate; score: number }>(slot: LineupCard, recommendations: T[], stats: ExplainInput["stats"], limit: number): T[] {
  return recommendations
    .filter((recommendation) => !worseSamePlayer(slot, recommendation.candidate, stats))
    .map((recommendation, index) => ({
      recommendation,
      index,
      adjusted: recommendation.score - (usable(stats.cards.find((row) => row.spid === recommendation.candidate.spid)) ? 0 : NO_EVIDENCE_PENALTY),
    }))
    .sort((a, b) => b.adjusted - a.adjusted || a.index - b.index)
    .slice(0, limit)
    .map(({ recommendation }) => recommendation);
}

const ABILITY_LABELS: Record<string, string> = Object.fromEntries(ABILITY_GROUPS.flatMap((group) => group.items.map((item) => [item.key, item.label])));

type Line = "GK" | "DF" | "MF" | "FW";

function lineOf(position: number): Line {
  if (position === 0) return "GK";
  if (position <= 8) return "DF";
  return position <= 19 ? "MF" : "FW";
}

type Role = "GK" | "CB" | "FB" | "DM" | "CM" | "AM" | "WIDE" | "FW";

/** 자리 코드 → 역할. 미드필더를 하나로 보면 공격형 미드필더에게 태클을 강점으로 말하게 되어 나눈다. */
function roleOf(position: number): Role {
  if (position === 0) return "GK";
  if ([1, 4, 5, 6].includes(position)) return "CB";
  if (position <= 8) return "FB";
  if (position <= 11) return "DM";
  if ([12, 16, 23, 27].includes(position)) return "WIDE";
  if (position <= 15) return "CM";
  if (position <= 19) return "AM";
  return "FW";
}

/** 역할마다 체감에 크게 닿는 능력치. 게임 지식에 따른 기준이다. */
const ROLE_ABILITIES: Record<Role, string[]> = {
  GK: ["gkdiving", "gkhandling", "gkreflexes", "gkpositioning", "gkkicking"],
  CB: ["marking", "standingtackle", "slidingtackle", "interceptions", "headingaccuracy", "strength", "jumping", "sprintspeed", "reactions"],
  FB: ["sprintspeed", "acceleration", "standingtackle", "marking", "interceptions", "crossing", "stamina", "shortpassing"],
  DM: ["interceptions", "standingtackle", "marking", "strength", "shortpassing", "longpassing", "stamina", "reactions"],
  CM: ["shortpassing", "vision", "longpassing", "ballcontrol", "dribbling", "interceptions", "stamina", "reactions", "composure"],
  AM: ["vision", "shortpassing", "ballcontrol", "dribbling", "agility", "composure", "longshots", "finishing", "reactions"],
  WIDE: ["acceleration", "sprintspeed", "dribbling", "ballcontrol", "agility", "crossing", "finishing", "shortpassing"],
  FW: ["finishing", "positioning", "composure", "ballcontrol", "dribbling", "acceleration", "sprintspeed", "shotpower", "headingaccuracy", "reactions"],
};

/** 내 플레이 성향과 잘 맞는 특성. 게임 지식에 따른 기준이다. */
const STYLE_TRAITS: Partial<Record<StyleKey, string[]>> = {
  through: ["라인 브레이커", "플레이 메이커", "패스 마스터"],
  direct: ["라인 브레이커", "스피드 드리블러", "스피드스터"],
  long: ["긴 패스 선호", "얼리 크로스 선호", "커맨더"],
  dribble: ["테크니컬 드리블러", "스피드 드리블러", "화려한 개인기", "트릭스터"],
  longShot: ["중거리 슛 선호", "예리한 감아차기", "레이저 슈터"],
  heading: ["파워 헤더", "크로스 포쳐", "타이탄"],
  tackle: ["슬라이딩 태클 선호", "체이서", "와일드 태클러", "블로커"],
};

/**
 * '(AI)' 표시는 없지만 경기 중 움직임·플레이를 바꾸는 특성. 설명은 게임 안 설명을 그대로 보여 준다.
 * 예: 라인 브레이커 = 오프 더 볼 움직임으로 최종 수비 라인을 무너뜨림(침투), 체이서 = 역습하는 상대를 더 빨리 추격.
 */
const MOVEMENT_TRAITS = new Set(["라인 브레이커", "체이서", "크로스 포쳐", "타이탄", "스피드스터", "블로커", "2개의 심장", "커맨더", "패스 마스터", "파워 헤더"]);
/** 체감상 단점이 될 수 있는 특성. 감수할 점으로 보여 준다. */
const DRAWBACK_TRAITS = new Set(["유리몸", "개인 플레이 선호", "트러블 메이커"]);

const notable = (trait: string, traits: Record<string, TraitInfo>) => !DRAWBACK_TRAITS.has(trait) && (Boolean(traits[trait]?.isAi) || MOVEMENT_TRAITS.has(trait));

const perGame = (value: number) => `${value.toFixed(2)}회`;
const percent = (value: number) => `${value.toFixed(1)}%`;

function describe(trait: string, info: TraitInfo | undefined): string {
  const text = info?.description.replace(/^\(AI\)\s*/, "").trim();
  return text ? `${trait}: ${text}` : trait;
}

function abilityGains(slot: LineupCard, candidate: Candidate, keys: string[]) {
  return keys
    .map((key) => ({ key, mine: slot.abilities[key], theirs: candidate.abilities[key] }))
    .filter((row): row is { key: string; mine: number; theirs: number } => row.mine !== undefined && row.theirs !== undefined)
    .map((row) => ({ key: row.key, gain: row.theirs - row.mine }));
}

const gainText = (rows: { key: string; gain: number }[]) => rows.map((row) => `${ABILITY_LABELS[row.key] ?? row.key} ${row.gain > 0 ? "+" : "−"}${Math.abs(row.gain)}`).join(", ");

interface Metric {
  key: keyof RoleStatsLike;
  label: string;
  higherIsBetter: boolean;
  rate: boolean;
  /** 이 값이 의미 있으려면 필요한 시도 수 */
  needs?: (stats: RoleStatsLike) => boolean;
}

const METRICS: Record<Line, Metric[]> = {
  GK: [],
  DF: [
    { key: "defActions", label: "경기당 태클·가로채기", higherIsBetter: true, rate: false },
    { key: "aerialRate", label: "공중볼 경합 성공률", higherIsBetter: true, rate: true, needs: (s) => (s.aerials ?? 0) >= 1 },
    { key: "passRate", label: "패스 성공률", higherIsBetter: true, rate: true },
    { key: "mistakes", label: "경기당 미스", higherIsBetter: false, rate: false },
  ],
  MF: [
    { key: "passRate", label: "패스 성공률", higherIsBetter: true, rate: true },
    { key: "mistakes", label: "경기당 미스", higherIsBetter: false, rate: false },
    { key: "defActions", label: "경기당 태클·가로채기", higherIsBetter: true, rate: false },
    { key: "assists", label: "경기당 도움", higherIsBetter: true, rate: false },
    { key: "effectiveShots", label: "경기당 유효 슈팅", higherIsBetter: true, rate: false },
  ],
  FW: [
    { key: "effectiveShots", label: "경기당 유효 슈팅", higherIsBetter: true, rate: false },
    { key: "goals", label: "경기당 득점", higherIsBetter: true, rate: false },
    { key: "dribbleRate", label: "드리블 성공률", higherIsBetter: true, rate: true, needs: (s) => (s.dribbles ?? 0) >= 3 },
    { key: "mistakes", label: "경기당 미스", higherIsBetter: false, rate: false },
  ],
};

/** 같은 자리 평균보다 이만큼 좋거나 나쁠 때만 말한다. 비율은 %p, 경기당 값은 상대 비율이다. */
const RATE_GAP = 2;
/** 팀 동료 대비 평점이 같은 자리 평균과 (보정한 값으로) 이만큼 다를 때만 말한다. */
const RATING_GAP = 0.15;
const RELATIVE_GAP = 0.1;

function compare(metric: Metric, value: number, base: number): number {
  const diff = metric.higherIsBetter ? value - base : base - value;
  if (metric.rate) return diff / RATE_GAP;
  return base === 0 ? 0 : diff / base / RELATIVE_GAP;
}

export function explainRecommendation(input: ExplainInput): RecruitExplanation {
  const { slot, candidate, focus, styles, traits, stats, matchType } = input;
  const line = lineOf(slot.position);
  const reasons: string[] = [];
  const changes: string[] = [];
  const tradeoffs: string[] = [];

  // ---------- 추천 이유 ----------
  const used = new Set<string>();
  if (focus) {
    const rows = abilityGains(slot, candidate, focus.abilities).filter((row) => row.gain >= 2).sort((a, b) => b.gain - a.gain).slice(0, 3);
    if (rows.length > 0) {
      reasons.push(`진단에서 부족했던 부분(${focus.label})을 메웁니다: ${gainText(rows)}`);
      rows.forEach((row) => used.add(row.key));
    }
  }
  const strengths = abilityGains(slot, candidate, ROLE_ABILITIES[roleOf(slot.position)]).filter((row) => row.gain >= 3 && !used.has(row.key)).sort((a, b) => b.gain - a.gain).slice(0, 3);
  if (strengths.length > 0) reasons.push(`이 자리에서 체감이 큰 능력치가 높습니다: ${gainText(strengths)}`);

  const mine = new Set(slot.traits ?? []);
  const theirs = candidate.traits ?? [];
  const styleMatch = (trait: string) => styles.find((style) => STYLE_TRAITS[style.key]?.includes(trait));
  // 새로 생기는 특성 중 움직임을 바꾸는 것(AI 특성, 침투·추격 같은 특성)과 내 성향에 맞는 것만 이유로 쓴다. 성향에 맞는 것을 먼저.
  const newTraits = theirs
    .filter((trait) => !mine.has(trait) && !DRAWBACK_TRAITS.has(trait) && (notable(trait, traits) || styleMatch(trait)))
    .sort((a, b) => Number(Boolean(styleMatch(b))) - Number(Boolean(styleMatch(a))));
  for (const trait of newTraits.slice(0, 2)) {
    const style = styleMatch(trait);
    reasons.push(`${describe(trait, traits[trait])}${style ? ` 내 ${STYLE_LABELS[style.key]} 성향(평균의 ${style.ratio.toFixed(1)}배)과 맞습니다.` : ""}`);
  }
  if (reasons.length === 0) {
    const mineOvr = ovrAt(slot, slot.position);
    const theirOvr = ovrAt(candidate, slot.position);
    if (mineOvr !== null && theirOvr !== null && theirOvr > mineOvr) reasons.push(`이 자리 OVR이 ${theirOvr - mineOvr} 높아 전반적인 보강입니다.`);
  }

  // ---------- 예상되는 변화 ----------
  const card = stats.cards.find((row) => row.spid === candidate.spid) ?? null;
  const apps = card?.apps ?? 0;
  const users = card?.users ?? 0;
  const base = stats.base;
  if (usable(card) && base) {
    // 평점은 팀 동료 대비 값으로 비교한다. 잘하는 구단주가 쓴 카드는 팀 전체 평점이 함께 높아서, 평점 그대로 비교하면 카드가 좋아 보인다.
    // 그래도 카드 사이 차이는 출전마다의 변동에 비해 작아서, 출전 수만큼만 믿고 평균 쪽으로 당긴 값으로 말할지 정한다(CARD_GAP_PRIOR).
    // 팀 동료 대비 값이 없으면 보정 기준이 없으므로 평점 문장을 내지 않는다.
    if (card.teamGap !== null && base.teamGap !== null) {
      const signed = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}`;
      const shrunk = shrinkCardGap(card.teamGap - base.teamGap, card.apps, matchType);
      const text = `팀 동료보다 평점 ${signed(card.teamGap)} · 같은 자리 평균 ${signed(base.teamGap)} (출전 수로 보정한 차이 ${signed(shrunk)})`;
      if (shrunk >= RATING_GAP) changes.push(text);
      else if (shrunk <= -RATING_GAP) tradeoffs.push(text);
    }
    const scored = METRICS[line]
      .filter((metric) => (!metric.needs || (metric.needs(card) && metric.needs(base))) && card[metric.key] !== null && base[metric.key] !== null)
      .map((metric) => ({ metric, score: compare(metric, Number(card[metric.key]), Number(base[metric.key])) }));
    const show = (metric: Metric) => {
      const format = metric.rate ? percent : perGame;
      const mineValue = stats.mine && stats.mine.apps >= MIN_STATS_APPS ? stats.mine[metric.key] : null;
      return `${metric.label} ${format(Number(card[metric.key]))} · 같은 자리 평균 ${format(Number(base[metric.key]))}${mineValue !== null ? ` (지금 내 기록 ${format(Number(mineValue))})` : ""}`;
    };
    scored.filter((row) => row.score >= 1).sort((a, b) => b.score - a.score).slice(0, 3).forEach((row) => changes.push(show(row.metric)));
    scored.filter((row) => row.score <= -1).sort((a, b) => a.score - b.score).slice(0, 1).forEach((row) => tradeoffs.push(show(row.metric)));
  }

  // ---------- 감수할 점 ----------
  const drops = abilityGains(slot, candidate, ROLE_ABILITIES[roleOf(slot.position)]).filter((row) => row.gain <= -3).sort((a, b) => a.gain - b.gain).slice(0, 2);
  if (drops.length > 0) tradeoffs.push(`지금 선수보다 낮은 능력치: ${gainText(drops)}`);
  if (line !== "GK" && slot.weakFoot && candidate.weakFoot && candidate.weakFoot < slot.weakFoot) tradeoffs.push(`약발 ${slot.weakFoot} → ${candidate.weakFoot}`);
  if ((line === "MF" || line === "FW") && slot.skillMoves && candidate.skillMoves && candidate.skillMoves < slot.skillMoves) tradeoffs.push(`개인기 ${slot.skillMoves}성 → ${candidate.skillMoves}성`);
  if ((line === "DF" || line === "FW") && slot.heightCm && candidate.heightCm && slot.heightCm - candidate.heightCm >= 5) tradeoffs.push(`키 ${slot.heightCm}cm → ${candidate.heightCm}cm (공중볼 경합에 불리할 수 있음)`);
  const drawbacks = theirs.filter((trait) => DRAWBACK_TRAITS.has(trait) && !mine.has(trait));
  if (drawbacks.length > 0) tradeoffs.push(`주의할 특성: ${drawbacks.map((trait) => describe(trait, traits[trait])).join(" / ")}`);
  const lost = [...mine].filter((trait) => notable(trait, traits) && !theirs.includes(trait));
  if (lost.length > 0) tradeoffs.push(`지금 선수의 특성이 없어집니다: ${lost.slice(0, 2).map((trait) => describe(trait, traits[trait])).join(" / ")}`);

  // ---------- 신뢰도와 다른 시즌 ----------
  const level: Confidence = apps >= HIGH_APPS && users >= HIGH_USERS ? "high" : apps >= MID_APPS && users >= MID_USERS ? "mid" : "low";
  const seasons = stats.cards
    .filter((row) => row.spid !== candidate.spid && row.spid % 1000000 === candidate.spid % 1000000 && usable(row) && row.rating !== null && row.season)
    .sort((a, b) => b.apps - a.apps)
    .slice(0, 2)
    .map((row) => ({ season: row.season!, apps: row.apps, users: row.users, rating: row.rating!, current: row.spid === slot.spid }));

  return { reasons: reasons.slice(0, 3), changes, tradeoffs: tradeoffs.slice(0, 3), confidence: { level, apps, users }, seasons };
}

export const CONFIDENCE_LABELS: Record<Confidence, string> = { high: "높음", mid: "보통", low: "낮음" };
