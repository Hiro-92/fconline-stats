// 미스가 많은 자리 판정 기준. 서버(official.ts)와 화면 설명에서 함께 쓴다.

/** 내 미스 − 같은 자리 평균이 표본 오차의 이 배수 이상이면 '미스 많음'이다. */
export const CLEAR_MISTAKE_Z = 2;

/**
 * 같은 구단주의 경기를 둘로 나눠 한쪽에서 '미스 많음'인 자리가 다른 쪽에서도 같은 자리 평균보다 미스가 많았던 비율.
 * 우연이면 50%다. scripts/diagnosis-stability.ts의 mistakeDirection(번갈아·앞뒤 나누기)을 2026-11-24 데이터로 잰 값이다.
 */
export const MISTAKE_DIRECTION: Record<string, { low: number; high: number; owners: number }> = {
  official: { low: 90, high: 93, owners: 51 },
  manager: { low: 81, high: 84, owners: 41 },
};
