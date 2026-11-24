// 실제 MySQL에서 실행하는 조회·동기화 통합 테스트. 실행: npm run test:db
import type { Pool, RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ingestMatch, nextUserToSync } from "./ingest";
import { DailyLimitError, NexonApiError, type NexonClient } from "./nexon";
import { getLeaderboards, getMatchDetail, getRecentMatches, getRecentSummary, getUser } from "./queries";
import { getStoredUser, resolveUser } from "./sync";
import { clearTables, createTestDb, dropTestDb } from "./test-db";
import type { MatchResult, NormalizedMatch, RawMatch, SideRow } from "./transform";

let pool: Pool;

beforeAll(async () => {
  pool = await createTestDb();
});
afterAll(async () => {
  await dropTestDb(pool);
});
beforeEach(async () => {
  await clearTables(pool);
});

function side(userId: string, nickname: string, result: MatchResult, overrides: Partial<SideRow> = {}): SideRow {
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
      { spid: 868000001, position: 25, rating: 8.5 },
      { spid: 868000002, position: 0, rating: 6 },
      { spid: 868000003, position: 28, rating: null },
    ],
    ...overrides,
  };
}

function match(id: string, date: string, a: SideRow, b: SideRow): NormalizedMatch {
  return { match: { matchId: id, matchType: 50, matchDate: date }, sides: [a, b] };
}

const day = (n: number) => `2026-10-${String(n).padStart(2, "0")} 12:00:00`;

describe("getRecentMatches", () => {
  it("최신순으로 제한 개수만 상대 정보와 함께 반환한다", async () => {
    await ingestMatch(pool, match("old", day(1), side("a", "알파", "LOSE"), side("b", "베타", "WIN", { goals: 3, formation: "4-4-2" })));
    await ingestMatch(pool, match("new", day(2), side("a", "알파", "WIN", { goals: 2 }), side("c", "감마", "LOSE", { goals: 0 })));
    await ingestMatch(pool, match("other", day(3), side("b", "베타", "DRAW"), side("c", "감마", "DRAW")));

    const rows = await getRecentMatches(pool, "a", 20, 50);
    expect(rows.map((row) => row.matchId)).toEqual(["new", "old"]);
    expect(rows[0]).toMatchObject({ result: "WIN", goals: 2, opponentGoals: 0, opponentNickname: "감마" });
    expect(rows[1]).toMatchObject({ opponentFormation: "4-4-2", opponentGoals: 3, matchDate: day(1) });
    expect(await getRecentMatches(pool, "a", 1, 50)).toHaveLength(1);
  });
});

describe("getRecentSummary", () => {
  it("최근 20경기만 집계하고 NULL 포메이션은 선호 포메이션에서 뺀다", async () => {
    // 가장 오래된 1경기는 20경기 밖이므로 패배가 집계되면 안 된다.
    await ingestMatch(pool, match("m0", day(1), side("a", "알파", "LOSE"), side("b", "베타", "WIN")));
    for (let i = 1; i <= 20; i++) {
      const mine = i <= 15 ? side("a", "알파", "WIN", { formation: "4-2-2-2" }) : side("a", "알파", "DRAW", { formation: null });
      await ingestMatch(pool, match(`m${i}`, `2026-10-02 ${String(i).padStart(2, "0")}:00:00`, mine, side("b", "베타", i <= 15 ? "LOSE" : "DRAW")));
    }
    expect(await getRecentSummary(pool, "a", 50)).toEqual({
      games: 20,
      wins: 15,
      draws: 5,
      losses: 0,
      winRate: 75,
      preferredFormation: "4-2-2-2",
    });
  });

  it("경기가 없으면 games 0", async () => {
    await pool.query("INSERT INTO Users (user_id, nickname) VALUES ('z', '제타')");
    expect(await getRecentSummary(pool, "z", 50)).toEqual({ games: 0, wins: 0, draws: 0, losses: 0, winRate: 0, preferredFormation: null });
  });
});

describe("getMatchDetail", () => {
  it("양쪽 스탯과 스쿼드를 이름·시즌과 함께 포지션 순으로 반환한다", async () => {
    await ingestMatch(pool, match("m1", day(1), side("a", "알파", "WIN", { goalTimes: [300, 4327] }), side("b", "베타", "LOSE")));
    await pool.query("INSERT INTO Seasons (season_id, name) VALUES (868, '테스트시즌')");
    await pool.query("UPDATE Players SET name = '손흥민' WHERE spid = 868000001");

    const detail = await getMatchDetail(pool, "m1");
    expect(detail?.matchDate).toBe(day(1));
    expect(detail?.sides.map((s) => s.nickname)).toEqual(["알파", "베타"]);
    const alpha = detail!.sides[0];
    expect(alpha.goalTimes).toEqual([300, 4327]);
    expect(alpha.stats).toMatchObject({ shots: 9, passTry: 100, passSuccess: 80 });
    expect(alpha.squad.map((p) => p.position)).toEqual([0, 25, 28]);
    expect(alpha.squad[1]).toEqual({ spid: 868000001, position: 25, rating: 8.5, name: "손흥민", season: "테스트시즌", passTry: null, passSuccess: null });
    expect(alpha.squad[2]).toMatchObject({ rating: null, name: null, season: "테스트시즌" });
  });

  it("없는 매치는 null", async () => {
    await expect(getMatchDetail(pool, "none")).resolves.toBeNull();
  });
});

describe("getLeaderboards", () => {
  it("순위대로 닉네임과 함께 반환한다", async () => {
    await ingestMatch(pool, match("m1", day(1), side("a", "알파", "WIN"), side("b", "베타", "LOSE")));
    await pool.query("CALL refresh_leaderboards(1, 1)");
    const boards = await getLeaderboards(pool, 10, 50);
    expect(boards.users.map((u) => [u.rankNo, u.nickname, u.winRate])).toEqual([[1, "알파", 100], [2, "베타", 0]]);
    expect(boards.formations[0]).toMatchObject({ formation: "4-2-3-1", games: 2, winRate: 50 });
    expect(boards.totalMatches).toBe(1);
  });
});

describe("현재 등급", () => {
  it("가장 최근 경기의 등급을 쓰고, 값이 없는 경기는 건너뛴다", async () => {
    await ingestMatch(pool, match("m1", day(1), side("a", "알파", "WIN", { division: 2000 }), side("b", "베타", "LOSE", { division: 1800 })));
    await ingestMatch(pool, match("m2", day(2), side("a", "알파", "WIN", { division: 1800 }), side("b", "베타", "LOSE")));
    await ingestMatch(pool, match("m3", day(3), side("a", "알파", "WIN"), side("c", "감마", "LOSE")));
    expect((await getUser(pool, "a", 50))?.currentTier).toBe("마스터2");
    expect((await getUser(pool, "b", 50))?.currentTier).toBe("마스터2");
    expect((await getUser(pool, "c", 50))?.currentTier).toBeNull();
  });
});

describe("nextUserToSync", () => {
  beforeEach(async () => {
    await ingestMatch(pool, match("m1", day(1), side("a", "알파", "WIN", { division: 1700 }), side("b", "베타", "LOSE", { division: 2000 })));
    await ingestMatch(pool, match("m2", day(1), side("c", "감마", "WIN", { division: 900 }), side("d", "델타", "LOSE")));
  });

  it("아직 수집하지 않은 유저를 먼저 고른다", async () => {
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() WHERE user_id IN ('a', 'b', 'd')");
    expect((await nextUserToSync(pool, 50))?.userId).toBe("c");
  });

  it("24시간 안에 수집한 유저는 고르지 않는다", async () => {
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() - INTERVAL 23 HOUR");
    await expect(nextUserToSync(pool, 50)).resolves.toBeNull();
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() - INTERVAL 25 HOUR WHERE user_id = 'c'");
    expect((await nextUserToSync(pool, 50))?.userId).toBe("c");
  });

  it("모두 수집했으면 가장 오래전 유저를 고른다", async () => {
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() - INTERVAL 3 DAY");
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() - INTERVAL 4 DAY WHERE user_id = 'b'");
    expect((await nextUserToSync(pool, 50))?.userId).toBe("b");
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP()");
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() - INTERVAL 2 DAY WHERE user_id = 'b'");
    expect((await nextUserToSync(pool, 50))?.userId).toBe("b");
  });

  it("등급 구간 밖이거나 등급 기록이 없는 유저는 고르지 않는다", async () => {
    const range = { from: 1700, to: 2000 };
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() WHERE user_id = 'a'");
    expect((await nextUserToSync(pool, 50, range))?.userId).toBe("b");
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() - INTERVAL 2 DAY WHERE user_id = 'a'");
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() WHERE user_id = 'b'");
    expect((await nextUserToSync(pool, 50, range))?.userId).toBe("a");
    await expect(nextUserToSync(pool, 50, { from: 3000, to: 3100 })).resolves.toBeNull();
  });

  it("모드를 주면 그 모드의 등급만 본다", async () => {
    const range = { from: 1700, to: 2000 };
    await expect(nextUserToSync(pool, 52, range)).resolves.toBeNull();
    expect((await nextUserToSync(pool, 50, range))?.userId).toBe("a");
  });

  it("구간의 앞뒤를 바꿔 써도 같다", async () => {
    expect((await nextUserToSync(pool, 50, { from: 2000, to: 1700 }))?.userId).toBe("a");
  });

  it("그 모드의 경기 기록이 없는 유저는 고르지 않는다", async () => {
    // 감독모드에만 나온 e가 아직 수집되지 않았어도, 공식경기 수집은 공식경기 유저만 고른다.
    await ingestMatch(pool, { match: { matchId: "k1", matchType: 52, matchDate: day(5) }, sides: [side("e", "엡실론", "WIN"), side("f", "제타", "LOSE")] });
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() WHERE user_id IN ('a', 'b', 'c', 'd')");
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() - INTERVAL 2 DAY WHERE user_id = 'd'");
    expect((await nextUserToSync(pool, 50))?.userId).toBe("d");
    expect((await nextUserToSync(pool, 52))?.userId).toBe("e");
  });

  it("아직 수집하지 않은 유저 중에서는 그 모드 경기에 가장 최근에 나온 유저부터 고른다", async () => {
    await ingestMatch(pool, match("m3", day(9), side("z", "제트", "WIN"), side("a", "알파", "LOSE")));
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() WHERE user_id = 'a'");
    // z와 a는 9일, 나머지는 1일에 마지막으로 나왔다. a는 이미 수집했으므로 z가 먼저다.
    expect((await nextUserToSync(pool, 50))?.userId).toBe("z");
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() WHERE user_id = 'z'");
    expect((await nextUserToSync(pool, 50))?.userId).toBe("b");
  });

  it("웹에서 검색된 유저는 하루 넘게 수집되지 않았으면 먼저 고른다", async () => {
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() - INTERVAL 2 DAY WHERE user_id = 'd'");
    await pool.query("INSERT INTO User_Mode_Sync (user_id, match_type, synced_at) VALUES ('d', 50, UTC_TIMESTAMP() - INTERVAL 2 DAY)");
    // 미수집 유저 a·b·c보다 앞선다.
    expect((await nextUserToSync(pool, 50))?.userId).toBe("d");
    // 다른 모드의 검색 기록은 보지 않는다.
    await expect(nextUserToSync(pool, 52)).resolves.toBeNull();
    // 24시간 안에 받았으면 고르지 않는다.
    await pool.query("UPDATE Users SET last_synced_at = UTC_TIMESTAMP() - INTERVAL 1 HOUR WHERE user_id = 'd'");
    expect((await nextUserToSync(pool, 50))?.userId).toBe("a");
  });
});

describe("resolveUser", () => {
  const raw = (id: string): RawMatch => ({
    matchId: id,
    matchType: 50,
    matchDate: "2026-11-01T12:00:00",
    matchInfo: [
      { ouid: "a", nickname: "알파", matchDetail: { matchResult: "승", possession: 50 } },
      { ouid: "b", nickname: "베타", matchDetail: { matchResult: "패", possession: 50 } },
    ],
  });

  function fakeNexon(overrides: Partial<Record<keyof NexonClient, unknown>> = {}) {
    return {
      getOuid: vi.fn(async () => "a"),
      getMatchIds: vi.fn(async () => ["m1"]),
      getMatchDetail: vi.fn(async (id: string) => raw(id)),
      getMaxDivision: vi.fn(async () => [
        { matchType: 52, division: 900, achievementDate: "2026-01-01T00:00:00" },
        { matchType: 50, division: 1800, achievementDate: "2026-01-01T00:00:00" },
      ]),
      ...overrides,
    } as unknown as NexonClient & { getOuid: ReturnType<typeof vi.fn> };
  }

  it("처음 검색하면 API로 수집하고 공식경기 최고 등급을 저장한다", async () => {
    const nexon = fakeNexon();
    const out = await resolveUser(pool, nexon, "알파", 50);
    expect(out.status).toBe("synced");
    expect(out.userId).toBe("a");
    const user = await getUser(pool, "a", 50);
    expect(user).toMatchObject({ nickname: "알파", highestTier: "마스터2", wins: 1 });
    expect(user?.lastSyncedAt).not.toBeNull();
  });

  it("감독모드와 공식경기를 함께 쌓고, 최고 등급은 모드별로 저장한다", async () => {
    const nexon = fakeNexon();
    await resolveUser(pool, nexon, "알파", 50);
    expect((nexon.getMatchIds as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[1]).sort()).toEqual([50, 52]);
    expect((await getUser(pool, "a", 50))?.highestTier).toBe("마스터2");
    expect((await getUser(pool, "a", 52))?.highestTier).toBe("챔피언스");
  });

  it("다른 모드 화면으로 바꿔 다시 요청해도 3분 안이면 API를 부르지 않는다", async () => {
    await resolveUser(pool, fakeNexon(), "알파", 50);
    const other = fakeNexon();
    expect((await resolveUser(pool, other, "알파", 52)).status).toBe("cached");
    expect(other.getMatchIds).not.toHaveBeenCalled();
    expect(other.getOuid).not.toHaveBeenCalled();
  });

  it("한 모드만 간격이 지났으면 그 모드만 받는다", async () => {
    await resolveUser(pool, fakeNexon(), "알파", 50);
    await pool.query("UPDATE User_Mode_Sync SET synced_at = UTC_TIMESTAMP() - INTERVAL 4 MINUTE WHERE match_type = 52");
    const again = fakeNexon();
    expect((await resolveUser(pool, again, "알파", 50)).status).toBe("synced");
    expect((again.getMatchIds as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[1])).toEqual([52]);
    expect(again.getMaxDivision).not.toHaveBeenCalled(); // 24시간 안에 확인했다
  });

  it("24시간이 지나면 ouid와 최고 등급을 다시 확인한다", async () => {
    await resolveUser(pool, fakeNexon(), "알파", 50);
    await pool.query("UPDATE Users SET ouid_checked_at = UTC_TIMESTAMP() - INTERVAL 25 HOUR, division_checked_at = UTC_TIMESTAMP() - INTERVAL 25 HOUR");
    await pool.query("UPDATE User_Mode_Sync SET synced_at = UTC_TIMESTAMP() - INTERVAL 4 MINUTE");
    const improved = fakeNexon({ getMaxDivision: vi.fn(async () => [{ matchType: 50, division: 800, achievementDate: "2026-11-01T00:00:00" }]) });
    await resolveUser(pool, improved, "알파", 50);
    expect(improved.getOuid).toHaveBeenCalledOnce();
    expect((await getUser(pool, "a", 50))?.highestTier).toBe("슈퍼 챔피언스");
  });

  it("다루지 않는 모드의 최고 등급은 저장하지 않는다", async () => {
    await resolveUser(pool, fakeNexon({ getMaxDivision: async () => [{ matchType: 214, division: 2500, achievementDate: "2020-07-07T00:00:00" }] }), "알파", 50);
    const [rows] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS n FROM User_Tiers");
    expect(rows[0].n).toBe(0);
  });

  it("최근 경기에 등급이 없으면 그 경기만 다시 받아 채운다", async () => {
    await ingestMatch(pool, match("m1", "2026-11-01 12:00:00", side("a", "알파", "WIN"), side("b", "베타", "LOSE")));
    const detail = raw("m1");
    detail.matchInfo![0].division = 1800;
    detail.matchInfo![1].division = 2000;
    const nexon = fakeNexon({ getMatchDetail: vi.fn(async () => detail) });
    await resolveUser(pool, nexon, "알파", 50);
    expect(nexon.getMatchDetail).toHaveBeenCalledOnce();
    expect((await getUser(pool, "a", 50))?.currentTier).toBe("마스터2");
    expect((await getUser(pool, "b", 50))?.currentTier).toBe("월드클래스1");
  });

  it("최근 경기에 등급이 있으면 다시 받지 않는다", async () => {
    await ingestMatch(pool, match("m1", "2026-11-01 12:00:00", side("a", "알파", "WIN", { division: 1800 }), side("b", "베타", "LOSE")));
    const nexon = fakeNexon();
    await resolveUser(pool, nexon, "알파", 50);
    expect(nexon.getMatchDetail).not.toHaveBeenCalled();
  });

  it("3분 안에 다시 검색하면 API를 전혀 부르지 않고 다음 갱신 시각을 알려 준다", async () => {
    await resolveUser(pool, fakeNexon(), "알파", 50);
    const again = fakeNexon();
    const out = await resolveUser(pool, again, "알파", 50);
    expect(out).toMatchObject({ status: "cached", userId: "a" });
    expect(out.nextSyncAt).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
    expect(again.getOuid).not.toHaveBeenCalled();
    expect(again.getMatchIds).not.toHaveBeenCalled();
  });

  it("3분이 지나면 새 경기만 받고 ouid는 다시 묻지 않는다", async () => {
    await resolveUser(pool, fakeNexon(), "알파", 50);
    await pool.query("UPDATE Match_Details SET division = 1800"); // 실제 경기에는 등급이 있다. 없으면 한 번 다시 받아 채운다
    await pool.query("UPDATE User_Mode_Sync SET synced_at = UTC_TIMESTAMP() - INTERVAL 4 MINUTE");
    const again = fakeNexon();
    expect((await resolveUser(pool, again, "알파", 50)).status).toBe("synced");
    expect(again.getOuid).not.toHaveBeenCalled();
    expect((again.getMatchIds as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[1]).sort()).toEqual([50, 52]); // 모드마다 목록 1번
    expect(again.getMatchDetail).not.toHaveBeenCalled(); // m1은 이미 DB에 있다
  });

  it("저장된 경기가 있는 유저는 화면을 열어도 API 없이 저장된 데이터를 쓴다", async () => {
    await expect(getStoredUser(pool, "알파", 50)).resolves.toBeNull(); // 아직 아무것도 없다
    await ingestMatch(pool, match("m0", day(1), side("a", "알파", "WIN"), side("b", "베타", "LOSE")));
    await expect(getStoredUser(pool, " 알파 ", 50)).resolves.toMatchObject({ status: "cached", userId: "a", nextSyncAt: null });
    await expect(getStoredUser(pool, "베타", 50)).resolves.toMatchObject({ userId: "b" }); // 상대로만 수집된 유저도 저장된 경기를 보여 준다
    await expect(getStoredUser(pool, "가".repeat(33), 50)).resolves.toBeNull();
  });

  it("동기화하면 새로 저장한 경기 수를 돌려준다", async () => {
    const out = await resolveUser(pool, fakeNexon({ getMatchIds: vi.fn(async () => ["m1", "m2"]) }), "알파", 50);
    expect(out).toMatchObject({ status: "synced", inserted: 2 });
    expect((await getStoredUser(pool, "알파", 50))?.nextSyncAt).toMatch(/^\d{4}-/);
  });

  it("새로고침을 연타하거나 동시에 들어와도 갱신권은 하나만 나간다", async () => {
    await resolveUser(pool, fakeNexon(), "알파", 50);
    await pool.query("UPDATE User_Mode_Sync SET synced_at = UTC_TIMESTAMP() - INTERVAL 4 MINUTE");
    const nexon = fakeNexon();
    const results = await Promise.all(Array.from({ length: 8 }, () => resolveUser(pool, nexon, "알파", 50)));
    // 모드마다 갱신권은 하나다. 두 모드가 서로 다른 요청에 나뉘어 갈 수는 있어도 각 모드의 목록은 한 번만 받는다.
    expect(results.filter((result) => result.status === "synced").length).toBeLessThanOrEqual(2);
    expect((nexon.getMatchIds as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[1]).sort()).toEqual([50, 52]);
  });

  it("수집만 되고 검색 동기화가 안 된 상대 유저는 API를 호출한다", async () => {
    await ingestMatch(pool, match("m0", day(1), side("a", "알파", "WIN"), side("b", "베타", "LOSE")));
    const nexon = fakeNexon();
    expect((await resolveUser(pool, nexon, "알파", 50)).status).toBe("synced");
    expect(nexon.getOuid).toHaveBeenCalledOnce();
  });

  it("없는 닉네임", async () => {
    await expect(resolveUser(pool, fakeNexon({ getOuid: async () => null }), "없음", 50)).resolves.toEqual({ status: "not_found", userId: null });
  });

  it("너무 긴 닉네임은 API를 호출하지 않는다", async () => {
    const nexon = fakeNexon();
    await expect(resolveUser(pool, nexon, "가".repeat(33), 50)).resolves.toEqual({ status: "not_found", userId: null });
    expect(nexon.getOuid).not.toHaveBeenCalled();
  });

  it("일일 한도에 걸리면 DB의 기존 데이터로 대체한다", async () => {
    await ingestMatch(pool, match("m0", day(1), side("a", "알파", "WIN"), side("b", "베타", "LOSE")));
    const nexon = fakeNexon({ getOuid: async () => { throw new DailyLimitError(); } });
    await expect(resolveUser(pool, nexon, "알파", 50)).resolves.toEqual({ status: "limit", userId: "a" });
  });

  it("넥슨 API 오류와 네트워크 오류도 기존 데이터로 대체한다", async () => {
    await ingestMatch(pool, match("m0", day(1), side("a", "알파", "WIN"), side("b", "베타", "LOSE")));
    const apiDown = fakeNexon({ getOuid: async () => { throw new NexonApiError(500, "/x", ""); } });
    await expect(resolveUser(pool, apiDown, "알파", 50)).resolves.toEqual({ status: "api_error", userId: "a" });
    const netDown = fakeNexon({ getOuid: async () => { throw new TypeError("fetch failed"); } });
    await expect(resolveUser(pool, netDown, "알파", 50)).resolves.toEqual({ status: "api_error", userId: "a" });
  });

  it("오류 시 DB에도 없으면 userId는 null이다", async () => {
    const nexon = fakeNexon({ getOuid: async () => { throw new DailyLimitError(); } });
    await expect(resolveUser(pool, nexon, "없음", 50)).resolves.toEqual({ status: "limit", userId: null });
  });

  it("DB 오류는 삼키지 않는다", async () => {
    const broken = { query: async () => { throw new Error("db down"); }, execute: async () => { throw new Error("db down"); } } as unknown as Pool;
    await expect(resolveUser(broken, fakeNexon(), "알파", 50)).rejects.toThrow("db down");
  });

  it("같은 닉네임의 다른 유저가 있어도 API가 준 ouid를 쓴다", async () => {
    await pool.query("INSERT INTO Users (user_id, nickname) VALUES ('stale', '알파')");
    const out = await resolveUser(pool, fakeNexon(), "알파", 50);
    expect(out.userId).toBe("a");
    const [rows] = await pool.query<RowDataPacket[]>("SELECT user_id FROM Users WHERE nickname = '알파' ORDER BY user_id");
    expect(rows.map((row) => row.user_id)).toEqual(["a", "stale"]);
  });
});
