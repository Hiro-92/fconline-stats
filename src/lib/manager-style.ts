// 감독모드 플레이 스타일 진단과 그에 맞춘 전술 권유. 순수 함수만 둔다(조회는 official.ts의 getManagerStyleRows).
//
// 감독모드는 AI가 선수를 움직이므로 구단주가 바꿀 수 있는 것은 스쿼드와 전술 설정이다. 그래서 전술 설정이 만드는
// 팀 단위 경기 방식을 다른 감독모드 구단주와 비교한다. 지표는 2026-11-22 검증(docs/diagnosis-stability.md)에서
// ① 경기를 둘로 나눠도 같은 경향이 나오고 ② 앞 절반의 값이 뒤 절반의 승률과 관계가 있었던 것만 골랐다.
// 상관관계이고 인과를 검증한 값이 아니다. 스쿼드 전력이 함께 영향을 줄 수 있다.
import type { TacticAdvice } from "./conceded";

export type ManagerStyleKey = "throughShare" | "shortShare" | "passTry" | "possession" | "dribbleDistance";

export interface ManagerStyleMetric {
  key: ManagerStyleKey;
  label: string;
  unit: "%" | "회" | "m";
  /** 이긴 쪽 방향. +1이면 높을수록, −1이면 낮을수록 승률이 높았다. */
  winDirection: 1 | -1;
  /** 검증 값: 앞 절반 값과 뒤 절반 승률의 상관(감독모드 41명) */
  evidence: number;
}

export const MANAGER_STYLE_METRICS: ManagerStyleMetric[] = [
  { key: "throughShare", label: "스루패스 비중", unit: "%", winDirection: 1, evidence: 0.37 },
  { key: "shortShare", label: "짧은 패스 비중", unit: "%", winDirection: -1, evidence: -0.36 },
  { key: "passTry", label: "경기당 패스 시도", unit: "회", winDirection: -1, evidence: -0.3 },
  { key: "dribbleDistance", label: "경기당 드리블 거리", unit: "m", winDirection: -1, evidence: -0.29 },
  { key: "possession", label: "점유율", unit: "%", winDirection: -1, evidence: -0.27 },
];

/** 진단에 필요한 내 경기 수와 비교할 다른 구단주 수 */
export const MIN_STYLE_GAMES = 10;
export const MIN_STYLE_PEERS = 20;
/** 다른 구단주 중 이긴 쪽의 반대 끝 이 비율 안에 들면 '승률 낮은 쪽'으로 본다 */
export const STYLE_TAIL = 0.25;

export interface ManagerStyleRow {
  userId: string;
  games: number;
  values: Record<ManagerStyleKey, number | null>;
}

export interface ManagerStyleFinding extends ManagerStyleMetric {
  mine: number;
  /** 다른 구단주 값의 중앙값 */
  median: number;
  /** 다른 구단주 중 내 값보다 낮은 비율(0~1) */
  below: number;
  /** 이긴 쪽의 반대 끝(STYLE_TAIL)에 있는가 */
  losingSide: boolean;
}

export interface ManagerStyle {
  games: number;
  peers: number;
  findings: ManagerStyleFinding[];
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** 내 스타일을 다른 감독모드 구단주(나 제외)와 비교한다. 경기나 비교 대상이 모자라면 null이다. */
export function judgeManagerStyle(userId: string, rows: ManagerStyleRow[]): ManagerStyle | null {
  const me = rows.find((row) => row.userId === userId);
  const others = rows.filter((row) => row.userId !== userId);
  if (!me || me.games < MIN_STYLE_GAMES || others.length < MIN_STYLE_PEERS) return null;
  const findings: ManagerStyleFinding[] = [];
  for (const metric of MANAGER_STYLE_METRICS) {
    const mine = me.values[metric.key];
    const values = others.map((row) => row.values[metric.key]).filter((value): value is number => value !== null);
    if (mine === null || values.length < MIN_STYLE_PEERS) continue;
    const below = values.filter((value) => value < mine).length / values.length;
    const losingSide = metric.winDirection === 1 ? below <= STYLE_TAIL : below >= 1 - STYLE_TAIL;
    findings.push({ ...metric, mine, median: median(values), below, losingSide });
  }
  return { games: me.games, peers: others.length, findings };
}

/** 하위 N% / 상위 N% 문구 */
export function rankText(finding: Pick<ManagerStyleFinding, "below">): string {
  const top = Math.max(1, Math.round((1 - finding.below) * 100));
  const bottom = Math.max(1, Math.round(finding.below * 100));
  return finding.below >= 0.5 ? `상위 ${top}%` : `하위 ${bottom}%`;
}

export function formatStyle(value: number, unit: ManagerStyleMetric["unit"]): string {
  return unit === "%" ? `${value.toFixed(1)}%` : unit === "m" ? `${Math.round(value).toLocaleString()}m` : value.toFixed(0);
}

/** 같은 메뉴의 다른 권유(예: 수비 쪽 미스로 낸 롱볼)보다 약하게 둔다. 겹치면 더 구체적인 근거가 남는다. */
const STYLE_STRENGTH = 2;

/** 승률 낮은 쪽에 있는 스타일 지표에 맞춘 전술 권유. 메뉴 이름은 인게임 팀 전술을 따른다. */
export function managerStyleAdvice(style: ManagerStyle | null): TacticAdvice[] {
  if (!style) return [];
  const losing = style.findings.filter((row) => row.losingSide);
  const advice: TacticAdvice[] = [];
  const through = losing.find((row) => row.key === "throughShare");
  if (through) {
    advice.push({
      area: "team",
      menu: "찬스 메이킹",
      change: "앞 공간 침투",
      why: `스루패스 비중이 ${formatStyle(through.mine, "%")}로 감독모드 구단주 중 ${rankText(through)}입니다. 수집한 감독모드 경기에서는 스루패스 비중이 높은 구단주가 이후 경기에서도 더 많이 이겼습니다.`,
      strength: STYLE_STRENGTH,
      source: "style",
    });
  }
  const slow = losing.filter((row) => row.key !== "throughShare");
  if (slow.length > 0) {
    advice.push({
      area: "team",
      menu: "빌드업 플레이",
      change: "빠른 빌드업",
      why: `${slow.map((row) => `${row.label} ${rankText(row)}`).join(", ")}로 공을 오래 돌리는 편입니다. 수집한 감독모드 경기에서는 패스를 적게 돌리고 빨리 전진한 구단주가 더 많이 이겼습니다.`,
      strength: STYLE_STRENGTH,
      source: "style",
    });
  }
  return advice;
}
