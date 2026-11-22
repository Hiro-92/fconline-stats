// 서비스가 다루는 게임 모드. 서버와 클라이언트 양쪽에서 쓴다.
export const MODES = {
  manager: { key: "manager", matchType: 52, label: "감독모드" },
  official: { key: "official", matchType: 50, label: "공식경기" },
} as const;

export type ModeKey = keyof typeof MODES;

export const MODE_LIST = [MODES.manager, MODES.official];
export const MATCH_TYPES = MODE_LIST.map((mode) => mode.matchType);
export const DEFAULT_MODE: ModeKey = "manager";

/** URL 값을 모드로 바꾼다. 모르는 값이면 기본 모드다. */
export function parseMode(value: string | string[] | undefined): (typeof MODES)[ModeKey] {
  return typeof value === "string" && Object.hasOwn(MODES, value) ? MODES[value as ModeKey] : MODES[DEFAULT_MODE];
}
