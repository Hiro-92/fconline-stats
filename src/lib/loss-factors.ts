// 진 경기의 패인 후보를 판정하는 순수 함수. 서버와 클라이언트 양쪽에서 쓴다.
// 절대 기준 대신 같은 모드 전체에서 두 팀 차이의 분포(표준편차)와 비교해, 평소보다 크게 벌어진 항목만 낸다.

export interface MatchRow {
  matchId: string;
  matchDate: string;
  opponent: string;
  result: "WIN" | "DRAW" | "LOSE";
  formation: string | null;
  goals: number;
  conceded: number;
  shots: number;
  effectiveShots: number;
  passRate: number | null;
  tackleRate: number | null;
  redCards: number;
  oppShots: number;
  oppEffectiveShots: number;
  oppPassRate: number | null;
  oppTackleRate: number | null;
  oppRedCards: number;
  /** 양 팀 모두 9명 이상 알 때만 값이 있다. */
  power: number | null;
  oppPower: number | null;
  /** 선발 11명 시세를 모두 알 때만 값이 있다. +11 이상 선수를 +10 시세로 친 경우가 있어 하한이다. */
  squadValue: number | null;
  oppSquadValue: number | null;
  /** 팀마다 +11 이상인데 그 단계 시세가 없어 +10 시세로 친 선수 수. 많을수록 그 팀 가치가 더 낮게 나온다. */
  valueFloored?: number;
  oppValueFloored?: number;
  salaryTotal: number | null;
  oppSalaryTotal: number | null;
}

export interface Baselines {
  games: number;
  effectiveSd: number | null;
  shotsSd: number | null;
  passRateSd: number | null;
  tackleRateSd: number | null;
  powerGames: number;
  powerSd: number | null;
  /** 전력 차 구간별 결과. 없으면 전력 항목을 내지 않는다. */
  gaps?: PowerGapBucket[];
}

/** 같은 모드 전체 경기를 두 팀 전력 차(절댓값)로 나눈 구간. 결과는 전력이 높은 팀 기준이다. */
export interface PowerGapBucket {
  label: string;
  /** 구간 하한(이상)과 상한(미만). 상한이 없으면 null이다. */
  min: number;
  max: number | null;
  games: number;
  wins: number;
  losses: number;
}

/** 구간 승률을 믿을 최소 경기 수 */
export const MIN_GAP_GAMES = 30;
/** 승부가 난 경기에서 강한 팀이 이만큼 이겨야 "전력 차로 갈렸다"고 본다. */
export const POWER_EDGE = 0.6;

/** 승부가 난 경기(무승부 제외) 중 강한 팀이 이긴 비율 */
export function strongerWinShare(bucket: PowerGapBucket): number | null {
  const decided = bucket.wins + bucket.losses;
  return decided === 0 ? null : bucket.wins / decided;
}

/** 이 구간에서 전력 차가 실제로 승패를 갈랐는가 */
export function powerDecides(bucket: PowerGapBucket): boolean {
  return bucket.games >= MIN_GAP_GAMES && (strongerWinShare(bucket) ?? 0) >= POWER_EDGE;
}

/** 상대가 더 강했고, 그 전력 차 구간에서 전력이 승패를 갈랐던 경기면 그 구간을 낸다. */
export function decisivePowerGap(row: Pick<MatchRow, "power" | "oppPower">, gaps: PowerGapBucket[] | undefined): PowerGapBucket | null {
  if (!gaps || row.power === null || row.oppPower === null) return null;
  const gap = row.oppPower - row.power;
  if (gap <= 0) return null;
  const bucket = gaps.find((b) => gap >= b.min && (b.max === null || gap < b.max));
  return bucket && powerDecides(bucket) ? bucket : null;
}

export type LossFactorKey = "power" | "pass" | "chances" | "finishing" | "defense" | "tackle" | "red";

export interface LossFactor {
  key: LossFactorKey;
  label: string;
  detail: string;
  /** 평소 차이의 표준편차 몇 배인가. 클수록 먼저 보여 준다. 퇴장과 결정력처럼 분포가 없는 항목은 고정값이다. */
  severity: number;
}

export const MIN_BASELINE_GAMES = 30;
/** 이보다 작은 차이는 평소 경기에서도 흔해 패인 후보로 내지 않는다. */
export const MIN_SEVERITY = 0.75;

function z(mine: number | null, theirs: number | null, sd: number | null): number | null {
  if (mine === null || theirs === null || sd === null || sd <= 0) return null;
  return (theirs - mine) / sd;
}

const one = (value: number) => value.toFixed(1);

/** 진 경기의 패인 후보를 심한 순으로 낸다. 기준 표본이 모자라면 빈 목록이다. */
export function classifyLoss(row: MatchRow, base: Baselines): LossFactor[] {
  if (base.games < MIN_BASELINE_GAMES) return [];
  const factors: LossFactor[] = [];
  const add = (key: LossFactorKey, label: string, detail: string, severity: number | null) => {
    if (severity !== null && severity >= MIN_SEVERITY) factors.push({ key, label, detail, severity });
  };

  // 전력 차는 같은 모드 전체에서 그 차이 구간의 강한 팀이 실제로 많이 이겼을 때만 패인으로 낸다.
  // 공식경기처럼 전력 차가 승패를 거의 가르지 않는 모드에서는 차이가 커 보여도 내지 않는다.
  const decisive = base.powerGames >= MIN_BASELINE_GAMES ? decisivePowerGap(row, base.gaps) : null;
  if (decisive) {
    const share = Math.round(100 * strongerWinShare(decisive)!);
    add("power", "상대 전력 우위", `추정 전력 ${one(row.power ?? 0)} : ${one(row.oppPower ?? 0)} · 전력 차 ${decisive.label} 경기에서 강한 팀 승 ${share}%`, z(row.power, row.oppPower, base.powerSd));
  }
  add("pass", "패스 미스", `패스 성공률 ${one(row.passRate ?? 0)}% : ${one(row.oppPassRate ?? 0)}%`, z(row.passRate, row.oppPassRate, base.passRateSd));
  add("chances", "공격 기회 부족", `유효 슈팅 ${row.effectiveShots} : ${row.oppEffectiveShots}`, z(row.effectiveShots, row.oppEffectiveShots, base.effectiveSd));
  add("tackle", "수비 경합 열세", `태클 성공률 ${one(row.tackleRate ?? 0)}% : ${one(row.oppTackleRate ?? 0)}%`, z(row.tackleRate, row.oppTackleRate, base.tackleRateSd));

  // 기회는 밀리지 않았는데 졌다면 마무리나 실점 장면이 갈랐다는 뜻이다.
  if (row.effectiveShots >= row.oppEffectiveShots && row.goals < row.conceded) {
    factors.push({ key: "finishing", label: "결정력 부족", detail: `유효 슈팅 ${row.effectiveShots} : ${row.oppEffectiveShots}인데 ${row.goals} : ${row.conceded}로 짐`, severity: 1.5 });
  }
  if (row.oppEffectiveShots > 0 && row.conceded >= row.oppEffectiveShots && row.conceded >= 2) {
    factors.push({ key: "defense", label: "허용 슈팅 대부분 실점", detail: `상대 유효 슈팅 ${row.oppEffectiveShots}개에 ${row.conceded}실점`, severity: 1 });
  }
  if (row.redCards > row.oppRedCards) {
    factors.push({ key: "red", label: "퇴장", detail: `퇴장 ${row.redCards} : ${row.oppRedCards}`, severity: 2 });
  }
  return factors.sort((a, b) => b.severity - a.severity);
}

export interface FactorCount {
  key: LossFactorKey;
  label: string;
  count: number;
}

/** 여러 패배에서 반복되는 패인을 많은 순으로 센다. 한 경기에서 한 번만 센다. */
export function summarizeLosses(rows: MatchRow[], base: Baselines): { losses: number; classified: number; factors: FactorCount[] } {
  const losses = rows.filter((row) => row.result === "LOSE");
  const counts = new Map<LossFactorKey, FactorCount>();
  let classified = 0;
  for (const row of losses) {
    const factors = classifyLoss(row, base);
    if (factors.length > 0) classified += 1;
    for (const factor of factors) {
      const entry = counts.get(factor.key) ?? { key: factor.key, label: factor.label, count: 0 };
      entry.count += 1;
      counts.set(factor.key, entry);
    }
  }
  return { losses: losses.length, classified, factors: [...counts.values()].sort((a, b) => b.count - a.count) };
}
