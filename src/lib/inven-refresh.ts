// 라이브 부스트 시즌 재수집(scripts/inven-players.ts --seasons)의 인자 해석. DB 없이 시험할 수 있게 따로 둔다.
// 카드 능력치는 라이브 부스트(실제 경기 활약에 따라 LIVE 시즌 카드 능력치가 바뀌는 것) 때만 바뀐다.
// 평소 수집은 이미 받은 카드를 다시 받지 않으므로, 부스트가 바뀐 뒤에는 그 시즌 카드를 일부러 다시 받아야 한다.

export interface SeasonSelection {
  /** 시즌 번호(spid DIV 1000000) */
  ids: number[];
  /** 'live': 이름에 LIVE가 들어간 시즌 전부 */
  live: boolean;
}

/** "--seasons 300,325" 또는 "--seasons live". 숫자가 아닌 값이 섞이면 오류다. */
export function parseSeasonList(value: string): SeasonSelection {
  const parts = value.split(",").map((part) => part.trim()).filter((part) => part.length > 0);
  if (parts.length === 0) throw new Error("--seasons에 시즌 번호나 live를 주세요. 예: --seasons 300 또는 --seasons live");
  const live = parts.some((part) => part.toLowerCase() === "live");
  const ids: number[] = [];
  for (const part of parts) {
    if (part.toLowerCase() === "live") continue;
    if (!/^\d{1,4}$/.test(part)) throw new Error(`시즌 번호가 아닙니다: ${part}`);
    ids.push(Number(part));
  }
  return { ids: [...new Set(ids)], live };
}

/**
 * "--since 2026-11-24": 이 날짜(KST 0시) 전에 받은 카드만 다시 받는다. 주지 않으면 오늘(KST)이다.
 * 기준이 고정되어 있어 중간에 멈춰도 같은 명령으로 이어서 받는다(이미 다시 받은 카드는 기준 이후라 빠진다).
 * 반환값은 DB의 info_updated_at(UTC)과 비교할 UTC 시각 문자열이다.
 */
export function refreshCutoff(value: string | undefined, now: Date = new Date()): string {
  const day = value ?? new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
  const time = Date.parse(`${day}T00:00:00+09:00`);
  // Date.parse는 2월 30일을 3월 2일로 넘기므로, 다시 KST 날짜로 바꿔 입력과 같은지 본다.
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(time) && new Date(time + 9 * 3600_000).toISOString().slice(0, 10) === day;
  if (!valid) throw new Error(`--since는 YYYY-MM-DD 형식의 실제 날짜여야 합니다: ${day}`);
  return new Date(time).toISOString().slice(0, 19).replace("T", " ");
}
