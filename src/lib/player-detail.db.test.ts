// 선수 상세와 검색을 테스트 DB에서 검증한다. 기대값은 손으로 계산했다.
import type { Pool } from "mysql2/promise";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ingestMatch } from "./ingest";
import { cleanTraits, getPlayerDetail, searchPlayers } from "./player-detail";
import { clearTables, createTestDb, dropTestDb } from "./test-db";
import type { MatchResult, PlayerRecord, SideRow } from "./transform";

let pool: Pool;
let counter = 0;

beforeAll(async () => {
  pool = await createTestDb();
});
afterAll(async () => {
  await dropTestDb(pool);
});
beforeEach(async () => {
  await clearTables(pool);
});

const record = (goals: number, assists: number): PlayerRecord => ({ grade: 8, goals, assists, shots: 0, effectiveShots: 0, passTry: 10, passSuccess: 10, dribbleTry: 0, dribbleSuccess: 0, possessionTry: 0, possessionSuccess: 0, aerialTry: 0, aerialSuccess: 0, blockTry: 0, blocks: 0, tackleTry: 0, tackles: 0, intercepts: 0, yellowCards: 0, redCards: 0 });

function side(userId: string, result: MatchResult, spid: number, position: number, rating: number, goals = 0, assists = 0, matchEndType = 0): SideRow {
  return {
    userId, nickname: `닉-${userId}`, result, division: null, matchEndType, formation: "4-2-3-1", possession: 50,
    goals: 0, ownGoals: 0, shootoutScore: 0, goalTimes: [],
    stats: { shots: 10, effectiveShots: 5, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5, fouls: 1 },
    squad: [{ spid, position, rating, record: record(goals, assists) }, { spid: 900 + counter, position: 28, rating: 0, record: record(0, 0) }],
    extras: {
      shortPassTry: 0, shortPassSuccess: 0, longPassTry: 0, longPassSuccess: 0, throughPassTry: 0, throughPassSuccess: 0,
      lobbedThroughPassTry: 0, lobbedThroughPassSuccess: 0, drivenPassTry: 0, drivenPassSuccess: 0, bouncingPassTry: 0, bouncingPassSuccess: 0,
      shotsInBox: 0, goalsInBox: 0, shotsOutBox: 0, goalsOutBox: 0, shotsHeading: 0, goalsHeading: 0, blockTry: 0, blockSuccess: 0,
      yellowCards: 0, redCards: 0, cornerKicks: 0, offsides: 0, dribbleDistance: 0, averageRating: 6, controller: "gamepad", shots: [],
    },
  };
}

async function play(a: SideRow, b: SideRow, matchType = 50) {
  await ingestMatch(pool, { match: { matchId: `m${++counter}`, matchType, matchDate: "2026-11-01 12:00:00" }, sides: [a, b] });
}

async function seed() {
  // 카드 101(손흥민 시즌 101)이 a로 ST 2경기(1승 1패), b로 LW 1경기(무), 감독모드 1경기에 나온다.
  await play(side("a", "WIN", 101000001, 25, 8, 2, 1), side("x", "LOSE", 500, 25, 6));
  await play(side("a", "LOSE", 101000001, 25, 6, 0, 0), side("y", "WIN", 501, 25, 7));
  await play(side("b", "DRAW", 101000001, 27, 7, 1, 0), side("z", "DRAW", 502, 25, 7));
  await play(side("a", "WIN", 101000001, 25, 9, 1, 1), side("x", "LOSE", 503, 25, 6), 52);
  await play(side("a", "WIN", 101000001, 25, 10, 5, 5, 1), side("y", "LOSE", 504, 25, 0, 0, 0, 2)); // 몰수: 경기당 지표에서 빠진다
  await pool.query("INSERT INTO Seasons (season_id, name) VALUES (101, 'TOTY'), (102, 'ICON')");
  await pool.query(
    `UPDATE Players SET name = '손흥민', salary = 30, nation = '대한민국', main_position = 27, main_ovr = 120, skill_moves = 5,
       left_foot = 5, right_foot = 5, height_cm = 183, weight_kg = 78, traits = JSON_ARRAY('강철 체력', ', 감아차기'), info_updated_at = UTC_TIMESTAMP()
     WHERE spid = 101000001`,
  );
  await pool.query("INSERT INTO Players (spid, name, main_ovr, salary, info_updated_at) VALUES (102000001, '손흥민', 125, 33, UTC_TIMESTAMP()), (102000002, '손흥민', NULL, NULL, NULL)");
  await pool.query("INSERT INTO Player_Position_Ovr VALUES (101000001, 27, 120), (101000001, 25, 118)");
  await pool.query("INSERT INTO Player_Abilities VALUES (101000001, 'sprintspeed', 130), (101000001, 'finishing', 125)");
  await pool.query("INSERT INTO Player_Clubs (spid, club, from_year, to_year, is_loan) VALUES (101000001, '토트넘 홋스퍼', 2015, 2025, FALSE), (101000001, '함부르크 SV', 2010, 2013, FALSE)");
  await pool.query(
    `INSERT INTO Player_Prices (spid, grade, source, price, price_date) VALUES
     (101000001, 5, 'inven', 1000, CURDATE() - INTERVAL 10 DAY), (101000001, 5, 'trade', 1200, CURDATE() - INTERVAL 10 DAY),
     (101000001, 8, 'inven', 9999, CURDATE() - INTERVAL 200 DAY)`,
  );
  await pool.query("INSERT INTO Team_Colors VALUES (1, '토트넘 홋스퍼', 11), (2, '대한민국', 12), (3, '레알 마드리드', 11)");
  await pool.query(`INSERT INTO Team_Color_Levels VALUES (1, 1, 3, '["체력 +1"]'), (1, 2, 5, '["체력 +2"]'), (2, 1, 3, '["패스 +1"]'), (3, 1, 3, '["슛 +1"]')`);
}

describe("getPlayerDetail", () => {
  it("기본 정보, 자리별 OVR, 능력치, 소속, 특성을 낸다", async () => {
    await seed();
    const detail = (await getPlayerDetail(pool, 101000001))!;
    expect(detail).toMatchObject({ name: "손흥민", season: "TOTY", salary: 30, mainPosition: 27, mainOvr: 120, skillMoves: 5, heightCm: 183 });
    expect(detail.traits).toEqual(["강철 체력", "감아차기"]);
    expect(detail.positionOvr).toEqual({ 25: 118, 27: 120 });
    expect(detail.abilities).toEqual({ sprintspeed: 130, finishing: 125 });
    expect(detail.clubs.map((club) => club.club)).toEqual(["함부르크 SV", "토트넘 홋스퍼"]);
  });

  it("시세는 단계별 최근 값만, 같은 날이면 거래가를 먼저, 90일이 지난 값은 뺀다", async () => {
    await seed();
    const detail = (await getPlayerDetail(pool, 101000001))!;
    expect(detail.prices).toEqual([expect.objectContaining({ grade: 5, price: 1200, source: "trade" })]);
  });

  it("소속 클럽과 국적으로 들어가는 팀컬러만 단계별로 낸다", async () => {
    await seed();
    const detail = (await getPlayerDetail(pool, 101000001))!;
    expect(detail.teamColors.map((color) => [color.name, color.levels.map((level) => level.requiredCount)])).toEqual([
      ["토트넘 홋스퍼", [3, 5]],
      ["대한민국", [3]],
    ]);
  });

  it("모드별 실제 성적: 몰수 경기와 교체 대기는 빼고 승률·평점·자리를 센다", async () => {
    await seed();
    const [official, manager] = (await getPlayerDetail(pool, 101000001))!.stats;
    expect(official).toMatchObject({ matchType: 50, appearances: 3, users: 2, avgRating: 7, goalsPerGame: 1 });
    expect(official.winRate).toBeCloseTo(100 / 3, 1);
    expect(official.assistsPerGame).toBeCloseTo(1 / 3);
    expect(official.positions).toEqual([{ position: 25, games: 3 }, { position: 27, games: 1 }]); // 자리 집계는 몰수 포함
    expect(manager).toMatchObject({ matchType: 52, appearances: 1, avgRating: 9, winRate: 100 });
  });

  it("같은 선수의 다른 시즌은 정보가 있는 카드만 OVR 순으로 낸다", async () => {
    await seed();
    expect((await getPlayerDetail(pool, 101000001))!.otherSeasons).toEqual([{ spid: 102000001, season: "ICON", mainOvr: 125, salary: 33 }]);
  });

  it("없는 카드는 null이다", async () => {
    await expect(getPlayerDetail(pool, 1)).resolves.toBeNull();
  });
});

describe("searchPlayers", () => {
  it("이름 일부로 찾고, 정보가 있는 카드와 출전이 많은 카드를 먼저 낸다", async () => {
    await seed();
    expect((await searchPlayers(pool, "흥민")).map((row) => row.spid)).toEqual([101000001, 102000001, 102000002]);
    await expect(searchPlayers(pool, "  ")).resolves.toEqual([]);
    await expect(searchPlayers(pool, "%")).resolves.toEqual([]); // 와일드카드를 글자로 다룬다
  });

  it("특성 문자열을 다듬는다", () => {
    expect(cleanTraits(["a", ", b", " , ", "c,"])).toEqual(["a", "b", "c"]);
    expect(cleanTraits('["x", ", y"]')).toEqual(["x", "y"]);
    expect(cleanTraits(null)).toEqual([]);
  });
});
