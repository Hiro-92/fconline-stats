import { describe, expect, it } from "vitest";
import { PITCH_SLOT_WIDTH, pitchPosition, selectBestEleven, type EligiblePlayer } from "./best-eleven";
import { DEFAULT_MODE, MODES, parseMode } from "./modes";

const player = (position: number, spid: number, avgRating: number, appearances = 10): EligiblePlayer => ({
  position, spid, avgRating, appearances, name: null, season: null, salary: null,
});

describe("selectBestEleven", () => {
  it("자리마다 평점이 가장 높은 선수를 고른다", () => {
    const slots = selectBestEleven([24, 25], [player(24, 1, 7), player(24, 2, 8), player(25, 3, 6)]);
    expect(slots.map((slot) => [slot.position, slot.player?.spid])).toEqual([[24, 2], [25, 3]]);
  });

  it("한 선수를 두 자리에 넣지 않고, 평점이 높은 자리에 먼저 배정한다", () => {
    const slots = selectBestEleven([24, 26], [player(24, 1, 8), player(26, 1, 9), player(24, 2, 7), player(26, 3, 6)]);
    expect(slots.map((slot) => [slot.position, slot.player?.spid])).toEqual([[24, 2], [26, 1]]);
  });

  it("후보가 없는 자리는 비워 둔다", () => {
    expect(selectBestEleven([0, 25], [player(25, 1, 7)])).toEqual([
      { position: 0, player: null },
      { position: 25, player: expect.objectContaining({ spid: 1 }) },
    ]);
  });

  it("배치에 없는 자리의 후보는 무시한다", () => {
    expect(selectBestEleven([25], [player(10, 9, 10)])).toEqual([{ position: 25, player: null }]);
  });

  it("평점이 같으면 출전이 많은 선수를 고른다", () => {
    expect(selectBestEleven([25], [player(25, 1, 7, 5), player(25, 2, 7, 9)])[0].player?.spid).toBe(2);
  });
});

describe("pitchPosition", () => {
  it("골키퍼는 아래, 스트라이커는 위, R 포지션은 오른쪽이다", () => {
    expect(pitchPosition(0).y).toBeGreaterThan(pitchPosition(25).y);
    expect(pitchPosition(3).x).toBeGreaterThan(pitchPosition(7).x);
  });

  it("같은 줄의 선수 칸이 겹치지 않고 그라운드 안에 있다", () => {
    const codes = Array.from({ length: 28 }, (_, code) => code);
    for (const a of codes) {
      const pa = pitchPosition(a);
      expect(pa.x - PITCH_SLOT_WIDTH / 2).toBeGreaterThanOrEqual(0);
      expect(pa.x + PITCH_SLOT_WIDTH / 2).toBeLessThanOrEqual(100);
      for (const b of codes) {
        const pb = pitchPosition(b);
        // 세로로 가까운 두 자리(한 줄로 보이는 범위)는 가로로 칸 너비 이상 떨어져야 한다.
        if (a < b && Math.abs(pa.y - pb.y) < 5 && pa.x !== pb.x) {
          expect(Math.abs(pa.x - pb.x)).toBeGreaterThanOrEqual(PITCH_SLOT_WIDTH);
        }
      }
    }
  });

  it("모든 선발 포지션 코드에 좌표가 있다", () => {
    const seen = new Set(Array.from({ length: 28 }, (_, code) => JSON.stringify(pitchPosition(code))));
    expect(seen.size).toBe(28);
  });
});

describe("parseMode", () => {
  it("알려진 값을 모드로 바꾼다", () => {
    expect(parseMode("official").matchType).toBe(50);
    expect(parseMode("manager").matchType).toBe(52);
  });
  it("모르는 값이면 기본 모드다", () => {
    for (const value of ["x", undefined, ["official"], "constructor"]) {
      expect(parseMode(value).key).toBe(MODES[DEFAULT_MODE].key);
    }
  });
});
