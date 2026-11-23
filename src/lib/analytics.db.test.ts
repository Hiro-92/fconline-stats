// 분석 SQL을 실제 MySQL에서 검증한다. 기대값은 손으로 계산했다. 실행: npm run test:db
import type { Pool } from "mysql2/promise";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getBestEleven, getDivisionRecords, getFormationUsage, getGlobalFirstGoal, getGlobalMatchups, getGoalPeriods, getPeerComparison, getPlayStyle, getPlayerImpact, getPlayerUsage, getPlayerUsageByLine, getPlayerValue, getSquadUpgrades, getTierMatchCount, getTimeOfDay, getUserFirstGoal, getUserMatchups, getWinConditions, getWinLossProfile, zToScore } from "./analytics";
import { ingestMatch } from "./ingest";
import { getLeaderboards, getRecentMatches, getRecentSummary, getUser } from "./queries";
import { clearTables, createTestDb, dropTestDb } from "./test-db";
import type { MatchResult, SideRow, SquadRow } from "./transform";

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

function side(userId: string, result: MatchResult, overrides: Partial<SideRow> = {}): SideRow {
  return {
    userId,
    nickname: `닉-${userId}`,
    result,
    division: null,
    matchEndType: 0,
    formation: "4-2-3-1",
    possession: 50,
    goals: 0,
    ownGoals: 0,
    shootoutScore: 0,
    goalTimes: [],
    stats: { shots: 10, effectiveShots: 5, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5, fouls: 1 },
    squad: [],
    ...overrides,
  };
}

async function play(a: SideRow, b: SideRow, matchDate = "2026-10-01 12:00:00", matchType = 50) {
  await ingestMatch(pool, { match: { matchId: `m${++counter}`, matchType, matchDate }, sides: [a, b] });
}

describe("모드 분리", () => {
  const OFFICIAL = 50;
  const MANAGER = 52;
  const squadOf = (spid: number, rating: number) => [{ spid, position: 25, rating }];

  beforeEach(async () => {
    // 같은 유저가 공식경기는 이기고 감독모드는 진다.
    await play(
      side("a", "WIN", { division: 1800, formation: "4-2-3-1", possession: 70, goalTimes: [100], squad: squadOf(1, 9) }),
      side("b", "LOSE", { formation: "4-4-2", possession: 30, goalTimes: [200], squad: squadOf(2, 5) }),
      "2026-10-01 12:00:00",
      OFFICIAL,
    );
    await play(
      side("a", "LOSE", { division: 900, formation: "3-5-2", possession: 40, goalTimes: [500], squad: squadOf(3, 4) }),
      side("b", "WIN", { formation: "4-3-3", possession: 60, goalTimes: [300], squad: squadOf(4, 8) }),
      "2026-10-02 12:00:00",
      MANAGER,
    );
    await pool.query("INSERT INTO User_Tiers (user_id, match_type, highest_division) VALUES ('a', 50, 800), ('a', 52, 1000)");
  });

  it("유저 정보의 등급과 전적이 모드별이다", async () => {
    expect(await getUser(pool, "a", OFFICIAL)).toMatchObject({ currentTier: "마스터2", highestTier: "슈퍼 챔피언스", wins: 1, losses: 0 });
    expect(await getUser(pool, "a", MANAGER)).toMatchObject({ currentTier: "챔피언스", highestTier: "슈퍼 챌린지", wins: 0, losses: 1 });
  });

  it("최근 경기와 요약이 섞이지 않는다", async () => {
    expect((await getRecentMatches(pool, "a", 20, MANAGER)).map((row) => row.formation)).toEqual(["3-5-2"]);
    expect(await getRecentSummary(pool, "a", OFFICIAL)).toMatchObject({ games: 1, wins: 1, preferredFormation: "4-2-3-1" });
    expect(await getRecentSummary(pool, "a", MANAGER)).toMatchObject({ games: 1, wins: 0, preferredFormation: "3-5-2" });
  });

  it("상성이 섞이지 않는다", async () => {
    expect((await getGlobalMatchups(pool, MANAGER)).map((row) => row.myFormation).sort()).toEqual(["3-5-2", "4-3-3"]);
    expect((await getUserMatchups(pool, "a", OFFICIAL)).map((row) => row.oppFormation)).toEqual(["4-4-2"]);
  });

  it("시간대와 선제골이 섞이지 않는다", async () => {
    const timeOfDay = await getTimeOfDay(pool, "a", MANAGER);
    expect(timeOfDay.bands.reduce((sum, band) => sum + band.games, 0)).toBe(1);
    expect(await getUserFirstGoal(pool, "a", OFFICIAL)).toMatchObject({ scoredFirst: { games: 1, wins: 1 }, concededFirst: { games: 0 } });
    expect(await getUserFirstGoal(pool, "a", MANAGER)).toMatchObject({ scoredFirst: { games: 0 }, concededFirst: { games: 1, wins: 0 } });
    expect((await getGlobalFirstGoal(pool, MANAGER)).scoredFirst).toMatchObject({ games: 1, wins: 1 });
  });

  it("플레이 스타일의 모집단이 해당 모드뿐이다", async () => {
    // 공식경기 70/30 → 평균 50, 표준편차 20, z=+1 / 감독모드 40/60 → 평균 50, 표준편차 10, z=-1
    expect((await getPlayStyle(pool, "a", OFFICIAL))?.axes.dominance).toBeCloseTo(66.67, 1);
    expect((await getPlayStyle(pool, "a", MANAGER))?.axes.dominance).toBeCloseTo(33.33, 1);
  });

  it("선수 지표가 섞이지 않는다", async () => {
    await pool.query("UPDATE Players SET salary = 10");
    expect((await getPlayerUsage(pool, 10, MANAGER)).map((row) => row.spid).sort()).toEqual([3, 4]);
    expect((await getPlayerValue(pool, 1, 10, OFFICIAL)).map((row) => row.spid).sort()).toEqual([1, 2]);
    // 포지션별 출전은 가성비와 같은 선수 집합을 급여 조건 없이 센다.
    const byLine = await getPlayerUsageByLine(pool, 10, OFFICIAL);
    expect(byLine.map((row) => row.spid).sort()).toEqual([1, 2]);
    expect(byLine.every((row) => ["FW", "MF", "DF", "GK"].includes(row.line) && row.rankNo >= 1)).toBe(true);
  });

  it("리더보드가 모드별로 순위를 매긴다", async () => {
    await pool.query("CALL refresh_leaderboards(1, 1)");
    const official = await getLeaderboards(pool, 10, OFFICIAL);
    const manager = await getLeaderboards(pool, 10, MANAGER);
    expect(official.users.map((row) => [row.nickname, row.rankNo])).toEqual([["닉-a", 1], ["닉-b", 2]]);
    expect(manager.users.map((row) => [row.nickname, row.rankNo])).toEqual([["닉-b", 1], ["닉-a", 2]]);
    expect(official.totalMatches).toBe(1);
    expect(manager.formations.map((row) => row.formation).sort()).toEqual(["3-5-2", "4-3-3"]);
  });
});

describe("승리 조건", () => {
  const withShots = (shots: number, extra: Partial<SideRow["stats"]> = {}) => ({ stats: { shots, effectiveShots: 0, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5, fouls: 1, ...extra } });
  const stat = async (name: string, matchType = 50) => (await getWinConditions(pool, matchType)).find((row) => row.stat === name);

  it("지표에서 앞선 쪽의 승률을 구하고 지표가 같은 경기와 몰수 경기는 뺀다", async () => {
    await play(side("a", "WIN", withShots(10)), side("b", "LOSE", withShots(5))); // 앞선 쪽 승
    await play(side("a", "LOSE", withShots(10)), side("b", "WIN", withShots(5))); // 앞선 쪽 패
    await play(side("a", "WIN", withShots(5)), side("b", "LOSE", withShots(8))); // 앞선 쪽(b) 패
    await play(side("a", "LOSE", withShots(5)), side("b", "WIN", withShots(8))); // 앞선 쪽(b) 승
    await play(side("a", "WIN", withShots(9)), side("b", "LOSE", withShots(2))); // 앞선 쪽 승
    await play(side("a", "DRAW", withShots(9)), side("b", "DRAW", withShots(2))); // 앞선 쪽 무
    await play(side("a", "WIN", withShots(6)), side("b", "LOSE", withShots(6))); // 동률 제외
    await play(side("a", "WIN", { ...withShots(1), matchEndType: 1 }), side("b", "LOSE", { ...withShots(99), matchEndType: 2 })); // 몰수 제외
    await play(side("a", "LOSE", withShots(50)), side("b", "WIN", withShots(1)), undefined, 52); // 다른 모드

    expect(await stat("shots")).toMatchObject({ games: 6, leaderWins: 3, leaderLosses: 2, winRate: 50 });
    expect((await stat("shots"))?.advantage).toBeCloseTo(16.67, 1);
    expect(await stat("shots", 52)).toMatchObject({ games: 1, leaderWins: 0, leaderLosses: 1 });
  });

  it("파울은 적은 쪽을 앞선 것으로 본다", async () => {
    await play(side("a", "WIN", withShots(5, { fouls: 1 })), side("b", "LOSE", withShots(5, { fouls: 3 })));
    await play(side("a", "LOSE", withShots(5, { fouls: 0 })), side("b", "WIN", withShots(5, { fouls: 3 })));
    await play(side("a", "WIN", withShots(5, { fouls: 3 })), side("b", "LOSE", withShots(5, { fouls: 1 })));
    expect(await stat("fewerFouls")).toMatchObject({ games: 3, leaderWins: 1, leaderLosses: 2 });
  });

  it("비율 지표는 시도가 0인 경기를 뺀다", async () => {
    await play(side("a", "WIN", withShots(0)), side("b", "LOSE", withShots(5, { effectiveShots: 2 })));
    await play(side("a", "WIN", withShots(4, { effectiveShots: 3 })), side("b", "LOSE", withShots(5, { effectiveShots: 2 })));
    expect(await stat("shotAccuracy")).toMatchObject({ games: 1, leaderWins: 1 });
  });

  it("효과가 큰 순으로 정렬한다", async () => {
    await play(side("a", "WIN", { ...withShots(10), possession: 40 }), side("b", "LOSE", { ...withShots(5), possession: 60 }));
    const rows = await getWinConditions(pool, 50);
    expect(rows[0].advantage).toBeGreaterThanOrEqual(rows[rows.length - 1].advantage);
    expect(rows.find((row) => row.stat === "possession")?.advantage).toBe(-100);
  });
});

describe("승패 비교", () => {
  const stats = (shots: number) => ({ stats: { shots, effectiveShots: 1, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5, fouls: 1 } });

  it("이긴 경기와 진 경기 평균, 효과 크기를 구한다", async () => {
    await play(side("a", "WIN", stats(10)), side("b", "LOSE", stats(1)));
    await play(side("a", "WIN", stats(20)), side("b", "LOSE", stats(1)));
    await play(side("a", "LOSE", stats(4)), side("b", "WIN", stats(1)));
    await play(side("a", "LOSE", stats(6)), side("b", "WIN", stats(1)));
    await play(side("a", "DRAW", stats(50)), side("b", "DRAW", stats(1)), undefined, 52); // 다른 모드
    await play(side("a", "LOSE", { ...stats(99), matchEndType: 2 }), side("b", "WIN", { ...stats(1), matchEndType: 1 })); // 몰수

    const profile = await getWinLossProfile(pool, "a", 50);
    expect([profile.wins, profile.draws, profile.losses]).toEqual([2, 0, 2]);
    // 표본 10, 20, 4, 6 → 평균 10, 분산 38, 표준편차 6.164. 차이 15 - 5 = 10 → 효과 1.622
    const shots = profile.gaps.find((gap) => gap.stat === "shots");
    expect(shots).toMatchObject({ winAvg: 15, lossAvg: 5 });
    expect(shots?.effect).toBeCloseTo(1.622, 2);
    expect(profile.gaps.find((gap) => gap.stat === "passTry")).toBeUndefined(); // 분산 0
  });

  it("승패가 한쪽뿐이면 비교하지 않는다", async () => {
    await play(side("a", "WIN", stats(10)), side("b", "LOSE", stats(1)));
    await play(side("a", "WIN", stats(20)), side("b", "LOSE", stats(1)));
    expect((await getWinLossProfile(pool, "a", 50)).gaps).toEqual([]);
  });

  it("경기가 없으면 0이다", async () => {
    await expect(getWinLossProfile(pool, "none", 50)).resolves.toEqual({ wins: 0, draws: 0, losses: 0, gaps: [] });
  });
});

describe("실점 시간대", () => {
  it("15분 단위로 나누고 90분 이후는 하나로 묶는다", async () => {
    await play(side("a", "LOSE", { goalTimes: [2000] }), side("b", "WIN", { goalTimes: [100, 899, 900, 5399, 5400, 6500] }));
    await play(side("a", "WIN", { goalTimes: [50] }), side("b", "LOSE", { goalTimes: [] }), undefined, 52); // 다른 모드
    expect(await getGoalPeriods(pool, "a", 50)).toEqual([
      { period: 0, scored: 0, conceded: 2 },
      { period: 1, scored: 0, conceded: 1 },
      { period: 2, scored: 1, conceded: 0 },
      { period: 3, scored: 0, conceded: 0 },
      { period: 4, scored: 0, conceded: 0 },
      { period: 5, scored: 0, conceded: 1 },
      { period: 6, scored: 0, conceded: 2 },
    ]);
  });
});

describe("선수 영향", () => {
  const squad = (spid: number, rating: number | null, position = 25): SquadRow => ({ spid, position, rating });

  it("승패 평점 차이가 큰 순이고 교체·몰수·표본 부족은 뺀다", async () => {
    await play(side("a", "WIN", { squad: [squad(1, 8), squad(2, 7), squad(3, 9), squad(4, 9, 28)] }), side("b", "LOSE"));
    await play(side("a", "WIN", { squad: [squad(1, 8), squad(2, 7), squad(4, 9, 28)] }), side("b", "LOSE"));
    await play(side("a", "LOSE", { squad: [squad(1, 5), squad(2, 6.5)] }), side("b", "WIN"));
    await play(side("a", "LOSE", { matchEndType: 2, squad: [squad(1, 1)] }), side("b", "WIN", { matchEndType: 1 }));
    const rows = await getPlayerImpact(pool, "a", 50, 2);
    expect(rows.map((row) => [row.spid, row.appearances, row.winRating, row.lossRating, row.drop])).toEqual([
      [1, 3, 8, 5, 3],
      [2, 3, 7, 6.5, 0.5],
    ]);
  });

  it("승패 한쪽 기록만 있으면 차이가 null이고 뒤로 간다", async () => {
    await play(side("a", "WIN", { squad: [squad(1, 8), squad(2, 7)] }), side("b", "LOSE"));
    await play(side("a", "LOSE", { squad: [squad(1, 6)] }), side("b", "WIN"));
    const rows = await getPlayerImpact(pool, "a", 50, 1);
    expect(rows.map((row) => [row.spid, row.drop])).toEqual([[1, 2], [2, null]]);
  });
});

describe("스쿼드 보강", () => {
  const at = (spid: number, position: number, rating: number): SquadRow => ({ spid, position, rating });
  const twice = async (a: SideRow) => {
    await play(a, side("z", "LOSE", { formation: null }));
    await play(a, side("z", "LOSE", { formation: null }));
  };

  it("자리 평균과 비교하고, 약한 자리부터 더 나은 대안을 급여 조건 안에서 낸다", async () => {
    await twice(side("o1", "WIN", { squad: [at(10, 25, 9), at(20, 0, 6)] })); // ST 9점, GK 6점
    await twice(side("o2", "WIN", { squad: [at(11, 25, 8), at(21, 0, 8)] })); // ST 8점, GK 8점
    await twice(side("o3", "WIN", { squad: [at(12, 25, 7.5)] })); // 내 선수보다 높지만 비싼 후보로 둔다
    await twice(side("a", "WIN", { squad: [at(1, 25, 5), at(2, 0, 7)] }));
    await play(side("a", "WIN", { squad: [at(1, 25, 5), at(2, 0, 7)] }), side("z", "LOSE", { formation: null }), "2026-12-01 12:00:00");
    await pool.query("UPDATE Players SET salary = 20 WHERE spid = 1");
    await pool.query("UPDATE Players SET salary = 18 WHERE spid = 11");
    await pool.query("UPDATE Players SET salary = 25 WHERE spid = 10");

    const slots = await getSquadUpgrades(pool, "a", 50, 2, 1);
    expect(slots.map((slot) => slot.position)).toEqual([25, 0]); // ST 격차가 더 크다
    const striker = slots[0];
    expect(striker.mine).toMatchObject({ spid: 1, appearances: 3, avgRating: 5 });
    // 내 선수를 뺀 ST 평균: (9*2 + 8*2 + 7.5*2) / 6 = 8.17
    expect(striker.slotAvg).toBeCloseTo(8.17, 1);
    expect(striker.gap).toBeCloseTo(-3.17, 1);
    // 10번은 급여 25 > 20이라 빠지고, 12번은 급여를 몰라 남는다.
    expect(striker.alternatives.map((player) => player.spid)).toEqual([11, 12]);
    expect(slots[1].alternatives.map((player) => player.spid)).toEqual([21]);
  });

  it("비교 대상의 표본이 기준보다 적으면 판정하지 않는다", async () => {
    await twice(side("o", "WIN", { squad: [at(10, 25, 9)] }));
    await twice(side("a", "WIN", { squad: [at(1, 25, 5)] }));
    const blocked = (await getSquadUpgrades(pool, "a", 50, 2, 3))[0];
    expect(blocked).toMatchObject({ rated: true, slotSample: 2, gap: null });
    expect(blocked.slotAvg).toBe(9);
    expect((await getSquadUpgrades(pool, "a", 50, 2, 2))[0].gap).toBe(-4);
  });

  it("그 자리에 다른 선수 기록이 없으면 비교하지 않는다", async () => {
    await twice(side("a", "WIN", { squad: [at(1, 25, 5)] }));
    const [slot] = await getSquadUpgrades(pool, "a", 50, 2);
    expect(slot).toMatchObject({ rated: true, slotAvg: null, gap: null, alternatives: [] });
  });

  it("최근 경기의 라인업을 쓴다", async () => {
    await play(side("a", "WIN", { squad: [at(1, 25, 5)] }), side("b", "LOSE"), "2026-10-01 12:00:00");
    await play(side("a", "WIN", { squad: [at(3, 3, 5)] }), side("b", "LOSE"), "2026-10-02 12:00:00");
    expect((await getSquadUpgrades(pool, "a", 50, 1)).map((slot) => slot.mine.spid)).toEqual([3]);
  });

  it("표본이 모자란 내 선수는 비교하지 않고 뒤로 보내되 대안은 보여 준다", async () => {
    await twice(side("o", "WIN", { squad: [at(10, 25, 9), at(20, 0, 6)] }));
    await play(side("a", "WIN", { squad: [at(1, 25, 5), at(2, 0, 7)] }), side("z", "LOSE", { formation: null }), "2026-12-01 12:00:00");
    const slots = await getSquadUpgrades(pool, "a", 50, 2);
    expect(slots.every((slot) => slot.rated === false && slot.gap === null)).toBe(true);
    expect(slots.find((slot) => slot.position === 25)?.alternatives.map((player) => player.spid)).toEqual([10]);
  });

  it("내 라인업에 이미 있는 선수는 대안으로 내지 않는다", async () => {
    await twice(side("o", "WIN", { squad: [at(2, 25, 9)] }));
    await twice(side("a", "WIN", { squad: [at(1, 25, 5), at(2, 3, 6)] }));
    const striker = (await getSquadUpgrades(pool, "a", 50, 2)).find((slot) => slot.position === 25);
    expect(striker?.alternatives).toEqual([]);
  });

  it("경기가 없으면 빈 목록이다", async () => {
    await expect(getSquadUpgrades(pool, "none", 50, 2)).resolves.toEqual([]);
  });

  it("같은 카드를 쓰는 다른 유저의 경기는 내 기록에 합산하지 않고 자리 평균 쪽에 넣는다", async () => {
    await twice(side("a", "WIN", { squad: [at(1, 25, 5)] }));
    await twice(side("o", "WIN", { squad: [at(1, 25, 9)] })); // 같은 카드, 높은 평점
    const [slot] = await getSquadUpgrades(pool, "a", 50, 2, 2);
    expect(slot.mine).toMatchObject({ spid: 1, appearances: 2, avgRating: 5 });
    expect(slot).toMatchObject({ slotAvg: 9, slotSample: 2, gap: -4 });
  });

  it("내가 뛴 경기의 상대 기록은 자리 평균에서 뺀다", async () => {
    await play(side("a", "LOSE", { squad: [at(1, 25, 5)] }), side("o", "WIN", { squad: [at(10, 25, 9)] }));
    await play(side("a", "LOSE", { squad: [at(1, 25, 5)] }), side("o", "WIN", { squad: [at(10, 25, 9)] }));
    await twice(side("p", "WIN", { squad: [at(11, 25, 6)] }));
    const [slot] = await getSquadUpgrades(pool, "a", 50, 2, 2);
    expect(slot).toMatchObject({ slotAvg: 6, slotSample: 2, gap: -1 });
    expect(slot.alternatives.map((player) => player.spid)).toEqual([11]);
  });

  it("몰수 경기는 내 기록에서 뺀다", async () => {
    await twice(side("a", "WIN", { squad: [at(1, 25, 5)] }));
    await play(side("a", "WIN", { matchEndType: 1, squad: [at(1, 25, 9)] }), side("z", "LOSE", { formation: null, matchEndType: 2 }), "2026-09-01 12:00:00");
    const [slot] = await getSquadUpgrades(pool, "a", 50, 2);
    expect(slot.mine).toMatchObject({ appearances: 2, avgRating: 5 });
  });

  it("등급 구간을 주면 그 구간의 팀만 기준으로 삼는다", async () => {
    const low = { division: 2500 };
    const near = { division: 2200 };
    await twice(side("a", "WIN", { squad: [at(1, 25, 5)] }));
    await twice(side("p", "WIN", { ...near, squad: [at(10, 25, 6)] }));
    await twice(side("q", "WIN", { ...low, squad: [at(11, 25, 9)] }));
    await twice(side("r", "WIN", { squad: [at(12, 25, 9)] })); // 등급 기록 없음
    const [slot] = await getSquadUpgrades(pool, "a", 50, 2, 2, { from: 2000, to: 2400 });
    expect(slot).toMatchObject({ slotAvg: 6, slotSample: 2 });
    expect(slot.alternatives.map((player) => player.spid)).toEqual([10]);
    expect((await getSquadUpgrades(pool, "a", 50, 2, 2))[0].slotSample).toBe(6);
  });
});

describe("등급 구간 필터", () => {
  const W = { from: 2000, to: 2200 };
  const at = (spid: number, rating: number): SquadRow => ({ spid, position: 25, rating });
  const f = "4-2-3-1";
  const g = "4-4-2";

  beforeEach(async () => {
    // 두 팀 모두 구간 안
    await play(side("a", "WIN", { division: 2000, formation: f, possession: 60, goalTimes: [100], squad: [at(1, 8)] }), side("b", "LOSE", { division: 2200, formation: g, possession: 40, goalTimes: [500], squad: [at(2, 6)] }));
    // 한 팀만 구간 안
    await play(side("a", "LOSE", { division: 2000, formation: f, possession: 70, goalTimes: [600], squad: [at(3, 7)] }), side("c", "WIN", { division: 2300, formation: g, possession: 30, goalTimes: [50], squad: [at(4, 9)] }));
    // 한 팀은 등급 기록 없음
    await play(side("a", "LOSE", { division: 2100, formation: f, possession: 70, goalTimes: [700], squad: [at(5, 7)] }), side("d", "WIN", { formation: g, possession: 30, goalTimes: [60], squad: [at(6, 9)] }));
    // 다른 모드
    await play(side("a", "WIN", { division: 2000, formation: f, squad: [at(7, 7)] }), side("b", "LOSE", { division: 2000, formation: g }), undefined, 52);
  });

  it("구간이 없으면 모든 경기를 센다", async () => {
    expect((await getGlobalMatchups(pool, 50)).reduce((sum, row) => sum + row.games, 0)).toBe(6);
    expect((await getWinConditions(pool, 50)).find((row) => row.stat === "possession")?.games).toBe(3);
  });

  it("상성은 두 팀 모두 구간 안인 경기만 세고 양쪽 시점이 대칭이다", async () => {
    const rows = await getGlobalMatchups(pool, 50, W);
    expect(rows.map((row) => [row.myFormation, row.games, row.advantage]).sort()).toEqual([[f, 1, 100], [g, 1, -100]]);
  });

  it("승리 조건은 두 팀 모두 구간 안인 경기만 센다", async () => {
    expect((await getWinConditions(pool, 50, W)).find((row) => row.stat === "possession")).toMatchObject({ games: 1, leaderWins: 1, leaderLosses: 0 });
  });

  it("선제골은 두 팀 모두 구간 안인 경기만 센다", async () => {
    expect((await getGlobalFirstGoal(pool, 50)).scoredFirst.games).toBe(3);
    expect(await getGlobalFirstGoal(pool, 50, W)).toMatchObject({ scoredFirst: { games: 1, wins: 1 }, concededFirst: { games: 1, wins: 0 } });
  });

  it("경기 수는 두 팀 모두 구간 안인 경기만 센다", async () => {
    await expect(getTierMatchCount(pool, 50, W)).resolves.toBe(1);
  });

  it("한 팀 지표는 그 팀의 등급으로 거른다", async () => {
    // a 3경기 + b 1경기가 구간 안이다. c(2300)와 d(기록 없음)는 빠진다.
    expect(await getFormationUsage(pool, 50, W)).toEqual([
      { formation: f, games: 3, wins: 1, winRate: expect.closeTo(33.33, 1) },
      { formation: g, games: 1, wins: 0, winRate: 0 },
    ]);
    expect((await getPlayerUsage(pool, 10, 50, W)).map((row) => row.spid).sort()).toEqual([1, 2, 3, 5]);
    await pool.query("UPDATE Players SET salary = 10");
    expect((await getPlayerValue(pool, 1, 10, 50, W)).map((row) => row.spid).sort()).toEqual([1, 2, 3, 5]);
  });

  it("베스트 11은 구간 안의 팀만 후보로 삼는다", async () => {
    const all = await getBestEleven(pool, 50, g, 1);
    expect(all?.slots[0].player?.spid).toBe(4); // 평점 9, 프로1 팀
    const within = await getBestEleven(pool, 50, g, 1, W);
    expect(within?.slots[0].player?.spid).toBe(2); // 평점 6, 월드클래스 팀
    await expect(getBestEleven(pool, 50, g, 1, { from: 2600, to: 3100 })).resolves.toBeNull();
  });
});

describe("같은 구간 비교", () => {
  const band = { from: 2000, to: 2400 };
  const stats = (shots: number, effectiveShots: number) => ({ stats: { shots, effectiveShots, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5, fouls: 1 } });

  it("내 지표와 구간 평균을 나누고, 내 경기와 구간 밖 경기와 다른 모드는 평균에서 뺀다", async () => {
    await play(side("a", "WIN", { division: 2200, goals: 3, ...stats(10, 6) }), side("o", "LOSE", { division: 2200, goals: 1, ...stats(4, 2) }));
    await play(side("a", "LOSE", { division: 2200, goals: 1, ...stats(6, 2) }), side("o", "WIN", { division: 2200, goals: 2, ...stats(8, 4) }));
    await play(side("p", "WIN", { division: 2100, goals: 2, ...stats(8, 4) }), side("q", "LOSE", { division: 2300, goals: 0, ...stats(2, 1) }));
    await play(side("r", "WIN", { division: 2600, goals: 9, ...stats(30, 20) }), side("s", "LOSE", { division: 2700, goals: 0 })); // 구간 밖
    await play(side("t", "WIN", { division: 2200, goals: 9, ...stats(30, 20) }), side("u", "LOSE", { division: 2200, goals: 0 }), undefined, 52); // 다른 모드

    const result = await getPeerComparison(pool, "a", 50, band);
    expect(result?.me).toMatchObject({ games: 2, wins: 1, draws: 0, losses: 1, normalGames: 2, finishing: { goals: 4, shots: 8 }, opponentFinishing: { goals: 3, shots: 6 } });
    expect(result?.me.metrics.scored?.avg).toBe(2);
    expect(result?.me.metrics.conceded?.avg).toBe(1.5);
    // p와 q 두 시점만 구간 평균이다. o는 내가 뛴 경기의 상대라 빠진다.
    expect(result?.peer).toMatchObject({ games: 2, wins: 1, losses: 1, normalGames: 2, finishing: { goals: 2, shots: 5 } });
    expect(result?.peer?.metrics.effective?.avg).toBe(2.5);
  });

  it("승패에는 몰수를 넣고 경기당 지표에서는 뺀다", async () => {
    await play(side("a", "WIN", { division: 2200, goals: 1, ...stats(5, 2) }), side("o", "LOSE", { division: 2200, goals: 0 }));
    await play(side("a", "WIN", { division: 2200, matchEndType: 1, goals: 9, ...stats(50, 50) }), side("o", "LOSE", { division: 2200, matchEndType: 2 }));
    const result = await getPeerComparison(pool, "a", 50, band);
    expect(result?.me).toMatchObject({ games: 2, wins: 2, normalGames: 1 });
    expect(result?.me.finishing).toEqual({ goals: 1, shots: 2 });
  });

  it("득점과 실점은 자책골을 더한 실제 스코어이고 결정력에는 자책골을 넣지 않는다", async () => {
    await play(side("a", "WIN", { division: 2200, goals: 1, ...stats(5, 2) }), side("o", "LOSE", { division: 2200, goals: 0, ownGoals: 1, ...stats(5, 2) }));
    const result = await getPeerComparison(pool, "a", 50, band);
    expect(result?.me.metrics.scored).toBeUndefined(); // 한 경기는 표준편차가 없다
    expect(result?.me.finishing).toEqual({ goals: 1, shots: 2 });

    await play(side("a", "WIN", { division: 2200, goals: 3, ...stats(5, 2) }), side("o", "LOSE", { division: 2200, goals: 0, ...stats(5, 2) }));
    expect((await getPeerComparison(pool, "a", 50, band))?.me.metrics.scored?.avg).toBe(2.5); // (1+1 자책) + 3
  });

  it("구간 합계 캐시를 여러 유저가 함께 써도 각자 자기 경기를 뺀 평균이 나온다", async () => {
    await play(side("a", "WIN", { division: 2200, goals: 3, ...stats(10, 6) }), side("o", "LOSE", { division: 2200, goals: 1, ...stats(4, 2) }));
    await play(side("p", "WIN", { division: 2100, goals: 2, ...stats(8, 4) }), side("q", "LOSE", { division: 2300, goals: 0, ...stats(2, 1) }));
    const forA = await getPeerComparison(pool, "a", 50, band);
    const forP = await getPeerComparison(pool, "p", 50, band);
    expect(forA?.peer).toMatchObject({ games: 2, wins: 1, finishing: { goals: 2, shots: 5 } }); // p·q
    expect(forP?.peer).toMatchObject({ games: 2, wins: 1, finishing: { goals: 4, shots: 8 } }); // a·o
    expect(forP?.peer?.metrics.effective?.avg).toBe(4);
    process.env.QUERY_CACHE = "off";
    const fresh = await getPeerComparison(pool, "p", 50, band);
    delete process.env.QUERY_CACHE;
    expect(fresh).toEqual(forP);
  });

  it("경기가 없으면 null이고, 구간에 비교 대상이 없으면 peer가 null이다", async () => {
    await expect(getPeerComparison(pool, "none", 50, band)).resolves.toBeNull();
    await play(side("a", "WIN", { division: 2200 }), side("o", "LOSE", { division: 2200 }));
    expect((await getPeerComparison(pool, "a", 50, band))?.peer).toBeNull();
  });
});

describe("등급별 전적", () => {
  it("높은 등급부터 전적과 경기당 지표를 내고 등급 기록이 없는 경기는 뺀다", async () => {
    const stats = (effectiveShots: number) => ({ stats: { shots: 10, effectiveShots, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5, fouls: 1 } });
    await play(side("a", "WIN", { division: 2300, goals: 2, ...stats(4) }), side("o", "LOSE", { goals: 1, ownGoals: 1, ...stats(2) }));
    await play(side("a", "DRAW", { division: 2300, goals: 1, ...stats(2) }), side("o", "DRAW", { goals: 1, ...stats(2) }));
    await play(side("a", "LOSE", { division: 2200, goals: 0, ...stats(1) }), side("o", "WIN", { goals: 1, ...stats(3) }));
    await play(side("a", "LOSE", { division: 2100, matchEndType: 2 }), side("o", "WIN", { matchEndType: 1 }));
    await play(side("a", "WIN", { goals: 5 }), side("o", "LOSE")); // 등급 기록 없음
    await play(side("a", "WIN", { division: 2300 }), side("o", "LOSE"), undefined, 52); // 다른 모드

    expect(await getDivisionRecords(pool, "a", 50)).toEqual([
      { division: 2100, games: 1, wins: 0, draws: 0, losses: 1, scored: null, conceded: null, effective: null, oppEffective: null },
      { division: 2200, games: 1, wins: 0, draws: 0, losses: 1, scored: 0, conceded: 1, effective: 1, oppEffective: 3 },
      // 첫 경기 득점은 내 2골 + 상대 자책 1골이다.
      { division: 2300, games: 2, wins: 1, draws: 1, losses: 0, scored: 2, conceded: 1, effective: 3, oppEffective: 2 },
    ]);
  });
});

describe("베스트 11", () => {
  const MANAGER = 52;
  const lineup = (rating: number, striker: number): SquadRow[] => [
    { spid: 100, position: 0, rating },
    { spid: 101, position: 3, rating },
    { spid: striker, position: 25, rating: rating + 1 },
    { spid: 900, position: 28, rating: null },
  ];
  const formation = "4-2-3-1";
  const game = (overrides: Partial<SideRow>) => side("a", "WIN", { formation, ...overrides });

  it("대표 배치의 자리별 최고 평점 선수를 고르고 교체 자리는 뺀다", async () => {
    await play(game({ squad: lineup(6, 200) }), side("b", "LOSE", { formation: null }), undefined, MANAGER);
    await play(game({ squad: lineup(6, 200) }), side("b", "LOSE", { formation: null }), undefined, MANAGER);
    await play(game({ squad: lineup(7, 201) }), side("b", "LOSE", { formation: null }), undefined, MANAGER);
    await pool.query("UPDATE Players SET name = CONCAT('선수', spid)");

    const best = await getBestEleven(pool, MANAGER, formation, 1);
    expect(best?.lineupGames).toBe(3);
    expect(best?.slots.map((slot) => [slot.position, slot.player?.spid, slot.player?.avgRating])).toEqual([
      [0, 100, expect.closeTo(6.33, 1)],
      [3, 101, expect.closeTo(6.33, 1)],
      [25, 201, 8],
    ]);
    expect(best?.slots[2].player?.name).toBe("선수201");
  });

  it("가장 흔한 배치를 쓴다", async () => {
    const rare: SquadRow[] = [{ spid: 300, position: 5, rating: 9 }, { spid: 301, position: 25, rating: 9 }];
    const common: SquadRow[] = [{ spid: 302, position: 4, rating: 6 }, { spid: 303, position: 6, rating: 6 }, { spid: 304, position: 25, rating: 6 }];
    await play(game({ squad: rare }), side("b", "LOSE", { formation: null }), undefined, MANAGER);
    await play(game({ squad: common }), side("b", "LOSE", { formation: null }), undefined, MANAGER);
    await play(game({ squad: common }), side("b", "LOSE", { formation: null }), undefined, MANAGER);
    const best = await getBestEleven(pool, MANAGER, formation, 1);
    expect(best?.slots.map((slot) => slot.position)).toEqual([4, 6, 25]);
    // 다른 배치로 뛴 ST의 기록도 같은 자리이므로 후보다.
    expect(best?.slots[2].player?.spid).toBe(301);
  });

  it("출전 수가 모자란 선수는 뽑지 않고 자리를 비운다", async () => {
    await play(game({ squad: lineup(6, 200) }), side("b", "LOSE", { formation: null }), undefined, MANAGER);
    await play(game({ squad: lineup(6, 201) }), side("b", "LOSE", { formation: null }), undefined, MANAGER);
    const best = await getBestEleven(pool, MANAGER, formation, 2);
    expect(best?.slots.find((slot) => slot.position === 25)?.player).toBeNull();
    expect(best?.slots.find((slot) => slot.position === 0)?.player?.spid).toBe(100);
  });

  it("다른 포메이션, 다른 모드, 몰수 경기는 제외한다", async () => {
    const squad = lineup(6, 200);
    await play(game({ squad }), side("b", "LOSE", { formation: null }), undefined, MANAGER);
    await play(game({ formation: "4-4-2", squad: lineup(9, 400) }), side("b", "LOSE", { formation: null }), undefined, MANAGER);
    await play(game({ squad: lineup(9, 401) }), side("b", "LOSE", { formation: null }), undefined, 50);
    await play(game({ matchEndType: 1, squad: lineup(9, 402) }), side("b", "LOSE", { formation: null, matchEndType: 2 }), undefined, MANAGER);
    const best = await getBestEleven(pool, MANAGER, formation, 1);
    expect(best?.slots.find((slot) => slot.position === 25)?.player?.spid).toBe(200);
  });

  it("한 선수가 두 자리에서 최고여도 한 번만 넣는다", async () => {
    const squad: SquadRow[] = [{ spid: 500, position: 24, rating: 9 }, { spid: 501, position: 26, rating: 7 }];
    const swapped: SquadRow[] = [{ spid: 500, position: 26, rating: 8 }, { spid: 501, position: 24, rating: 6 }];
    await play(game({ squad }), side("b", "LOSE", { formation: null }), undefined, MANAGER);
    await play(game({ squad: swapped }), side("b", "LOSE", { formation: null }), undefined, MANAGER);
    const best = await getBestEleven(pool, MANAGER, formation, 1);
    expect(best?.slots.map((slot) => [slot.position, slot.player?.spid])).toEqual([[24, 500], [26, 501]]);
  });

  it("경기가 없는 포메이션은 null이다", async () => {
    await expect(getBestEleven(pool, MANAGER, "9-9-9", 1)).resolves.toBeNull();
  });

  it("포메이션 사용 횟수를 많은 순으로 준다", async () => {
    await play(game({}), side("b", "LOSE", { formation: "4-4-2" }), undefined, MANAGER);
    await play(game({}), side("b", "LOSE", { formation: formation }), undefined, MANAGER);
    expect(await getFormationUsage(pool, MANAGER)).toEqual([
      { formation, games: 3, wins: 2, winRate: expect.closeTo(66.67, 1) },
      { formation: "4-4-2", games: 1, wins: 0, winRate: 0 },
    ]);
  });
});

describe("포메이션 상성", () => {
  beforeEach(async () => {
    const f = { formation: "4-2-3-1" };
    const g = { formation: "4-4-2" };
    await play(side("a", "WIN", f), side("b", "LOSE", g));
    await play(side("a", "WIN", f), side("c", "LOSE", g));
    await play(side("a", "DRAW", f), side("b", "DRAW", g));
    await play(side("a", "LOSE", f), side("c", "WIN", g));
    await play(side("a", "WIN", f), side("b", "LOSE", f)); // 미러전
    await play(side("a", "WIN", f), side("c", "LOSE", { formation: null })); // 제외 대상
  });

  it("전체: 승 2 무 1 패 1이면 승률 50, 우위 +25이고 상대 시점은 -25다", async () => {
    const rows = await getGlobalMatchups(pool, 50);
    const find = (x: string, y: string) => rows.find((row) => row.myFormation === x && row.oppFormation === y);
    expect(find("4-2-3-1", "4-4-2")).toMatchObject({ games: 4, wins: 2, draws: 1, losses: 1, winRate: 50, advantage: 25 });
    expect(find("4-4-2", "4-2-3-1")).toMatchObject({ games: 4, wins: 1, draws: 1, losses: 2, winRate: 25, advantage: -25 });
  });

  it("미러전은 양쪽 시점을 합쳐 우위가 항상 0이다", async () => {
    const rows = await getGlobalMatchups(pool, 50);
    expect(rows.find((row) => row.myFormation === "4-2-3-1" && row.oppFormation === "4-2-3-1")).toMatchObject({ games: 2, wins: 1, losses: 1, advantage: 0 });
  });

  it("포메이션이 NULL인 경기는 빠진다", async () => {
    const rows = await getUserMatchups(pool, "a", 50);
    expect(rows.reduce((sum, row) => sum + row.games, 0)).toBe(5);
  });

  it("유저별로 집계한다", async () => {
    const rows = await getUserMatchups(pool, "c", 50);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ myFormation: "4-4-2", oppFormation: "4-2-3-1", games: 2, wins: 1, losses: 1 });
  });
});

describe("시간대별 승률 (KST 변환)", () => {
  it("UTC를 KST로 바꿔 경계를 나눈다", async () => {
    // 2026-11-01은 일요일이다.
    await play(side("a", "WIN"), side("b", "LOSE"), "2026-10-31 14:59:00"); // KST 토 23:59 야간
    await play(side("a", "LOSE"), side("b", "WIN"), "2026-10-31 15:00:00"); // KST 일 00:00 새벽
    await play(side("a", "WIN"), side("b", "LOSE"), "2026-10-31 20:59:00"); // KST 일 05:59 새벽
    await play(side("a", "WIN"), side("b", "LOSE"), "2026-10-31 21:00:00"); // KST 일 06:00 오전
    await play(side("a", "DRAW"), side("b", "DRAW"), "2026-11-01 03:00:00"); // KST 일 12:00 오후

    const { bands, days } = await getTimeOfDay(pool, "a", 50);
    expect(bands.map((band) => [band.key, band.games, band.wins])).toEqual([
      ["DAWN", 2, 1],
      ["MORNING", 1, 1],
      ["AFTERNOON", 1, 0],
      ["NIGHT", 1, 1],
    ]);
    expect(days.find((day) => day.key === 7)).toMatchObject({ games: 1, wins: 1, winRate: 100 });
    expect(days.find((day) => day.key === 1)).toMatchObject({ games: 4, wins: 2, winRate: 50 });
  });

  it("골든 타임은 표본 5경기 이상에서만 고른다", async () => {
    // 새벽 1전 1승(표본 부족, 승률 최고), 오후 5전 2승, 야간 5전 3승
    await play(side("a", "WIN"), side("b", "LOSE"), "2026-10-01 16:00:00");
    for (let i = 0; i < 5; i++) {
      await play(side("a", i < 2 ? "WIN" : "LOSE"), side("b", i < 2 ? "LOSE" : "WIN"), `2026-10-02 03:0${i}:00`);
      await play(side("a", i < 3 ? "WIN" : "LOSE"), side("b", i < 3 ? "LOSE" : "WIN"), `2026-10-02 12:0${i}:00`);
    }
    expect((await getTimeOfDay(pool, "a", 50)).goldenBand).toBe("NIGHT");
  });

  it("비교할 시간대가 하나뿐이면 골든 타임이 없다", async () => {
    for (let i = 0; i < 5; i++) {
      await play(side("a", "WIN"), side("b", "LOSE"), `2026-10-02 12:0${i}:00`);
    }
    expect((await getTimeOfDay(pool, "a", 50)).goldenBand).toBeNull();
  });
});

describe("선제골 멘탈리티", () => {
  it("선제 득점 승률과 선제 실점 역전 승률을 구한다", async () => {
    await play(side("a", "WIN", { goalTimes: [100, 900] }), side("b", "LOSE", { goalTimes: [500] })); // 선제, 승
    await play(side("a", "DRAW", { goalTimes: [100] }), side("b", "DRAW", { goalTimes: [500] })); // 선제, 무
    await play(side("a", "WIN", { goalTimes: [300] }), side("b", "LOSE")); // 선제, 상대 무득점, 승
    await play(side("a", "WIN", { goalTimes: [600, 700] }), side("b", "LOSE", { goalTimes: [200] })); // 선실점 후 역전
    await play(side("a", "LOSE"), side("b", "WIN", { goalTimes: [50] })); // 선실점, 패
    await play(side("a", "DRAW"), side("b", "DRAW")); // 0:0 제외
    await play(side("a", "DRAW", { goalTimes: [400] }), side("b", "DRAW", { goalTimes: [400] })); // 같은 초 제외

    const stat = await getUserFirstGoal(pool, "a", 50);
    expect(stat.scoredFirst).toMatchObject({ games: 3, wins: 2 });
    expect(stat.scoredFirst.winRate).toBeCloseTo(66.67, 1);
    expect(stat.concededFirst).toMatchObject({ games: 2, wins: 1, winRate: 50 });
  });

  it("자책골이 있는 경기는 시각을 알 수 없어 제외한다", async () => {
    await play(side("a", "LOSE", { goalTimes: [100], ownGoals: 1 }), side("b", "WIN", { goalTimes: [500] }));
    await play(side("a", "WIN", { goalTimes: [100] }), side("b", "LOSE", { goalTimes: [500], ownGoals: 1 }));
    expect((await getUserFirstGoal(pool, "a", 50)).scoredFirst.games).toBe(0);
  });

  it("전체 집계는 한 경기를 양쪽 시점으로 센다", async () => {
    await play(side("a", "WIN", { goalTimes: [100] }), side("b", "LOSE", { goalTimes: [500] }));
    expect(await getGlobalFirstGoal(pool, 50)).toEqual({
      scoredFirst: { games: 1, wins: 1, winRate: 100 },
      concededFirst: { games: 1, wins: 0, winRate: 0 },
    });
  });
});

describe("플레이 스타일", () => {
  it("zToScore: 평균 50, ±3 표준편차가 양 끝, 범위 밖은 잘린다", () => {
    expect(zToScore(0)).toBe(50);
    expect(zToScore(3)).toBe(100);
    expect(zToScore(-3)).toBe(0);
    expect(zToScore(9)).toBe(100);
    expect(zToScore(null)).toBe(50);
  });

  it("Z-Score를 축에 맞게 계산하고 파울은 부호를 뒤집는다", async () => {
    // 점유율 60/40 → 평균 50, 표준편차 10 → a의 z = +1 → 50 + 50/3 = 66.67
    // 파울 a=3, b=1 → 평균 2, 표준편차 1 → a의 z = +1 → 부호 반전으로 33.33
    const stats = { shots: 10, effectiveShots: 5, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5 };
    await play(
      side("a", "WIN", { possession: 60, stats: { ...stats, fouls: 3 } }),
      side("b", "LOSE", { possession: 40, stats: { ...stats, fouls: 1 } }),
    );
    const style = await getPlayStyle(pool, "a", 50);
    expect(style?.games).toBe(1);
    expect(style?.axes.dominance).toBeCloseTo(66.67, 1);
    expect(style?.axes.defense).toBeCloseTo(33.33, 1);
    expect(style?.axes.buildUp).toBe(50); // 분산 0
    expect((await getPlayStyle(pool, "b", 50))?.axes.dominance).toBeCloseTo(33.33, 1);
  });

  it("득점력은 슈팅 수와 유효 슈팅 비율 Z의 평균이다", async () => {
    // 슈팅 a=20, b=10 → z(a)=+1. 유효 비율 a=50%, b=50% → 분산 0 → NULL.
    // 합이 NULL이 되므로 평균값으로 처리된다.
    const base = { passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5, fouls: 1 };
    await play(
      side("a", "WIN", { stats: { ...base, shots: 20, effectiveShots: 10 } }),
      side("b", "LOSE", { stats: { ...base, shots: 10, effectiveShots: 5 } }),
    );
    expect((await getPlayStyle(pool, "a", 50))?.axes.attack).toBe(50);

    // 유효 비율 a=100%, b=50% → z(a)=+1, 슈팅 z(a)=+1 → 평균 +1 → 66.67
    await clearTables(pool);
    await play(
      side("a", "WIN", { stats: { ...base, shots: 20, effectiveShots: 20 } }),
      side("b", "LOSE", { stats: { ...base, shots: 10, effectiveShots: 5 } }),
    );
    expect((await getPlayStyle(pool, "a", 50))?.axes.attack).toBeCloseTo(66.67, 1);
  });

  it("몰수 경기는 모집단과 유저 집계에서 빠진다", async () => {
    await play(side("a", "WIN", { possession: 60 }), side("b", "LOSE", { possession: 40 }));
    await play(side("a", "WIN", { possession: 100, matchEndType: 1 }), side("c", "LOSE", { possession: 0, matchEndType: 2 }));
    const style = await getPlayStyle(pool, "a", 50);
    expect(style?.games).toBe(1);
    expect(style?.axes.dominance).toBeCloseTo(66.67, 1);
    await expect(getPlayStyle(pool, "c", 50)).resolves.toBeNull();
  });
});

describe("선수 지표", () => {
  const squad = (spid: number, rating: number | null, position = 25): SquadRow => ({ spid, position, rating });

  beforeEach(async () => {
    await play(side("a", "WIN", { squad: [squad(1, 8), squad(2, 6), squad(3, null, 28)] }), side("b", "LOSE", { squad: [squad(1, 6), squad(2, 8)] }));
    await play(side("a", "WIN", { squad: [squad(2, 7)] }), side("b", "LOSE"));
    // 몰수 경기의 평점은 빠져야 한다.
    await play(side("a", "WIN", { matchEndType: 1, squad: [squad(1, 10)] }), side("b", "LOSE", { matchEndType: 2 }));
    await pool.query("UPDATE Players SET name = CONCAT('선수', spid)");
  });

  it("가성비는 평균 평점 / 급여이고 포지션 안에서 높은 순이다", async () => {
    await pool.query("UPDATE Players SET salary = 10 WHERE spid = 1");
    await pool.query("UPDATE Players SET salary = 20 WHERE spid = 2");
    const rows = await getPlayerValue(pool, 2, 10, 50);
    expect(rows.map((row) => [row.line, row.rankNo, row.spid, row.appearances, row.avgRating, row.valueIndex])).toEqual([
      ["FW", 1, 1, 2, 7, 0.7],
      ["FW", 2, 2, 3, 7, 0.35],
    ]);
  });

  it("포지션 경계에 맞게 나눈다", async () => {
    await clearTables(pool);
    await play(
      side("a", "WIN", { squad: [squad(10, 6, 0), squad(11, 6, 1), squad(12, 6, 8), squad(13, 6, 9), squad(14, 6, 19), squad(15, 6, 20), squad(16, 6, 27)] }),
      side("b", "LOSE"),
    );
    await pool.query("UPDATE Players SET salary = 10");
    const rows = await getPlayerValue(pool, 1, 10, 50);
    expect(rows.map((row) => [row.line, row.spid]).sort((x, y) => Number(x[1]) - Number(y[1]))).toEqual([
      ["GK", 10], ["DF", 11], ["DF", 12], ["MF", 13], ["MF", 14], ["FW", 15], ["FW", 16],
    ]);
  });

  it("두 포지션을 뛴 선수는 평점을 섞지 않고 포지션별로 따로 평가한다", async () => {
    await clearTables(pool);
    await play(side("a", "WIN", { squad: [squad(20, 8, 25)] }), side("b", "LOSE", { squad: [squad(20, 8, 25)] }));
    await play(side("a", "WIN", { squad: [squad(20, 6, 3)] }), side("b", "LOSE", { squad: [squad(20, 4, 3)] }));
    await pool.query("UPDATE Players SET salary = 10");
    const rows = await getPlayerValue(pool, 2, 10, 50);
    expect(rows.map((row) => [row.line, row.appearances, row.avgRating])).toEqual(expect.arrayContaining([["FW", 2, 8], ["DF", 2, 5]]));
    expect(rows).toHaveLength(2);
  });

  it("교체 출전(position 28)은 위치를 알 수 없어 세지 않는다", async () => {
    await clearTables(pool);
    await play(side("a", "WIN", { squad: [squad(30, 9, 28)] }), side("b", "LOSE", { squad: [squad(30, 5, 25)] }));
    await pool.query("UPDATE Players SET salary = 10");
    const rows = await getPlayerValue(pool, 1, 10, 50);
    expect(rows.map((row) => [row.line, row.appearances, row.avgRating])).toEqual([["FW", 1, 5]]);
  });

  it("인원 제한은 포지션마다 적용한다", async () => {
    await clearTables(pool);
    await play(
      side("a", "WIN", { squad: [squad(40, 6, 0), squad(41, 7, 25), squad(42, 8, 24), squad(43, 9, 26)] }),
      side("b", "LOSE"),
    );
    await pool.query("UPDATE Players SET salary = 10");
    const rows = await getPlayerValue(pool, 1, 2, 50);
    expect(rows.map((row) => [row.line, row.rankNo, row.spid]).sort((x, y) => Number(x[2]) - Number(y[2]))).toEqual([
      ["GK", 1, 40], ["FW", 2, 42], ["FW", 1, 43],
    ]);
  });

  it("급여가 없거나 출전 수가 모자라면 제외한다", async () => {
    await pool.query("UPDATE Players SET salary = 10 WHERE spid = 1");
    expect((await getPlayerValue(pool, 2, 10, 50)).map((row) => row.spid)).toEqual([1]);
    expect(await getPlayerValue(pool, 3, 10, 50)).toEqual([]);
  });

  it("출전 순위는 미출전과 몰수 경기를 세지 않는다", async () => {
    const rows = await getPlayerUsage(pool, 10, 50);
    expect(rows.map((row) => [row.spid, row.appearances, row.avgRating, row.salary])).toEqual([
      [2, 3, 7, null],
      [1, 2, 7, null],
    ]);
  });
});

describe("자책골 스코어", () => {
  it("상대의 자책골을 내 득점에 더해 표시한다", async () => {
    // 실제 데이터: 패배 쪽 goals 2 + own 1, 승리 쪽 goals 2 → 실제 2:3
    await play(side("a", "LOSE", { goals: 2, ownGoals: 1 }), side("b", "WIN", { goals: 2 }));
    expect(await getRecentMatches(pool, "a", 1, 50)).toEqual([expect.objectContaining({ goals: 2, opponentGoals: 3 })]);
    expect(await getRecentMatches(pool, "b", 1, 50)).toEqual([expect.objectContaining({ goals: 3, opponentGoals: 2 })]);
  });

  it("승부차기 점수를 함께 반환한다", async () => {
    await play(side("a", "LOSE", { goals: 3, shootoutScore: 2 }), side("b", "WIN", { goals: 3, shootoutScore: 4 }));
    expect(await getRecentMatches(pool, "a", 1, 50)).toEqual([
      expect.objectContaining({ goals: 3, opponentGoals: 3, shootoutScore: 2, opponentShootoutScore: 4 }),
    ]);
  });
});
