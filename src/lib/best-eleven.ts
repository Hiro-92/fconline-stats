// 베스트 11 선택과 그라운드 좌표. 순수 함수.

export interface EligiblePlayer {
  position: number;
  spid: number;
  name: string | null;
  season: string | null;
  salary: number | null;
  appearances: number;
  avgRating: number;
}

export interface BestSlot {
  position: number;
  player: EligiblePlayer | null;
}

/**
 * 평점이 높은 후보부터 자리에 배정한다. 한 선수는 한 자리에만 들어간다.
 * 후보가 없는 자리는 player가 null이다.
 */
export function selectBestEleven(positions: number[], candidates: EligiblePlayer[]): BestSlot[] {
  const sorted = [...candidates].sort(
    (a, b) => b.avgRating - a.avgRating || b.appearances - a.appearances || a.spid - b.spid,
  );
  const usedPlayers = new Set<number>();
  const chosen = new Map<number, EligiblePlayer>();

  for (const candidate of sorted) {
    if (!positions.includes(candidate.position)) continue;
    if (chosen.has(candidate.position) || usedPlayers.has(candidate.spid)) continue;
    chosen.set(candidate.position, candidate);
    usedPlayers.add(candidate.spid);
  }
  return positions.map((position) => ({ position, player: chosen.get(position) ?? null }));
}

/** 그라운드의 선수 칸 너비(%). 같은 줄의 좌표 간격이 이 값 이상이어야 겹치지 않는다. */
export const PITCH_SLOT_WIDTH = 20;

/** 포지션 코드별 그라운드 좌표(%). 위쪽이 상대 골문이고, R 포지션이 오른쪽이다. */
const PITCH: Record<number, { x: number; y: number }> = {
  0: { x: 50, y: 92 }, // GK
  1: { x: 50, y: 86 }, // SW
  2: { x: 90, y: 66 }, // RWB
  3: { x: 90, y: 76 }, // RB
  4: { x: 70, y: 79 }, // RCB
  5: { x: 50, y: 79 }, // CB
  6: { x: 30, y: 79 }, // LCB
  7: { x: 10, y: 76 }, // LB
  8: { x: 10, y: 66 }, // LWB
  9: { x: 70, y: 62 }, // RDM
  10: { x: 50, y: 62 }, // CDM
  11: { x: 30, y: 62 }, // LDM
  12: { x: 90, y: 47 }, // RM
  13: { x: 70, y: 49 }, // RCM
  14: { x: 50, y: 49 }, // CM
  15: { x: 30, y: 49 }, // LCM
  16: { x: 10, y: 47 }, // LM
  17: { x: 70, y: 34 }, // RAM
  18: { x: 50, y: 34 }, // CAM
  19: { x: 30, y: 34 }, // LAM
  20: { x: 70, y: 22 }, // RF
  21: { x: 50, y: 22 }, // CF
  22: { x: 30, y: 22 }, // LF
  23: { x: 90, y: 19 }, // RW
  24: { x: 70, y: 10 }, // RS
  25: { x: 50, y: 10 }, // ST
  26: { x: 30, y: 10 }, // LS
  27: { x: 10, y: 19 }, // LW
};

export function pitchPosition(position: number): { x: number; y: number } {
  return PITCH[position] ?? { x: 50, y: 50 };
}
