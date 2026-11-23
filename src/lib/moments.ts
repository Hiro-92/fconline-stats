// 개수·합·제곱합으로 평균과 표본 표준편차를 계산한다.
// 모드 전체 합계(캐시)에서 한 유저가 뛴 경기 몫을 빼면, 그 유저 경기를 뺀 기준값을 다시 집계하지 않고 정확히 얻는다.
// 열 이름 규칙: 지표 x는 x_n(값이 있는 행 수), x_s(합), x_q(제곱합). 그 밖의 숫자 열은 합으로 보고 그대로 뺀다.

/** 숫자 열의 합. DECIMAL은 문자열로 오므로 숫자로 바꾸고, 행이 없거나 NULL이면 0이다. */
export type Sums = Record<string, number>;

export function toSums(row: Record<string, unknown> | undefined, labels: string[] = []): Sums {
  const sums: Sums = {};
  if (!row) return sums;
  for (const [key, value] of Object.entries(row)) {
    if (labels.includes(key)) continue;
    sums[key] = value === null || value === undefined ? 0 : Number(value);
  }
  return sums;
}

/** a − b. 한쪽에만 있는 열은 없는 쪽을 0으로 본다. */
export function subtractSums(a: Sums, b: Sums): Sums {
  const out: Sums = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) out[key] = (a[key] ?? 0) - (b[key] ?? 0);
  return out;
}

const count = (sums: Sums, metric: string) => Math.round(sums[`${metric}_n`] ?? 0);

/** AVG와 같다. 값이 있는 행이 없으면 null이다. */
export function meanOf(sums: Sums, metric: string): number | null {
  const n = count(sums, metric);
  return n >= 1 ? (sums[`${metric}_s`] ?? 0) / n : null;
}

/**
 * STDDEV_SAMP와 같다. 값이 있는 행이 2개 미만이면 null이다.
 * 소수 합을 부동소수점으로 빼면 값이 모두 같을 때도 0 대신 아주 작은 분산이 남을 수 있어, 제곱 평균의 1e-9배 이하는 0으로 본다.
 */
export function sampleSdOf(sums: Sums, metric: string): number | null {
  const n = count(sums, metric);
  if (n < 2) return null;
  const sum = sums[`${metric}_s`] ?? 0;
  const sumSq = sums[`${metric}_q`] ?? 0;
  const spread = sumSq - (sum * sum) / n;
  if (spread <= 1e-9 * Math.abs(sumSq)) return 0;
  return Math.sqrt(spread / (n - 1));
}
