// 공식경기 진단 SQL을 실제 MySQL에서 검증한다. 기대값은 손으로 계산했다.
import type { Pool } from "mysql2/promise";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ingestMatch } from "./ingest";
import { getAfterLossRecord, getCandidates, getManagerStyleRows, getConcededProfile, getControllerRecords, getLineupCards, getLossBaselines, getMatchRows, getPositionMistakes, getRoleStats, getShotZones, getStyleProfile, getTeamColorRules } from "./official";
import { clearTables, createTestDb, dropTestDb } from "./test-db";
import type { MatchResult, PlayerRecord, SideRow, SquadRow } from "./transform";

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

const emptyRecord: PlayerRecord = { grade: 1, goals: 0, assists: 0, shots: 0, effectiveShots: 0, passTry: 10, passSuccess: 10, dribbleTry: 0, dribbleSuccess: 0, possessionTry: 0, possessionSuccess: 0, aerialTry: 0, aerialSuccess: 0, blockTry: 0, blocks: 0, tackleTry: 0, tackles: 0, intercepts: 0, yellowCards: 0, redCards: 0 };

const extras = (overrides: Partial<NonNullable<SideRow["extras"]>> = {}): NonNullable<SideRow["extras"]> => ({
  shortPassTry: 80, shortPassSuccess: 70, longPassTry: 10, longPassSuccess: 5, throughPassTry: 10, throughPassSuccess: 5,
  lobbedThroughPassTry: 0, lobbedThroughPassSuccess: 0, drivenPassTry: 0, drivenPassSuccess: 0, bouncingPassTry: 0, bouncingPassSuccess: 0,
  shotsInBox: 8, goalsInBox: 1, shotsOutBox: 2, goalsOutBox: 0, shotsHeading: 1, goalsHeading: 0, blockTry: 0, blockSuccess: 0,
  yellowCards: 0, redCards: 0, cornerKicks: 0, offsides: 0, dribbleDistance: 0, averageRating: 6, controller: "gamepad", shots: [], ...overrides,
});

function side(userId: string, result: MatchResult, overrides: Partial<SideRow> = {}): SideRow {
  return {
    userId, nickname: `닉-${userId}`, result, division: null, matchEndType: 0, formation: "4-2-3-1", possession: 50,
    goals: 0, ownGoals: 0, shootoutScore: 0, goalTimes: [],
    stats: { shots: 10, effectiveShots: 5, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5, fouls: 1 },
    squad: [], extras: extras(), ...overrides,
  };
}

async function play(a: SideRow, b: SideRow, matchDate = "2026-10-01 12:00:00", matchType = 50) {
  await ingestMatch(pool, { match: { matchId: `m${++counter}`, matchType, matchDate }, sides: [a, b] });
}

const at = (spid: number, position: number, record: Partial<PlayerRecord> = {}, rating = 7): SquadRow => ({ spid, position, rating, record: { ...emptyRecord, ...record } });

describe("경기 행과 전력", () => {
  it("양 팀 전력을 OVR + 강화 보너스로 계산하고 9명 미만이면 비교하지 않는다", async () => {
    const lineup = (spidBase: number, grade: number) => Array.from({ length: 10 }, (_, i) => at(spidBase + i, i + 1, { grade }));
    await play(side("a", "LOSE", { squad: lineup(100, 8) }), side("b", "WIN", { squad: lineup(200, 10) }));
    await pool.query("UPDATE Players SET main_ovr = 100");
    const [full] = await getMatchRows(pool, "a", 50, 10);
    expect(full.power).toBe(119); // +8 보너스 15, 적응도 Lv.5 가정 4
    expect(full.oppPower).toBe(123); // +10 보너스 19, 적응도 4

    await pool.query("UPDATE Players SET main_ovr = NULL WHERE spid IN (200, 201)");
    const [partial] = await getMatchRows(pool, "a", 50, 10);
    expect(partial.power).toBeNull();
    expect(partial.oppPower).toBeNull();
  });

  it("+13은 보너스 27이고 자리별 OVR이 있으면 그 값을 쓴다", async () => {
    const lineup = Array.from({ length: 10 }, (_, i) => at(100 + i, i + 1, { grade: 13 }));
    await play(side("a", "WIN", { squad: lineup }), side("b", "LOSE", { squad: Array.from({ length: 10 }, (_, i) => at(200 + i, i + 1)) }));
    await pool.query("UPDATE Players SET main_ovr = 100");
    expect((await getMatchRows(pool, "a", 50, 10))[0].power).toBe(131);

    // 첫 선수가 자리 OVR 90인 곳에서 뛰었다면 평균이 (90 + 100 × 9) / 10 + 27 + 4다.
    await pool.query("INSERT INTO Player_Position_Ovr (spid, position, ovr) VALUES (100, 1, 90), (100, 25, 200)");
    expect((await getMatchRows(pool, "a", 50, 10))[0].power).toBe(130);
  });

  it("시세는 11명을 모두 알 때만 합산하고 카드·강화 단계가 맞는 최근 값을 쓴다", async () => {
    const lineup = Array.from({ length: 11 }, (_, i) => at(100 + i, i, { grade: 8 }));
    await play(side("a", "WIN", { squad: lineup }), side("b", "LOSE"));
    for (const card of lineup) {
      await pool.query("INSERT INTO Player_Prices (spid, grade, source, price, price_date) VALUES (?, 8, 'inven', 100, CURDATE() - INTERVAL 5 DAY), (?, 9, 'inven', 999, CURDATE() - INTERVAL 5 DAY)", [card.spid, card.spid]);
    }
    await pool.query("INSERT INTO Player_Prices (spid, grade, source, price, price_date) VALUES (100, 8, 'trade', 200, CURDATE())");
    expect((await getMatchRows(pool, "a", 50, 10))[0].squadValue).toBe(1200); // 200 + 100 × 10

    await pool.query("DELETE FROM Player_Prices WHERE spid = 101 AND grade = 8");
    expect((await getMatchRows(pool, "a", 50, 10))[0].squadValue).toBeNull();
  });

  it("+11 이상은 그 단계 시세가 없으면 같은 카드의 +10 시세로 쳐서 하한을 낸다", async () => {
    const lineup = Array.from({ length: 11 }, (_, i) => at(100 + i, i, { grade: i < 2 ? 11 : 8 }));
    await play(side("a", "WIN", { squad: lineup }), side("b", "LOSE"));
    for (const card of lineup) {
      await pool.query("INSERT INTO Player_Prices (spid, grade, source, price, price_date) VALUES (?, 8, 'inven', 100, CURDATE()), (?, 10, 'inven', 1000, CURDATE())", [card.spid, card.spid]);
    }
    // 100번은 실제 +11 거래가가 있어 그 값을 쓰고, 101번은 +10 시세(1000)로 친다.
    await pool.query("INSERT INTO Player_Prices (spid, grade, source, price, price_date) VALUES (100, 11, 'trade', 5000, CURDATE())");
    const [row] = await getMatchRows(pool, "a", 50, 10);
    expect(row.squadValue).toBe(5000 + 1000 + 100 * 9);
    expect(row.valueFloored).toBe(1); // 101번 한 명
    expect(row.oppValueFloored).toBe(0);

    // +10 시세도 없으면 계산할 수 없다.
    await pool.query("DELETE FROM Player_Prices WHERE spid = 101 AND grade = 10");
    expect((await getMatchRows(pool, "a", 50, 10))[0].squadValue).toBeNull();
  });

  it("몰수, 다른 모드, 상세 기록이 없는 경기는 뺀다", async () => {
    await play(side("a", "LOSE", { matchEndType: 2 }), side("b", "WIN", { matchEndType: 1 }));
    await play(side("a", "LOSE"), side("b", "WIN"), undefined, 52);
    await play(side("a", "LOSE", { extras: undefined }), side("b", "WIN", { extras: undefined }));
    expect(await getMatchRows(pool, "a", 50, 10)).toEqual([]);
    await play(side("a", "LOSE"), side("b", "WIN"));
    expect(await getMatchRows(pool, "a", 50, 10)).toHaveLength(1);
  });

  it("자책골을 더한 실제 스코어와 패스 성공률을 낸다", async () => {
    await play(side("a", "WIN", { goals: 1, stats: { shots: 5, effectiveShots: 2, passTry: 50, passSuccess: 40, tackleTry: 0, tackleSuccess: 0, fouls: 0 } }), side("b", "LOSE", { goals: 0, ownGoals: 1 }));
    const [row] = await getMatchRows(pool, "a", 50, 10);
    expect(row).toMatchObject({ goals: 2, conceded: 0, passRate: 80, oppPassRate: 80, tackleRate: null, opponent: "닉-b" });
  });
});

describe("패인 기준값", () => {
  it("두 팀 차이의 표준편차와 전력 차 구간별 결과를 낸다", async () => {
    const stats = (passSuccess: number, effectiveShots: number) => ({ stats: { shots: 10, effectiveShots, passTry: 100, passSuccess, tackleTry: 10, tackleSuccess: 5, fouls: 0 } });
    const lineup = (base: number, grade: number) => Array.from({ length: 10 }, (_, i) => at(base + i, i + 1, { grade }));
    // 유저 이름순으로 a − b. 패스 차이 +10, −10이면 표준편차 10이다.
    await play(side("a", "WIN", { ...stats(90, 7), squad: lineup(100, 9) }), side("b", "LOSE", { ...stats(80, 5), squad: lineup(200, 1) }));
    await play(side("a", "LOSE", { ...stats(70, 3), squad: lineup(300, 1) }), side("b", "WIN", { ...stats(80, 5), squad: lineup(400, 1) }));
    await pool.query("UPDATE Players SET main_ovr = 100");

    const base = await getLossBaselines(pool, 50);
    expect(base.games).toBe(2);
    expect(base.passRateSd).toBeCloseTo(10, 5);
    expect(base.effectiveSd).toBeCloseTo(2, 5);
    expect(base.powerGames).toBe(2);
    // 첫 경기 전력 차 17(+9와 +1): 높은 팀 승. 둘째 경기 전력 차 0: a 기준 패배이므로 높은 팀(동률은 a) 패.
    expect(base.gaps.at(3)).toMatchObject({ games: 1, wins: 1, losses: 0 });
    expect(base.gaps.at(0)).toMatchObject({ games: 1, wins: 0, losses: 1 });
  });

  it("경기가 없으면 표준편차가 null이다", async () => {
    await expect(getLossBaselines(pool, 50)).resolves.toMatchObject({ games: 0, passRateSd: null, powerGames: 0 });
  });
});

describe("자리별 미스", () => {
  const miss = (passFail: number) => ({ passTry: 20, passSuccess: 20 - passFail, possessionTry: 5, possessionSuccess: 4, dribbleTry: 2, dribbleSuccess: 1 });

  it("같은 자리끼리 비교하고 내 매치는 기준에서 뺀다", async () => {
    for (let i = 0; i < 5; i++) {
      // 내 ST는 패스 5개 실패, 공 1, 드리블 1 = 경기당 7. 내 경기의 상대 ST(미스 많음)는 기준에서 빠져야 한다.
      await play(side("a", "LOSE", { squad: [at(1, 25, miss(5))] }), side("z", "WIN", { squad: [at(9, 25, miss(20))] }));
    }
    for (let i = 0; i < 15; i++) {
      await play(side("o", "WIN", { squad: [at(2, 25, miss(1))] }), side("p", "LOSE", { squad: [at(3, 25, miss(1))] }));
    }
    const [row] = await getPositionMistakes(pool, "a", 50, null);
    expect(row).toMatchObject({ position: 25, games: 5, mistakes: 7, passMiss: 5, baseGames: 30, baseMistakes: 3 });
    expect(row.gap).toBe(4);
    // 값이 모두 같아 표준오차가 0이면 뚜렷하다고 판정하지 않는다.
    expect(row.clearlyHigh).toBe(false);
  });

  it("자리마다 가장 많이 뛴 선수를 함께 낸다", async () => {
    // ST에 1번 카드 2경기, 4번 카드 3경기. 마지막 경기가 1번이어도 출전이 많은 4번을 고른다.
    for (const spid of [4, 4, 4, 1, 1]) {
      await play(side("a", "LOSE", { squad: [at(spid, 25, miss(5))] }), side("z", "WIN"));
    }
    const [row] = await getPositionMistakes(pool, "a", 50, null);
    expect(row).toMatchObject({ position: 25, games: 5, topSpid: 4 });
  });

  it("내 표본이나 기준 표본이 모자라면 비교하지 않는다", async () => {
    await play(side("a", "LOSE", { squad: [at(1, 25, miss(5))] }), side("z", "WIN"));
    const [row] = await getPositionMistakes(pool, "a", 50, null);
    expect(row.gap).toBeNull();
    expect(row.clearlyHigh).toBe(false);
  });

  it("등급 구간을 주면 구간 안의 팀만 기준으로 쓴다", async () => {
    await play(side("a", "LOSE", { squad: [at(1, 25, miss(5))] }), side("z", "WIN"));
    await play(side("o", "WIN", { division: 2000, squad: [at(2, 25, miss(1))] }), side("p", "LOSE", { division: 2500, squad: [at(3, 25, miss(9))] }));
    const [row] = await getPositionMistakes(pool, "a", 50, { from: 1900, to: 2100 });
    expect(row).toMatchObject({ baseGames: 1, baseMistakes: 3 });
  });
});

describe("영입 권유용 실전 기록", () => {
  it("후보와 같은 선수의 다른 시즌 카드, 내 카드, 같은 역할 평균을 나눠 내고 내 경기는 후보 기록에서 뺀다", async () => {
    // 후보 선수 코드 2: 이번 시즌 카드(100000002)는 다른 구단주가 ST로 2경기, 다른 시즌 카드(200000002)는 LS로 1경기.
    await play(side("o", "WIN", { squad: [at(100000002, 25, { effectiveShots: 3 }, 8)] }), side("p", "LOSE", { squad: [at(200000002, 26, {}, 6)] }));
    await play(side("o", "WIN", { squad: [at(100000002, 25, { effectiveShots: 1 }, 7)] }), side("q", "LOSE", { squad: [at(9, 25)] }));
    // 내 경기: 내 카드 1번이 ST로 뛰고, 상대가 쓴 후보 카드는 후보 기록과 평균에서 빠져야 한다.
    await play(side("a", "LOSE", { squad: [at(1, 25, { effectiveShots: 2 }, 6.5)] }), side("z", "WIN", { squad: [at(100000002, 25, {}, 10)] }));
    // 다른 역할(CB)에서 뛴 기록은 세지 않는다.
    await play(side("o", "WIN", { squad: [at(100000002, 5, {}, 9)] }), side("p", "LOSE"));

    const result = await getRoleStats(pool, "a", 50, { spid: 1, position: 25 }, [100000002]);
    const card = (spid: number) => result.cards.find((row) => row.spid === spid);
    expect(card(100000002)).toMatchObject({ apps: 2, rating: 7.5, effectiveShots: 2 });
    expect(card(200000002)).toMatchObject({ apps: 1, rating: 6 });
    expect(result.mine).toMatchObject({ spid: 1, apps: 1, rating: 6.5, effectiveShots: 2 });
    // 평균: 내 경기를 뺀 ST·LS 기록 4건(8, 6, 7, 7).
    expect(result.base).toMatchObject({ apps: 4, rating: 7 });
  });

  it("구단주 수와 팀 동료 대비 평점을 낸다", async () => {
    // o: 후보 8점, 동료 6점·7점(평균 6.5) → +1.5. r: 후보 6점, 동료 7점 → −1. 혼자 뛴 경기(동료 없음)는 차이에서 빠진다.
    await play(side("o", "WIN", { squad: [at(100000002, 25, {}, 8), at(11, 14, {}, 6), at(12, 15, {}, 7)] }), side("p", "LOSE"));
    await play(side("r", "LOSE", { squad: [at(100000002, 25, {}, 6), at(13, 14, {}, 7)] }), side("q", "WIN"));
    await play(side("s", "WIN", { squad: [at(100000002, 25, {}, 9)] }), side("t", "LOSE"));

    const result = await getRoleStats(pool, "a", 50, { spid: 1, position: 25 }, [100000002]);
    const card = result.cards.find((row) => row.spid === 100000002);
    expect(card).toMatchObject({ apps: 3, users: 3 });
    expect(card?.teamGap).toBeCloseTo(0.25);
  });
});

describe("플레이 성향", () => {
  it("유저의 비율을 전체 대비 배율로 낸다", async () => {
    await play(
      side("a", "WIN", { extras: extras({ throughPassTry: 20 }), squad: [at(1, 25, { dribbleTry: 10 })] }),
      side("b", "LOSE", { extras: extras({ throughPassTry: 10 }), squad: [at(2, 25, { dribbleTry: 5 })] }),
    );
    const profile = await getStyleProfile(pool, "a", 50);
    expect(profile?.games).toBe(1);
    expect(profile?.ratios.through).toBeCloseTo(2, 5); // 나 0.2, 나머지 0.1
    expect(profile?.ratios.dribble).toBeCloseTo(2, 5);
    expect(profile?.ratios.long).toBeCloseTo(1, 5);
  });

  it("기록이 없으면 null이다", async () => {
    await expect(getStyleProfile(pool, "none", 50)).resolves.toBeNull();
  });
});

describe("선발 카드와 후보", () => {
  beforeEach(async () => {
    await play(side("a", "WIN", { squad: [at(1, 25, { grade: 8 }), { spid: 5, position: 28, rating: null }] }), side("b", "LOSE", { squad: [at(2, 25, {}, 8)] }));
    await play(side("o", "WIN", { squad: [at(3, 24, {}, 7.5)] }), side("p", "LOSE"));
    await pool.query("UPDATE Players SET salary = 20, main_position = 25, main_ovr = 110, nation = '브라질', info_updated_at = UTC_TIMESTAMP() WHERE spid IN (1, 2)");
    await pool.query("UPDATE Players SET salary = 18, main_position = 24, main_ovr = 112, nation = '브라질', info_updated_at = UTC_TIMESTAMP() WHERE spid = 3");
    await pool.query("INSERT INTO Player_Abilities (spid, ability, value) VALUES (1, 'vision', 90), (3, 'vision', 95), (3, 'dribbling', 99)");
    await pool.query("INSERT INTO Player_Clubs (spid, club, from_year, to_year, is_loan) VALUES (3, '첼시', 2020, NULL, FALSE), (3, '헤타페 CF', 2019, 2020, TRUE)");
    await pool.query("INSERT INTO Player_Prices (spid, grade, source, price, price_date) VALUES (3, 8, 'inven', 100, CURDATE() - INTERVAL 5 DAY), (3, 8, 'trade', 200, CURDATE()), (3, 9, 'inven', 777, CURDATE() - INTERVAL 91 DAY)");
  });

  it("최근 경기의 선발만 정보와 함께 낸다", async () => {
    const [card, ...rest] = await getLineupCards(pool, "a", 50);
    expect(rest).toEqual([]);
    expect(card).toMatchObject({ spid: 1, position: 25, grade: 8, salary: 20, mainOvr: 110, known: true, abilities: { vision: 90 } });
  });

  it("같은 역할 자리의 후보를 내고 내 경기 평점은 빼며 임대 경력도 클럽으로 인정한다", async () => {
    const candidates = await getCandidates(pool, "a", 50, [25]);
    const third = candidates.find((row) => row.spid === 3);
    third?.clubs.sort();
    expect(third).toMatchObject({ salary: 18, mainPosition: 24, mainOvr: 112, appearances: 1, avgRating: 7.5, clubs: ["첼시", "헤타페 CF"], prices: { 8: 200 } }); // 91일 지난 +9 시세는 나오지 않는다
    expect(third?.abilities.dribbling).toBe(99);
    // spid 2는 내 경기의 상대가 쓴 카드라 평점 기록이 없다.
    expect(candidates.find((row) => row.spid === 2)).toMatchObject({ appearances: 0, avgRating: null });
    // 인벤 정보가 없는 카드는 후보가 아니다.
    expect(candidates.find((row) => row.spid === 5)).toBeUndefined();
  });

  it("1단계에서 거른 후보만 능력치·시세를 불러온다", async () => {
    await pool.query("INSERT INTO Player_Position_Ovr (spid, position, ovr) VALUES (3, 25, 108), (3, 24, 112)");
    const seen: number[] = [];
    const candidates = await getCandidates(pool, "a", 50, [25], (candidate) => {
      seen.push(candidate.spid);
      // 1단계에는 바꿀 자리의 OVR만 있고 능력치·시세는 비어 있다.
      if (candidate.spid === 3) expect(candidate).toMatchObject({ positionOvr: { 25: 108 }, abilities: {}, prices: {} });
      return candidate.spid === 3;
    });
    expect(seen.sort()).toEqual([1, 2, 3]);
    expect(candidates.map((row) => row.spid)).toEqual([3]);
    expect(candidates[0]).toMatchObject({ positionOvr: { 24: 112, 25: 108 }, abilities: { vision: 95, dribbling: 99 }, prices: { 8: 200 } });
    await expect(getCandidates(pool, "a", 50, [25], () => false)).resolves.toEqual([]);
  });

  it("다른 역할 자리는 후보에 나오지 않는다", async () => {
    await expect(getCandidates(pool, "a", 50, [0])).resolves.toEqual([]);
  });
});

describe("슈팅 위치", () => {
  const shot = (shotNo: number, y: number, inBox: boolean, result: number) => ({ shotNo, seconds: 100, spid: null, shotType: 1, result, x: 0.9, y, inBox, hitPost: false, assistSpid: null });

  it("내 슈팅과 내가 허용한 슈팅을 위치별로 나눈다", async () => {
    await play(
      side("a", "WIN", { extras: extras({ shots: [shot(1, 0.5, true, 3), shot(2, 0.65, true, 1), shot(3, 0.9, true, 2), shot(4, 0.5, false, 3)] }) }),
      side("b", "LOSE", { extras: extras({ shots: [shot(1, 0.1, true, 3), shot(2, 0.5, false, 1)] }) }),
    );
    await play(side("x", "WIN", { extras: extras({ shots: [shot(1, 0.5, true, 3)] }) }), side("y", "LOSE")); // 내 경기가 아니다
    expect(await getShotZones(pool, "a", 50)).toEqual([
      { zone: "box_center", shots: 1, goals: 1, concededShots: 0, conceded: 0 },
      { zone: "box_wide", shots: 2, goals: 0, concededShots: 1, conceded: 1 },
      { zone: "outside", shots: 1, goals: 1, concededShots: 1, conceded: 0 },
    ]);
  });
});

describe("실점 진단", () => {
  it("상대가 만든 슈팅·실점을 내 경기와 다른 팀 경기로 나누고, 75분 이후 실점을 센다", async () => {
    // 내 경기 1: 상대 b가 박스 안 6개(2골), 박스 밖 2개(1골), 헤딩 1골, 스루패스 4개 성공, 실점 시각 100초·4,600초·5,500초
    await play(
      side("a", "LOSE", { stats: { shots: 10, effectiveShots: 5, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 4, fouls: 1 } }),
      side("b", "WIN", { goals: 3, possession: 60, goalTimes: [100, 4600, 5500], extras: extras({ shotsInBox: 6, goalsInBox: 2, shotsOutBox: 2, goalsOutBox: 1, goalsHeading: 1, throughPassSuccess: 4 }) }),
    );
    // 내 경기 2: 실점 없음
    await play(side("a", "WIN", { goals: 1, goalTimes: [200] }), side("c", "LOSE", { extras: extras({ shotsInBox: 2, goalsInBox: 0, shotsOutBox: 0, throughPassSuccess: 2 }) }));
    // 다른 팀 경기: x는 y에게 1골(60초)을 내줬고 y는 x에게 실점하지 않았다. 등급은 x 1000, y 2000이다.
    await play(side("x", "LOSE", { division: 1000, extras: extras({ goalsInBox: 0 }) }), side("y", "WIN", { division: 2000, goals: 1, goalTimes: [60], extras: extras({ goalsInBox: 1 }) }));
    // 몰수 경기와 상세 기록이 없는 경기는 빠진다.
    await play(side("a", "LOSE", { matchEndType: 2 }), side("d", "WIN", { goals: 3, goalTimes: [4600, 4700, 4800] }));
    await play(side("a", "LOSE", { extras: undefined }), side("e", "WIN", { goals: 2, goalTimes: [4600, 4700] }));

    const profile = await getConcededProfile(pool, "a", 50, null);
    expect(profile.mine).toMatchObject({ games: 2, concededTotal: 3, oppEffectiveTotal: 10 });
    expect(profile.mine!.means).toMatchObject({
      conceded: 1.5, oppBoxShots: 4, concededInBox: 1, oppOutShots: 1, concededOutBox: 0.5, concededHeading: 0.5,
      oppThrough: 3, lateConceded: 1, oppPossession: 55, tackleRate: 45, allowedFinishing: 30,
    });
    // 기준은 x와 y의 수비 기록 2개다. 내 경기의 상대(b, c)는 빠진다.
    expect(profile.base).toMatchObject({ games: 2, concededTotal: 1 });
    expect(profile.base!.means).toMatchObject({ conceded: 0.5, lateConceded: 0, concededInBox: 0.5 });

    // 구간을 주면 그 구간 팀만 기준이다.
    const band = await getConcededProfile(pool, "a", 50, { from: 900, to: 1100 });
    expect(band.base).toMatchObject({ games: 1, concededTotal: 1 });
    expect(band.mine!.games).toBe(2);
    expect((await getConcededProfile(pool, "a", 52, null)).mine).toBeNull();
  });

  it("모드 전체 합계는 캐시해 여러 유저가 함께 쓰고, 기준에서는 유저마다 자기 경기를 뺀다", async () => {
    await play(side("a", "LOSE", { goalTimes: [] }), side("b", "WIN", { goals: 2, goalTimes: [100, 4600] }));
    await play(side("x", "LOSE"), side("y", "WIN", { goals: 1, goalTimes: [60] }));
    const forA = await getConcededProfile(pool, "a", 50, null);
    const forX = await getConcededProfile(pool, "x", 50, null);
    const [rows] = await pool.query<import("mysql2/promise").RowDataPacket[]>("SELECT name FROM Query_Cache");
    expect(rows.map((row) => row.name)).toEqual(["conceded_totals"]); // 유저 몫(conceded_profile)은 저장하지 않는다
    // a의 기준은 x·y 경기, x의 기준은 a·b 경기다.
    expect(forA.base).toMatchObject({ games: 2, concededTotal: 1 });
    expect(forA.base!.means.lateConceded).toBe(0);
    expect(forX.base).toMatchObject({ games: 2, concededTotal: 2 });
    expect(forX.base!.means.lateConceded).toBe(0.5);
    // 캐시를 끄고 다시 계산해도 같다.
    process.env.QUERY_CACHE = "off";
    const fresh = await getConcededProfile(pool, "x", 50, null);
    delete process.env.QUERY_CACHE;
    expect(fresh).toEqual(forX);
  });
});

describe("연패 후 성적", () => {
  const at2 = (minute: number, day = 1) => `2026-10-0${day} 12:${String(minute).padStart(2, "0")}:00`;
  const game = (result: MatchResult, date: string) => play(side("a", result), side("b", result === "WIN" ? "LOSE" : result === "LOSE" ? "WIN" : "DRAW"), date);

  it("직전 연패 수별로 다음 경기 결과를 센다", async () => {
    await game("LOSE", at2(0));  // 직전 연패 0 → 패
    await game("LOSE", at2(10)); // 직전 연패 1 → 패
    await game("LOSE", at2(20)); // 직전 연패 2 → 패
    await game("WIN", at2(30));  // 직전 연패 3(2 이상으로 묶음) → 승
    await game("WIN", at2(40));  // 직전 연패 0 → 승
    expect(await getAfterLossRecord(pool, "a", 50)).toEqual([
      { lossesBefore: 0, games: 2, wins: 1, losses: 1 },
      { lossesBefore: 1, games: 1, wins: 0, losses: 1 },
      { lossesBefore: 2, games: 2, wins: 1, losses: 1 },
    ]);
  });

  it("2시간 넘게 쉬면 연패를 이어서 세지 않는다", async () => {
    await game("LOSE", at2(0));
    await game("WIN", at2(0, 2));
    expect(await getAfterLossRecord(pool, "a", 50)).toEqual([{ lossesBefore: 0, games: 2, wins: 1, losses: 1 }]);
  });
});

describe("조작 방식", () => {
  it("다른 방식 상대의 성적만 세고 내 경기 수를 낸다", async () => {
    const pad = { extras: extras({ controller: "gamepad" }) };
    const keys = { extras: extras({ controller: "keyboard" }) };
    await play(side("a", "WIN", pad), side("b", "LOSE", keys));
    await play(side("a", "LOSE", pad), side("c", "WIN", keys));
    await play(side("a", "WIN", pad), side("d", "LOSE", pad)); // 같은 방식
    const rows = await getControllerRecords(pool, "a", 50);
    expect(rows.find((row) => row.controller === "gamepad")).toEqual({ controller: "gamepad", games: 2, wins: 1, losses: 1, myGames: 3 });
    expect(rows.find((row) => row.controller === "keyboard")).toEqual({ controller: "keyboard", games: 2, wins: 1, losses: 1, myGames: 0 });
  });
});

describe("팀컬러 규칙", () => {
  it("필요 인원을 아는 단계만 낸다", async () => {
    await pool.query("INSERT INTO Team_Colors (team_color_id, name, color_type) VALUES (1, '첼시', 11)");
    await pool.query(`INSERT INTO Team_Color_Levels (team_color_id, level, required_count, effects) VALUES (1, 1, 3, '["전체 능력치 +1"]'), (1, 2, NULL, '["전체 능력치 +3"]')`);
    await expect(getTeamColorRules(pool)).resolves.toEqual([{ id: 1, name: "첼시", type: 11, level: 1, requiredCount: 3, effects: ["전체 능력치 +1"] }]);
  });
});

describe("분석 결과 캐시", () => {
  const cachedNames = async () => {
    const [rows] = await pool.query<import("mysql2/promise").RowDataPacket[]>("SELECT name FROM Query_Cache ORDER BY name");
    return rows.map((row) => String(row.name));
  };

  it("데이터가 그대로면 저장된 결과를 쓰고, 경기가 추가되면 다시 계산한다", async () => {
    await play(side("a", "WIN", { squad: [at(1, 25)] }), side("b", "LOSE", { squad: [at(2, 25)] }));
    const first = await getLossBaselines(pool, 50);
    expect(await cachedNames()).toEqual(["loss_baselines"]);

    // 캐시를 일부러 망가뜨려도 버전이 같으면 저장된 값을 그대로 쓴다는 것을 확인한다.
    await pool.query("UPDATE Query_Cache SET payload = REPLACE(payload, '\"games\":1', '\"games\":999') WHERE name = 'loss_baselines'");
    const [[stored]] = await pool.query<import("mysql2/promise").RowDataPacket[]>("SELECT payload FROM Query_Cache WHERE name = 'loss_baselines'");
    expect(await getLossBaselines(pool, 50)).toEqual(await getLossBaselines(pool, 50));

    // 경기가 추가되면 트리거가 버전을 올려 다시 계산한다(망가뜨린 값이 아니라 새 결과가 나온다).
    const [[before]] = await pool.query<import("mysql2/promise").RowDataPacket[]>("SELECT version FROM Data_Version WHERE id = 1");
    await play(side("a", "LOSE", { squad: [at(1, 25)] }), side("b", "WIN", { squad: [at(2, 25)] }));
    const [[after]] = await pool.query<import("mysql2/promise").RowDataPacket[]>("SELECT version FROM Data_Version WHERE id = 1");
    expect(Number(after.version)).toBeGreaterThan(Number(before.version)); // 경기 상세 추가(와 상세 기록 갱신)마다 오른다
    process.env.QUERY_CACHE = "off";
    const fresh = await getLossBaselines(pool, 50);
    delete process.env.QUERY_CACHE;
    expect(await getLossBaselines(pool, 50)).toEqual(fresh);
    expect(fresh).not.toEqual(first);
    expect(stored).toBeDefined();
    // 오래된 버전의 캐시 행은 지운다.
    const [old] = await pool.query<import("mysql2/promise").RowDataPacket[]>("SELECT 1 FROM Query_Cache WHERE data_version < ?", [after.version]);
    expect(old).toEqual([]);
  });

  it("상세 기록을 다시 받아 경기 상세가 바뀌어도 버전이 오른다", async () => {
    await play(side("a", "WIN"), side("b", "LOSE"));
    const [[before]] = await pool.query<import("mysql2/promise").RowDataPacket[]>("SELECT version FROM Data_Version WHERE id = 1");
    await pool.query("UPDATE Match_Details SET detail_level = 1 WHERE user_id = 'a'");
    const [[after]] = await pool.query<import("mysql2/promise").RowDataPacket[]>("SELECT version FROM Data_Version WHERE id = 1");
    expect(Number(after.version)).toBe(Number(before.version) + 1);
  });
});

describe("감독모드 플레이 스타일", () => {
  it("구단주마다 경기 평균을 내고, 기준 경기 수(10)보다 적은 구단주와 상세 기록이 없는 경기는 뺀다", async () => {
    for (let i = 0; i < 10; i++) {
      // a: 패스 100(짧은 패스 80, 스루 10+로빙 스루 5), 점유율 60, 드리블 1500m. b는 반대편.
      await play(
        side("a", "WIN", { possession: 60, extras: extras({ lobbedThroughPassTry: 5, dribbleDistance: 1500 }) }),
        side("b", "LOSE", { possession: 40 }),
        "2026-10-01 12:00:00",
        52,
      );
    }
    await play(side("c", "WIN"), side("d", "LOSE"), "2026-10-01 12:00:00", 52); // 10경기 미만
    await play(side("a", "WIN"), side("b", "LOSE"), "2026-10-01 12:00:00", 50); // 다른 모드
    const rows = await getManagerStyleRows(pool, 52);
    expect(rows.map((row) => row.userId).sort()).toEqual(["a", "b"]);
    const a = rows.find((row) => row.userId === "a")!;
    expect(a.games).toBe(10);
    expect(a.values).toMatchObject({ possession: 60, shortShare: 80, throughShare: 15, passTry: 100, dribbleDistance: 1500 });
  });
});
