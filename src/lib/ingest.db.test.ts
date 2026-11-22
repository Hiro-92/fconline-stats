// 실제 MySQL에서 실행하는 통합 테스트. 전용 DB(fconline_test)를 새로 만들어 쓰며 fconline은 건드리지 않는다.
// 실행: npm run test:db (MySQL이 실행 중이어야 한다: npm run db:start)
import type { Pool, RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { enrichMatch, ingestMatch, recordApiCall, syncUser } from "./ingest";
import type { NexonClient } from "./nexon";
import { clearTables, createTestDb, dropTestDb, TEST_DB } from "./test-db";
import type { NormalizedMatch, RawMatch, SideRow } from "./transform";

let pool: Pool;

function side(userId: string, nickname: string, result: SideRow["result"], overrides: Partial<SideRow> = {}): SideRow {
  return {
    userId,
    nickname,
    result,
    division: null,
    matchEndType: 0,
    formation: "4-2-3-1",
    possession: 50,
    goals: 1,
    ownGoals: 0,
    shootoutScore: 0,
    goalTimes: [300],
    stats: { shots: 9, effectiveShots: 5, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5, fouls: 1 },
    squad: [
      { spid: 101, position: 25, rating: 8.5 },
      { spid: 102, position: 28, rating: null },
    ],
    ...overrides,
  };
}

function match(matchId: string, a: SideRow = side("a", "알파", "WIN"), b: SideRow = side("b", "베타", "LOSE")): NormalizedMatch {
  return { match: { matchId, matchType: 50, matchDate: "2026-11-01 12:00:00" }, sides: [a, b] };
}

async function counts() {
  const [rows] = await pool.query<RowDataPacket[]>(`
    SELECT (SELECT COUNT(*) FROM Users) AS users,
           (SELECT COUNT(*) FROM Matches) AS matches,
           (SELECT COUNT(*) FROM Match_Details) AS details,
           (SELECT COUNT(*) FROM Match_Squad) AS squad`);
  return { ...rows[0] };
}

async function record(userId: string) {
  const [rows] = await pool.query<RowDataPacket[]>("SELECT wins, draws, losses FROM Users WHERE user_id = ?", [userId]);
  return { ...rows[0] };
}

beforeAll(async () => {
  pool = await createTestDb();
});

afterAll(async () => {
  await dropTestDb(pool);
});

beforeEach(async () => {
  await clearTables(pool);
});

describe("ingestMatch", () => {
  it("매치 1건을 전 테이블에 적재하고 트리거로 전적을 갱신한다", async () => {
    await expect(ingestMatch(pool, match("m1"))).resolves.toBe(true);
    expect(await counts()).toEqual({ users: 2, matches: 1, details: 2, squad: 4 });
    expect(await record("a")).toEqual({ wins: 1, draws: 0, losses: 0 });
    expect(await record("b")).toEqual({ wins: 0, draws: 0, losses: 1 });
  });

  it("같은 매치를 다시 적재해도 행 수와 전적이 그대로다 (멱등성)", async () => {
    await ingestMatch(pool, match("m1"));
    await expect(ingestMatch(pool, match("m1"))).resolves.toBe(false);
    expect(await counts()).toEqual({ users: 2, matches: 1, details: 2, squad: 4 });
    expect(await record("a")).toEqual({ wins: 1, draws: 0, losses: 0 });
  });

  it("중간에 실패하면 매치 전체가 롤백된다", async () => {
    await ingestMatch(pool, match("m1"));
    const bad = side("b", "베타", "LOSE", { squad: [{ spid: 101, position: 25, rating: 99 }] });
    await expect(ingestMatch(pool, match("m2", side("a", "알파", "WIN"), bad))).rejects.toThrow();
    expect(await counts()).toEqual({ users: 2, matches: 1, details: 2, squad: 4 });
    expect(await record("a")).toEqual({ wins: 1, draws: 0, losses: 0 });
  });

  it("다른 유저가 같은 닉네임을 써도, 닉네임이 바뀌어도 적재된다", async () => {
    await ingestMatch(pool, match("m1"));
    await ingestMatch(pool, match("m2", side("a", "베타", "DRAW"), side("c", "베타", "DRAW")));
    const [rows] = await pool.query<RowDataPacket[]>("SELECT nickname FROM Users WHERE user_id = 'a'");
    expect(rows[0].nickname).toBe("베타");
    expect(await record("a")).toEqual({ wins: 1, draws: 1, losses: 0 });
  });

  it("goal_times와 한글 닉네임을 그대로 저장한다", async () => {
    await ingestMatch(pool, match("m1", side("a", "알파", "WIN", { goalTimes: [300, 2760] })));
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT goal_times, JSON_EXTRACT(goal_times, '$[1]') AS second, nickname FROM Match_Details JOIN Users USING (user_id) WHERE user_id = 'a'",
    );
    expect(rows[0].goal_times).toEqual([300, 2760]);
    expect(Number(rows[0].second)).toBe(2760);
    expect(rows[0].nickname).toBe("알파");
  });
});

describe("선수별 상세 기록", () => {
  const record = { grade: 8, goals: 1, assists: 0, shots: 3, effectiveShots: 2, passTry: 20, passSuccess: 15, dribbleTry: 4, dribbleSuccess: 2, possessionTry: 5, possessionSuccess: 3, aerialTry: 1, aerialSuccess: 1, blockTry: 0, blocks: 0, tackleTry: 2, tackles: 1, intercepts: 3, yellowCards: 0, redCards: 0 };
  const extras = {
    shortPassTry: 90, shortPassSuccess: 80, longPassTry: 5, longPassSuccess: 2, throughPassTry: 10, throughPassSuccess: 6,
    lobbedThroughPassTry: 1, lobbedThroughPassSuccess: 0, drivenPassTry: 3, drivenPassSuccess: 3, bouncingPassTry: 0, bouncingPassSuccess: 0,
    shotsInBox: 4, goalsInBox: 1, shotsOutBox: 1, goalsOutBox: 0, shotsHeading: 1, goalsHeading: 0, blockTry: 2, blockSuccess: 1,
    yellowCards: 1, redCards: 0, cornerKicks: 2, offsides: 1, dribbleDistance: 70, averageRating: 6.5, controller: "gamepad",
    shots: [{ shotNo: 1, seconds: 100, spid: 1, shotType: 1, result: 3, x: 0.9, y: 0.5, inBox: true, hitPost: false, assistSpid: null }],
  };
  const detailed = (matchId: string) => match(
    matchId,
    side("a", "알파", "WIN", { squad: [{ spid: 1, position: 25, rating: 7, record }], extras }),
    side("b", "베타", "LOSE", { squad: [{ spid: 2, position: 25, rating: 6, record: { ...record, grade: 3 } }], extras: { ...extras, shots: [] } }),
  );
  const squadRow = async () => {
    const [rows] = await pool.query<RowDataPacket[]>("SELECT grade, pass_try, pass_success, intercepts FROM Match_Squad WHERE match_id = 'm1' AND spid = 1");
    return rows[0];
  };

  it("새 경기를 적재할 때 함께 저장한다", async () => {
    await ingestMatch(pool, detailed("m1"));
    expect(await squadRow()).toEqual({ grade: 8, pass_try: 20, pass_success: 15, intercepts: 3 });
    const [details] = await pool.query<RowDataPacket[]>("SELECT detail_level, through_pass_try, shots_in_box, controller FROM Match_Details WHERE match_id = 'm1' AND user_id = 'a'");
    expect(details[0]).toEqual({ detail_level: 1, through_pass_try: 10, shots_in_box: 4, controller: "gamepad" });
    const [shots] = await pool.query<RowDataPacket[]>("SELECT seconds, result FROM Match_Shots WHERE match_id = 'm1'");
    expect(shots).toEqual([{ seconds: 100, result: 3 }]);
  });

  it("옛 경기를 재수집해도 전적은 그대로이고 다시 실행해도 행이 늘지 않는다", async () => {
    const basic = detailed("m1");
    await ingestMatch(pool, { ...basic, sides: basic.sides.map((row) => ({ ...row, extras: undefined, squad: row.squad.map((player) => ({ ...player, record: undefined })) })) as NormalizedMatch["sides"] });
    expect(await squadRow()).toEqual({ grade: null, pass_try: null, pass_success: null, intercepts: null });
    const before = await counts();

    expect(await enrichMatch(pool, basic)).toBe(true);
    expect(await enrichMatch(pool, basic)).toBe(true);

    expect(await squadRow()).toEqual({ grade: 8, pass_try: 20, pass_success: 15, intercepts: 3 });
    expect(await counts()).toEqual(before);
    const [shots] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS n FROM Match_Shots WHERE match_id = 'm1'");
    expect(Number(shots[0].n)).toBe(1);
  });

  it("재수집할 때 비어 있던 등급을 채우고, 응답에 등급이 없으면 기존 값을 지우지 않는다", async () => {
    const basic = detailed("m1");
    await ingestMatch(pool, { ...basic, sides: basic.sides.map((row) => ({ ...row, extras: undefined })) as NormalizedMatch["sides"] });
    await enrichMatch(pool, { ...basic, sides: basic.sides.map((row, i) => ({ ...row, division: i === 0 ? 2500 : null })) as NormalizedMatch["sides"] });
    const division = async () => (await pool.query<RowDataPacket[]>("SELECT user_id, division FROM Match_Details WHERE match_id = 'm1' ORDER BY user_id"))[0];
    expect(await division()).toEqual([{ user_id: "a", division: 2500 }, { user_id: "b", division: null }]);
    await enrichMatch(pool, basic); // 등급 없는 응답
    expect((await division())[0].division).toBe(2500);
  });

  it("없는 경기는 재수집하지 않는다", async () => {
    await expect(enrichMatch(pool, detailed("none"))).resolves.toBe(false);
  });
});

describe("제약 조건", () => {
  it("점유율이 범위를 벗어나면 거부한다", async () => {
    await expect(ingestMatch(pool, match("m1", side("a", "알파", "WIN", { possession: 101 })))).rejects.toThrow();
    expect((await counts()).matches).toBe(0);
  });
});

describe("syncUser", () => {
  const raw = (matchId: string): RawMatch => ({
    matchId,
    matchType: 50,
    matchDate: "2026-11-01T12:00:00",
    matchInfo: [
      { ouid: "a", nickname: "알파", matchDetail: { matchResult: "승", possession: 50 } },
      { ouid: "b", nickname: "베타", matchDetail: { matchResult: "패", possession: 50 } },
    ],
  });

  it("DB에 없는 경기만 상세 호출하고 동기화 시각을 기록한다", async () => {
    await ingestMatch(pool, match("old"));
    const requested: string[] = [];
    const nexon = {
      getMatchIds: async () => ["old", "new1", "new2"],
      getMatchDetail: async (id: string) => {
        requested.push(id);
        return raw(id);
      },
    } as unknown as NexonClient;

    await expect(syncUser(pool, nexon, "a", 3, 50)).resolves.toEqual({ listed: 3, inserted: 2, skipped: 0 });
    expect(requested).toEqual(["new1", "new2"]);
    const [rows] = await pool.query<RowDataPacket[]>("SELECT last_synced_at FROM Users WHERE user_id = 'a'");
    expect(rows[0].last_synced_at).not.toBeNull();
  });
});

describe("recordApiCall", () => {
  it("호출 수를 누적해 반환한다", async () => {
    await expect(recordApiCall(pool)).resolves.toBe(1);
    await expect(recordApiCall(pool)).resolves.toBe(2);
  });
});

describe("refresh_leaderboards", () => {
  it("승률 순위와 포메이션 순위를 재집계하고 최소 표본 미달은 제외한다", async () => {
    await ingestMatch(pool, match("m1"));
    await ingestMatch(pool, match("m2"));
    await ingestMatch(pool, match("m3", side("a", "알파", "LOSE", { formation: "4-4-2" }), side("c", "감마", "WIN", { formation: "4-4-2" })));
    await pool.query("CALL refresh_leaderboards(2, 3)");

    const [users] = await pool.query<RowDataPacket[]>("SELECT user_id, rank_no, games, win_rate FROM Leaderboard_Users ORDER BY rank_no");
    expect(users.map((row) => [row.user_id, row.rank_no, row.games, Number(row.win_rate)])).toEqual([
      ["a", 1, 3, 66.67],
      ["b", 2, 2, 0],
    ]);

    const [formations] = await pool.query<RowDataPacket[]>("SELECT formation, games FROM Leaderboard_Formations");
    expect(formations.map((row) => [row.formation, row.games])).toEqual([["4-2-3-1", 4]]);
  });

  it("주기 실행 EVENT가 등록되어 있고 스케줄러가 켜져 있다", async () => {
    const [events] = await pool.query<RowDataPacket[]>(
      "SELECT STATUS AS status FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ? AND EVENT_NAME = 'ev_refresh_leaderboards'",
      [TEST_DB],
    );
    expect(events[0]?.status).toBe("ENABLED");
    const [scheduler] = await pool.query<RowDataPacket[]>("SELECT @@event_scheduler AS value");
    expect(scheduler[0].value).toBe("ON");
  });
});
