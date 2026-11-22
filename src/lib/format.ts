// 화면 표시용 순수 함수. 서버와 클라이언트 컴포넌트 양쪽에서 쓴다.
import type { MatchResult } from "./transform";

const KST = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** DB의 UTC 문자열을 KST "MM.DD HH:mm"으로 바꾼다. */
export function formatKst(utc: string | null): string {
  if (!utc) return "-";
  const parts = Object.fromEntries(
    KST.formatToParts(new Date(`${utc.replace(" ", "T")}Z`)).map((part) => [part.type, part.value]),
  );
  return `${parts.month}.${parts.day} ${parts.hour}:${parts.minute}`;
}

/** BP를 "4.4억", "162만"처럼 읽기 쉽게 줄인다. */
export function formatBp(value: number): string {
  if (value >= 1e12) return `${(value / 1e12).toFixed(1)}조`;
  if (value >= 1e8) return `${(value / 1e8).toFixed(1)}억`;
  if (value >= 1e4) return `${Math.round(value / 1e4).toLocaleString("ko-KR")}만`;
  return value.toLocaleString("ko-KR");
}

export function formatGoalMinute(seconds: number): string {
  return `${Math.floor(seconds / 60)}'`;
}

const RESULT_LABELS: Record<MatchResult, string> = { WIN: "승", DRAW: "무", LOSE: "패" };

/** match_end_type 1(몰수승), 2(몰수패)는 실제 데이터에서 항상 쌍으로 나타난다. */
export function outcomeLabel(result: MatchResult, matchEndType: number): string {
  if (matchEndType !== 0 && result !== "DRAW") return `몰수${RESULT_LABELS[result]}`;
  return RESULT_LABELS[result];
}

// 넥슨 메타데이터 spposition.json의 순서와 같다.
const POSITIONS = [
  "GK", "SW", "RWB", "RB", "RCB", "CB", "LCB", "LB", "LWB", "RDM", "CDM", "LDM", "RM", "RCM", "CM",
  "LCM", "LM", "RAM", "CAM", "LAM", "RF", "CF", "LF", "RW", "RS", "ST", "LS", "LW", "SUB",
];

export function positionName(position: number): string {
  return POSITIONS[position] ?? "?";
}

// 넥슨 메타데이터 division.json
const DIVISIONS: Record<number, string> = {
  800: "슈퍼 챔피언스", 900: "챔피언스", 1000: "슈퍼 챌린지",
  1100: "챌린저1", 1200: "챌린저2", 1300: "챌린저3",
  1700: "마스터1", 1800: "마스터2", 1900: "마스터3",
  2000: "월드클래스1", 2100: "월드클래스2", 2200: "월드클래스3",
  2300: "프로1", 2400: "프로2", 2500: "프로3",
  2600: "세미프로1", 2700: "세미프로2", 2800: "세미프로3",
  2900: "유망주1", 3000: "유망주2", 3100: "유망주3",
};

export function divisionName(division: number): string | null {
  return DIVISIONS[division] ?? null;
}
