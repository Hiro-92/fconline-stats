// 판정 제외 지표의 복귀 검토. check:stability가 잰 두 절반 z 상관으로, 제외한 지표를 다시 판정할 때가 됐는지 본다.
// 기준(docs/diagnosis-stability.md, 2026-11-22 결정): "표본이 쌓이면 다시 검증해 r이 0.4 이상이 되면 판정 대상으로 되돌린다."
// 번갈아·앞뒤 두 나누기 모두에서 기준을 넘어야 한다(한쪽만 넘으면 우연과 구분하기 어렵다).
// 이 모듈은 판단만 알려 준다. UNJUDGED_KEYS를 바꾸는 것은 사람이 결과를 보고 정한다.
import { CONCEDED_LABELS, MODE_UNJUDGED_KEYS, UNJUDGED_KEYS, type ConcededKey } from "./conceded";

/** 두 절반 z 상관이 이 값 이상이면 복귀 기준을 넘은 것으로 본다. */
export const READMIT_R = 0.4;
/** 구단주 쌍이 이보다 적으면 r을 믿기 어려워 판단을 미룬다. 11/22 검증의 대상(41~51명)보다 조금 낮게 잡은 값이다. */
export const READMIT_MIN_PAIRS = 30;

export interface MetricCorrelation {
  r: number | null;
  n: number;
}

export type SplitKey = "interleaved" | "chronological";
export type ByMetric = Partial<Record<string, MetricCorrelation>>;

export type ReviewStatus = "readmit" | "keep" | "insufficient";

export interface UnjudgedReview {
  key: ConcededKey;
  label: string;
  /** common: 모든 모드에서 제외(r 기준으로 뺀 지표), mode: 이 모드에서만 제외(11/23 신뢰도 실험으로 뺀 지표) */
  scope: "common" | "mode";
  interleaved: MetricCorrelation;
  chronological: MetricCorrelation;
  status: ReviewStatus;
}

const EMPTY: MetricCorrelation = { r: null, n: 0 };

export function judgeReadmission(splits: MetricCorrelation[], minR = READMIT_R, minPairs = READMIT_MIN_PAIRS): ReviewStatus {
  if (splits.some((s) => s.r === null || s.n < minPairs)) return "insufficient";
  return splits.every((s) => (s.r as number) >= minR) ? "readmit" : "keep";
}

/**
 * 이 모드에서 판정 제외 중인 지표마다 두 나누기의 z 상관과 판단을 돌려준다.
 * 모드 전용 제외 지표는 다른 기준(신뢰도)으로 뺐으므로, 같은 r 판단을 보여 주되 scope로 구분한다.
 */
export function reviewUnjudged(matchType: number, byMetric: Record<SplitKey, ByMetric>): UnjudgedReview[] {
  const modeKeys = MODE_UNJUDGED_KEYS[matchType] ?? [];
  const keys: [ConcededKey, UnjudgedReview["scope"]][] = [
    ...UNJUDGED_KEYS.map((key) => [key, "common"] as [ConcededKey, "common"]),
    ...modeKeys.filter((key) => !UNJUDGED_KEYS.includes(key)).map((key) => [key, "mode"] as [ConcededKey, "mode"]),
  ];
  return keys.map(([key, scope]) => {
    const interleaved = byMetric.interleaved[key] ?? EMPTY;
    const chronological = byMetric.chronological[key] ?? EMPTY;
    return { key, label: CONCEDED_LABELS[key], scope, interleaved, chronological, status: judgeReadmission([interleaved, chronological]) };
  });
}

const fmt = (c: MetricCorrelation) => `r=${c.r === null ? "-" : c.r.toFixed(2)}(n=${c.n})`;

const STATUS_TEXT: Record<ReviewStatus, string> = {
  readmit: `복귀 기준 충족(두 나누기 모두 r ≥ ${READMIT_R}). 판정 제외 목록에서 빼는 것을 검토하세요`,
  keep: "판정 제외 유지",
  insufficient: `판단 보류(구단주 쌍 ${READMIT_MIN_PAIRS}개 미만 또는 r 없음)`,
};

/** 콘솔 한 줄 요약 */
export function describeReview(row: UnjudgedReview): string {
  const tag = row.scope === "mode" ? " [모드 전용 제외, 참고]" : "";
  return `${row.label}${tag}: 번갈아 ${fmt(row.interleaved)} / 앞·뒤 ${fmt(row.chronological)} → ${STATUS_TEXT[row.status]}`;
}
