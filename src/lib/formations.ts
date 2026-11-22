// 스쿼드 플래너의 포메이션 프리셋과 자동 배치. 순수 함수.
import { positionFamily } from "./recommendation";

export interface FormationPreset {
  name: string;
  /** 골키퍼(0)를 포함한 11자리 포지션 코드 */
  positions: number[];
}

// 포지션 코드: 0 GK, 2 RWB, 3 RB, 4 RCB, 5 CB, 6 LCB, 7 LB, 8 LWB, 9 RDM, 10 CDM, 11 LDM, 12 RM, 13 RCM, 14 CM, 15 LCM, 16 LM,
// 17 RAM, 18 CAM, 19 LAM, 21 CF, 23 RW, 24 RS, 25 ST, 26 LS, 27 LW
export const FORMATIONS: FormationPreset[] = [
  { name: "4-2-3-1", positions: [0, 3, 4, 6, 7, 9, 11, 12, 18, 16, 25] },
  { name: "4-3-3", positions: [0, 3, 4, 6, 7, 13, 14, 15, 23, 25, 27] },
  { name: "4-4-2", positions: [0, 3, 4, 6, 7, 12, 13, 15, 16, 24, 26] },
  { name: "4-1-2-1-2", positions: [0, 3, 4, 6, 7, 10, 13, 15, 18, 24, 26] },
  { name: "4-2-2-2", positions: [0, 3, 4, 6, 7, 9, 11, 17, 19, 24, 26] },
  { name: "4-1-4-1", positions: [0, 3, 4, 6, 7, 10, 12, 13, 15, 16, 25] },
  { name: "4-4-1-1", positions: [0, 3, 4, 6, 7, 12, 13, 15, 16, 21, 25] },
  { name: "4-2-1-3", positions: [0, 3, 4, 6, 7, 9, 11, 18, 23, 25, 27] },
  { name: "4-3-1-2", positions: [0, 3, 4, 6, 7, 13, 14, 15, 18, 24, 26] },
  { name: "3-4-3", positions: [0, 4, 5, 6, 12, 13, 15, 16, 23, 25, 27] },
  { name: "3-5-2", positions: [0, 4, 5, 6, 9, 11, 12, 16, 18, 24, 26] },
  { name: "3-4-1-2", positions: [0, 4, 5, 6, 12, 13, 15, 16, 18, 24, 26] },
  { name: "5-3-2", positions: [0, 2, 4, 5, 6, 8, 13, 14, 15, 24, 26] },
  { name: "5-2-1-2", positions: [0, 2, 4, 5, 6, 8, 13, 15, 18, 24, 26] },
  { name: "5-2-3", positions: [0, 2, 4, 5, 6, 8, 13, 15, 23, 25, 27] },
];

export function findFormation(name: string): FormationPreset | null {
  return FORMATIONS.find((formation) => formation.name === name) ?? null;
}

export interface PlacementPlayer {
  /** 출발 경기의 자리(계획의 슬롯 번호) */
  slot: number;
  /** 지금 뛰는 자리 */
  position: number;
  /** 자리별 OVR(강화·적응도 전). 모르면 null */
  ovrAt: (position: number) => number | null;
  /** 바꿔 넣은 선수의 주 포지션. 이 선수는 같은 역할군 자리에만 갈 수 있다(DB 규칙과 같다). 원래 선수면 null */
  lockedTo: number | null;
}

const BLOCKED = 1e9;
const UNKNOWN_OVR = 40;

/** n×n 비용 행렬의 최소 비용 배정(헝가리안 알고리즘). 행 i가 열 result[i]로 간다. */
export function minCostAssignment(cost: number[][]): number[] {
  const n = cost.length;
  const u = new Array(n + 1).fill(0);
  const v = new Array(n + 1).fill(0);
  const p = new Array(n + 1).fill(0);
  const way = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(n + 1).fill(Infinity);
    const used = new Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const current = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (current < minv[j]) {
          minv[j] = current;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const result = new Array(n).fill(-1);
  for (let j = 1; j <= n; j++) if (p[j] > 0) result[p[j] - 1] = j - 1;
  return result;
}

/**
 * 새 포메이션의 자리에 선수를 배치한다. 자리별 OVR 합이 가장 큰 배치를 고르고, 같으면 지금 자리에서 덜 움직이는 쪽이다.
 * 골키퍼는 골키퍼 자리에만, 바꿔 넣은 선수는 같은 역할군 자리에만 둔다(못 두면 null).
 */
export function placeFormation(players: PlacementPlayer[], positions: number[]): Array<[number, number]> | null {
  if (players.length !== positions.length) return null;
  const cost = players.map((player) =>
    positions.map((position) => {
      if ((player.slot === 0) !== (position === 0)) return BLOCKED;
      if (player.lockedTo !== null && !positionFamily(player.lockedTo).includes(position)) return BLOCKED;
      // 자리를 거의 옮기지 않는 배치를 같은 OVR 안에서 먼저 고르도록 아주 작은 이동 비용을 더한다.
      const moved = player.position === position ? 0 : 0.01;
      return -(player.ovrAt(position) ?? UNKNOWN_OVR) + moved;
    }),
  );
  const assignment = minCostAssignment(cost);
  if (assignment.some((column, row) => column < 0 || cost[row][column] >= BLOCKED)) return null;
  return players.map((player, row) => [player.slot, positions[assignment[row]]]);
}
