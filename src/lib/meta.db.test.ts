// 구간 메타의 SQL(팀 단위 행, 등급 필터, 전력, 구단가치)을 테스트 DB에서 검증한다.
import type { Pool } from "mysql2/promise";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingestMatch } from "./ingest";
import { clearTierMetaCache, getTierMeta, getTierMetaCached, META_REFRESH_MS } from "./meta";
import { createTestDb, dropTestDb } from "./test-db";
import type { MatchResult, PlayerRecord, SideRow, SquadRow } from "./transform";

let pool: Pool;

const record = (grade: number): PlayerRecord => ({ grade, goals: 0, assists: 0, shots: 0, effectiveShots: 0, passTry: 10, passSuccess: 10, dribbleTry: 0, dribbleSuccess: 0, possessionTry: 0, possessionSuccess: 0, aerialTry: 0, aerialSuccess: 0, blockTry: 0, blocks: 0, tackleTry: 0, tackles: 0, intercepts: 0, yellowCards: 0, redCards: 0 });
const lineup = (base: number): SquadRow[] => Array.from({ length: 11 }, (_, i) => ({ spid: base + i, position: i, rating: 7, record: record(8) }));

function side(userId: string, result: MatchResult, division: number, base: number, matchEndType = 0): SideRow {
  return {
    userId, nickname: userId, result, division, matchEndType, formation: "4-2-3-1", possession: 50,
    goals: 0, ownGoals: 0, shootoutScore: 0, goalTimes: [],
    stats: { shots: 10, effectiveShots: 5, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5, fouls: 1 },
    squad: lineup(base),
    extras: {
      shortPassTry: 0, shortPassSuccess: 0, longPassTry: 0, longPassSuccess: 0, throughPassTry: 0, throughPassSuccess: 0,
      lobbedThroughPassTry: 0, lobbedThroughPassSuccess: 0, drivenPassTry: 0, drivenPassSuccess: 0, bouncingPassTry: 0, bouncingPassSuccess: 0,
      shotsInBox: 0, goalsInBox: 0, shotsOutBox: 0, goalsOutBox: 0, shotsHeading: 0, goalsHeading: 0, blockTry: 0, blockSuccess: 0,
      yellowCards: 0, redCards: 0, cornerKicks: 0, offsides: 0, dribbleDistance: 0, averageRating: 6, controller: "gamepad", shots: [],
    },
  };
}

beforeAll(async () => {
  pool = await createTestDb();
  // 프로3(2500) 팀 a와 월드클래스1(2000) 팀 b의 경기, 그리고 몰수 경기 하나
  await ingestMatch(pool, { match: { matchId: "m1", matchType: 50, matchDate: "2026-11-01 12:00:00" }, sides: [side("a", "WIN", 2500, 100), side("b", "LOSE", 2000, 200)] });
  await ingestMatch(pool, { match: { matchId: "m2", matchType: 50, matchDate: "2026-11-01 13:00:00" }, sides: [side("a", "WIN", 2500, 100, 1), side("c", "LOSE", 2500, 300, 2)] });
  await pool.query("UPDATE Players SET main_ovr = 100, info_updated_at = UTC_TIMESTAMP(), nation = '잉글랜드'");
  await pool.query("INSERT INTO Player_Prices (spid, grade, source, price, price_date) SELECT spid, 8, 'inven', 10, CURDATE() FROM Players WHERE spid BETWEEN 100 AND 110");
  await pool.query("INSERT INTO Team_Colors VALUES (2, '잉글랜드', 12)");
  await pool.query(`INSERT INTO Team_Color_Levels VALUES (2, 1, 5, '[]'), (2, 2, 11, '[]')`);
});
afterAll(async () => {
  await dropTestDb(pool);
});

describe("getTierMeta", () => {
  it("전 등급: 정상 종료 경기의 팀만 세고, 전력·구단가치·팀컬러를 낸다", async () => {
    const meta = await getTierMeta(pool, 50, null);
    expect(meta).toMatchObject({ sides: 2, noColorSides: 0, powerSides: 2, averagePower: 119, valueSides: 1, averageValue: 110 }); // 100 + 강화 15 + 4, 10 × 11
    expect(meta.teamColors).toEqual([expect.objectContaining({ name: "잉글랜드", sides: 2, share: 100, averageLevel: 2, wins: 1, losses: 1, winRate: 50 })]);
  });

  it("등급 구간을 주면 그 등급 팀만 센다", async () => {
    await expect(getTierMeta(pool, 50, { from: 2300, to: 2500 })).resolves.toMatchObject({ sides: 1, averageValue: 110 });
    await expect(getTierMeta(pool, 50, { from: 2500, to: 2300 })).resolves.toMatchObject({ sides: 1 }); // 앞뒤를 바꿔 써도 같다
    await expect(getTierMeta(pool, 52, null)).resolves.toMatchObject({ sides: 0, teamColors: [] });
  });

  it("+11 이상 선수는 +10 시세로 쳐서 선발 가치 하한에 넣는다", async () => {
    expect((await getTierMeta(pool, 50, null)).valueFlooredSides).toBe(0);
    await pool.query("UPDATE Match_Squad SET grade = 11 WHERE match_id = 'm1' AND spid = 100");
    try {
      // +11 시세도 +10 시세도 없으면 그 팀은 빠진다.
      expect(await getTierMeta(pool, 50, null)).toMatchObject({ valueSides: 0, averageValue: null });
      await pool.query("INSERT INTO Player_Prices (spid, grade, source, price, price_date) VALUES (100, 10, 'inven', 500, CURDATE())");
      expect(await getTierMeta(pool, 50, null)).toMatchObject({ valueSides: 1, valueFlooredSides: 1, averageValue: 500 + 10 * 10 });
    } finally {
      await pool.query("UPDATE Match_Squad SET grade = 8 WHERE match_id = 'm1' AND spid = 100");
      await pool.query("DELETE FROM Player_Prices WHERE spid = 100 AND grade = 10");
    }
  });
});

describe("getTierMetaCached", () => {
  it("5분 동안은 미리 계산한 값을 주고, 지나면 기존 값을 주면서 뒤에서 다시 집계한다", async () => {
    clearTierMetaCache();
    let clock = Date.UTC(2026, 10, 11, 6, 0, 0);
    const now = () => clock;
    const first = await getTierMetaCached(pool, 52, null, now);
    expect(first).toMatchObject({ sides: 0, computedAt: "2026-11-11 06:00:00" });

    // 감독모드 경기가 새로 들어와도 5분 안에는 같은 값이다.
    await ingestMatch(pool, { match: { matchId: "m3", matchType: 52, matchDate: "2026-11-02 12:00:00" }, sides: [side("a", "WIN", 2500, 100), side("b", "LOSE", 2000, 200)] });
    clock += META_REFRESH_MS - 1;
    expect(await getTierMetaCached(pool, 52, null, now)).toBe(first);

    // 5분이 지나면 이번 요청은 기존 값을 바로 받고, 다시 집계한 값은 다음 요청부터 쓴다.
    clock += 1;
    expect(await getTierMetaCached(pool, 52, null, now)).toBe(first);
    await expect.poll(async () => (await getTierMetaCached(pool, 52, null, now)).sides).toBe(2);
    expect((await getTierMetaCached(pool, 52, null, now)).computedAt).toBe("2026-11-11 06:05:00");
    clearTierMetaCache();
  });
});

describe("팀 OVR 계산 기준", () => {
  it("강화를 모르는 팀은 평균에서 빼고, 골키퍼를 포함하며, 소속 팀컬러의 전체 능력치를 더한다", async () => {
    // 감독모드 경기 하나를 더 넣고 c팀은 상세 기록이 없는 것처럼 강화 단계를 비운다.
    await ingestMatch(pool, { match: { matchId: "m4", matchType: 52, matchDate: "2026-11-03 12:00:00" }, sides: [side("a", "WIN", 2500, 100), side("c", "LOSE", 2500, 300)] });
    await pool.query("UPDATE Match_Squad SET grade = NULL WHERE match_id = 'm4' AND user_id = 'c'");
    await pool.query("UPDATE Players SET main_ovr = 100, info_updated_at = UTC_TIMESTAMP(), nation = '잉글랜드' WHERE spid BETWEEN 300 AND 310");
    const before = await getTierMeta(pool, 52, null);
    expect(before).toMatchObject({ sides: 4, powerSides: 3, averagePower: 119 }); // c팀을 0강으로 쳐서 104로 끌어내리지 않는다

    // 잉글랜드 2단계(11명)에 전체 능력치 +2가 붙으면, 골키퍼까지 11명 모두 받아 팀 OVR이 2 오른다.
    await pool.query(`UPDATE Team_Color_Levels SET effects = '["전체 능력치 +2"]' WHERE team_color_id = 2 AND level = 2`);
    await expect(getTierMeta(pool, 52, null)).resolves.toMatchObject({ powerSides: 3, averagePower: 121 });
  });
});
