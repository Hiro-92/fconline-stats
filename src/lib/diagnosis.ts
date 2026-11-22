// 경기와 시즌 진단의 순수 로직. 서버와 클라이언트 양쪽에서 쓴다.
import type { PeerComparison, PeerMetricKey } from "./analytics";
import type { MatchSide, SquadPlayer } from "./queries";

export type PeerRowKey = PeerMetricKey | "win_rate" | "finishing" | "opp_finishing";

export interface PeerRow {
  key: PeerRowKey;
  me: number;
  peer: number;
  /** 표본 오차를 넘는 차이인가. 지표를 여러 개 보므로 기준을 2.5 표준오차로 높게 둔다. */
  clear: boolean;
  /** 나에게 유리한 차이면 "better", 불리하면 "worse", 좋고 나쁨을 정할 수 없으면 null */
  direction: "better" | "worse" | null;
}

export const PEER_MIN_Z = 2.5;

/** 수치가 높을수록 좋은 지표는 1, 낮을수록 좋은 지표는 -1, 좋고 나쁨이 없는 지표는 0이다. */
const PEER_SIGN: Record<PeerRowKey, 1 | -1 | 0> = {
  win_rate: 1,
  scored: 1,
  conceded: -1,
  shots: 1,
  effective: 1,
  opp_effective: -1,
  finishing: 1,
  opp_finishing: -1,
  possession: 0,
  pass_rate: 0,
  tackle: 0,
  fouls: -1,
};

const PEER_METRIC_ORDER: PeerMetricKey[] = ["scored", "conceded", "shots", "effective", "opp_effective", "possession", "pass_rate", "tackle", "fouls"];

function makePeerRow(key: PeerRowKey, me: number, peer: number, standardError: number): PeerRow {
  const clear = standardError > 0 && Math.abs(me - peer) / standardError >= PEER_MIN_Z;
  const sign = PEER_SIGN[key];
  const direction = !clear || sign === 0 || me === peer ? null : (me - peer) * sign > 0 ? "better" : "worse";
  return { key, me, peer, clear, direction };
}

/** 비율의 차이에 대한 표준오차 */
function proportionError(p1: number, n1: number, p2: number, n2: number): number {
  return Math.sqrt((p1 * (1 - p1)) / n1 + (p2 * (1 - p2)) / n2);
}

/** 내 지표와 구간 평균의 표를 만든다. 차이가 표본 오차를 넘는 지표에만 clear를 표시한다. */
export function buildPeerRows({ me, peer }: PeerComparison): PeerRow[] {
  if (peer === null) return [];
  const rows: PeerRow[] = [];

  if (me.games > 0 && peer.games > 0) {
    const mine = me.wins / me.games;
    const theirs = peer.wins / peer.games;
    rows.push(makePeerRow("win_rate", 100 * mine, 100 * theirs, 100 * proportionError(mine, me.games, theirs, peer.games)));
  }

  for (const key of PEER_METRIC_ORDER) {
    const mine = me.metrics[key];
    const theirs = peer.metrics[key];
    if (!mine || !theirs || me.normalGames === 0 || peer.normalGames === 0) continue;
    rows.push(makePeerRow(key, mine.avg, theirs.avg, Math.sqrt(mine.sd ** 2 / me.normalGames + theirs.sd ** 2 / peer.normalGames)));
  }

  const addRate = (key: PeerRowKey, a: { goals: number; shots: number }, b: { goals: number; shots: number }) => {
    if (a.shots === 0 || b.shots === 0) return;
    // 골이 유효 슈팅보다 많으면 분산이 음수가 되므로 1로 자른다.
    const mine = Math.min(1, a.goals / a.shots);
    const theirs = Math.min(1, b.goals / b.shots);
    rows.push(makePeerRow(key, 100 * mine, 100 * theirs, 100 * proportionError(mine, a.shots, theirs, b.shots)));
  };
  addRate("finishing", me.finishing, peer.finishing);
  addRate("opp_finishing", me.opponentFinishing, peer.opponentFinishing);

  return rows;
}

export interface MatchFactor {
  label: string;
  mine: string;
  theirs: string;
  /** 0~1. 상대 대비 밀린 정도 */
  gap: number;
}

function rate(success: number, attempts: number): number | null {
  return attempts > 0 ? (100 * success) / attempts : null;
}

/** 경기 하나에서 상대보다 뒤진 지표를 차이가 큰 순으로 반환한다. 앞선 지표는 넣지 않는다. */
export function trailingFactors(me: MatchSide, opponent: MatchSide): MatchFactor[] {
  const factors: MatchFactor[] = [];
  const add = (label: string, mine: number | null, theirs: number | null, format: (value: number) => string, lowerIsBetter = false) => {
    if (mine === null || theirs === null) return;
    const behind = lowerIsBetter ? mine > theirs : mine < theirs;
    if (!behind) return;
    const largest = Math.max(Math.abs(mine), Math.abs(theirs));
    factors.push({ label, mine: format(mine), theirs: format(theirs), gap: largest === 0 ? 0 : Math.abs(mine - theirs) / largest });
  };
  const count = (value: number) => String(value);
  const percent = (value: number) => `${Math.round(value)}%`;

  add("유효 슈팅", me.stats.effectiveShots, opponent.stats.effectiveShots, count);
  add("슈팅", me.stats.shots, opponent.stats.shots, count);
  add("슈팅 정확도", rate(me.stats.effectiveShots, me.stats.shots), rate(opponent.stats.effectiveShots, opponent.stats.shots), percent);
  add("점유율", me.possession, opponent.possession, percent);
  add("패스 성공률", rate(me.stats.passSuccess, me.stats.passTry), rate(opponent.stats.passSuccess, opponent.stats.passTry), percent);
  add("패스 시도", me.stats.passTry, opponent.stats.passTry, count);
  add("태클 성공률", rate(me.stats.tackleSuccess, me.stats.tackleTry), rate(opponent.stats.tackleSuccess, opponent.stats.tackleTry), percent);
  add("파울", me.stats.fouls, opponent.stats.fouls, count, true);

  return factors.sort((a, b) => b.gap - a.gap);
}

/** 선발 중 평점이 가장 낮은 선수들. 평점이 없는 선수는 제외한다. */
export function lowestRatedStarters(side: MatchSide, limit = 3): SquadPlayer[] {
  return side.squad
    .filter((player) => player.position !== 28 && player.rating !== null)
    .sort((a, b) => a.rating! - b.rating!)
    .slice(0, limit);
}

/** 슈팅이 유효 슈팅으로, 유효 슈팅이 골로 이어진 정도를 말로 요약한다. */
export function finishingNote(me: MatchSide, opponent: MatchSide): string | null {
  const mine = me.stats.effectiveShots;
  const theirs = opponent.stats.effectiveShots;
  const scored = me.goals;
  const conceded = opponent.goals;
  if (mine >= theirs && scored < conceded) {
    return `유효 슈팅은 ${mine}:${theirs}로 밀리지 않았지만 ${scored}:${conceded}로 졌습니다. 결정력이나 상대 골키퍼가 차이를 만들었을 수 있습니다.`;
  }
  if (theirs > 0 && conceded >= theirs) {
    return `상대 유효 슈팅 ${theirs}개가 거의 모두 실점으로 이어졌습니다. 내 골키퍼 평점도 함께 확인해 보세요.`;
  }
  return null;
}
