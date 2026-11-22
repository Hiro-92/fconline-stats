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
  /** 선발 11명 시세를 모두 알 때만 값이 있다. */
  squadValue: number | null;
  oppSquadValue: number | null;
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

  if (base.powerGames >= MIN_BASELINE_GAMES) {
    add("power", "상대 전력 우위", `추정 전력 ${one(row.power ?? 0)} : ${one(row.oppPower ?? 0)}`, z(row.power, row.oppPower, base.powerSd));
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
