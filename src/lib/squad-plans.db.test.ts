// 스쿼드 플래너 프로시저를 실제 MySQL에서 검증한다. 기대값은 손으로 계산했다.
import type { Pool, RowDataPacket } from "mysql2/promise";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ingestMatch } from "./ingest";
import { findFormation } from "./formations";
import { createPlan, deletePlan, getPlanReport, getPlanExtras, getPlans, layoutFormation, PlanError, removePlanChange, setPlanChange, setPlanFormation, updatePlan, validateChangeFields, validateFormationFields, validatePlanFields } from "./squad-plans";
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

const record = (grade: number): PlayerRecord => ({ grade, goals: 0, assists: 0, shots: 0, effectiveShots: 0, passTry: 10, passSuccess: 10, dribbleTry: 0, dribbleSuccess: 0, possessionTry: 0, possessionSuccess: 0, aerialTry: 0, aerialSuccess: 0, blockTry: 0, blocks: 0, tackleTry: 0, tackles: 0, intercepts: 0, yellowCards: 0, redCards: 0 });

// 자리 0(GK), 3(RB), 5(CB), 7(LB), 10(CDM), 13(RCM), 15(LCM), 18(CAM), 23(RW), 25(ST), 27(LW)
const POSITIONS = [0, 3, 5, 7, 10, 13, 15, 18, 23, 25, 27];
const lineup = (base: number): SquadRow[] => POSITIONS.map((position, i) => ({ spid: base + i, position, rating: 7, record: record(8) }));

function side(userId: string, result: MatchResult, squad: SquadRow[]): SideRow {
  return {
    userId, nickname: `닉-${userId}`, result, division: null, matchEndType: 0, formation: "4-2-3-1", possession: 50,
    goals: 0, ownGoals: 0, shootoutScore: 0, goalTimes: [],
    stats: { shots: 10, effectiveShots: 5, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5, fouls: 1 },
    squad,
  };
}

/** 유저 a의 선발 11명: 급여 각 28(합계 308), OVR 100, 주 포지션은 뛴 자리. 후보 카드 300번대를 함께 넣는다. */
async function seed() {
  await ingestMatch(pool, { match: { matchId: `m${++counter}`, matchType: 50, matchDate: "2026-10-01 12:00:00" }, sides: [side("a", "LOSE", lineup(100)), side("b", "WIN", lineup(200))] });
  await pool.query("UPDATE Players SET salary = 28, main_ovr = 100, main_position = ?, info_updated_at = UTC_TIMESTAMP() WHERE spid = ?", [0, 100]);
  for (const [i, position] of POSITIONS.entries()) {
    await pool.query("UPDATE Players SET salary = 28, main_ovr = 100, info_updated_at = UTC_TIMESTAMP(), main_position = ? WHERE spid IN (?, ?)", [position, 100 + i, 200 + i]);
  }
  await pool.query("UPDATE Match_Squad SET grade = 8"); // 상세 기록 없이 적재하면 강화 단계가 비어 있다
  // 300: ST 급여 30 OVR 110, 301: ST 급여 40 OVR 120, 302: GK, 303: 급여 미상 ST, 304: 100번(GK)과 같은 이름의 다른 시즌 GK
  await pool.query(
    `INSERT INTO Players (spid, name, salary, main_ovr, main_position, info_updated_at) VALUES
     (300, '스트라이커A', 30, 110, 25, UTC_TIMESTAMP()), (301, '스트라이커B', 40, 120, 25, UTC_TIMESTAMP()),
     (302, '골키퍼C', 20, 105, 0, UTC_TIMESTAMP()), (303, '스트라이커D', NULL, 115, 25, NULL),
     (304, (SELECT name FROM (SELECT name FROM Players WHERE spid = 100) t), 25, 101, 0, UTC_TIMESTAMP())`,
  );
}

const count = async (table: string) => Number(((await pool.query<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM ${table}`))[0])[0].n);
const ST = 25;

describe("create / update / delete_squad_plan", () => {
  it("최근 선발 명단으로 계획을 만들고 이름·한도를 바꾸고 지운다", async () => {
    await seed();
    const id = await createPlan(pool, "a", 50, "  ST 보강  ", 315);
    expect(await getPlans(pool, "a", 50)).toMatchObject([{ planId: id, name: "ST 보강", salaryCap: 315, changes: 0, salaryTotal: 308 }]);

    await updatePlan(pool, "a", id, "ST 보강 2", 320);
    expect((await getPlans(pool, "a", 50))[0]).toMatchObject({ name: "ST 보강 2", salaryCap: 320 });

    await setPlanChange(pool, "a", id, ST, 300);
    await deletePlan(pool, "a", id);
    expect(await count("Squad_Plans")).toBe(0);
    expect(await count("Squad_Plan_Changes")).toBe(0); // ON DELETE CASCADE
  });

  it.each([
    [{ name: "" }, "1~40자"],
    [{ name: "가".repeat(41) }, "1~40자"],
    [{ cap: 0 }, "1~999"],
    [{ cap: 1000 }, "1~999"],
    [{ cap: 300 }, "308가 한도 300를 넘습니다"],
    [{ userId: "nobody" }, "저장된 유저가 아닙니다"],
    [{ matchType: 52 }, "선발 명단이 있는 경기가 없습니다"],
  ])("잘못된 생성 %o는 거절하고 아무것도 남기지 않는다", async (override, message) => {
    await seed();
    const input = { userId: "a", matchType: 50, name: "계획", cap: 315, ...override };
    const attempt = createPlan(pool, input.userId, input.matchType, input.name, input.cap);
    await expect(attempt).rejects.toThrow(message);
    await expect(attempt).rejects.toBeInstanceOf(PlanError);
    expect(await count("Squad_Plans")).toBe(0);
  });

  it("같은 이름과 11번째 계획을 거절한다", async () => {
    await seed();
    await createPlan(pool, "a", 50, "계획", 315);
    await expect(createPlan(pool, "a", 50, "계획", 315)).rejects.toThrow("같은 이름");
    for (let i = 2; i <= 10; i++) await createPlan(pool, "a", 50, `계획${i}`, 315);
    await expect(createPlan(pool, "a", 50, "계획11", 315)).rejects.toThrow("10개까지");
    expect(await count("Squad_Plans")).toBe(10);
  });

  it("남의 계획은 수정·삭제할 수 없고, 한도를 낮춰 넘게 되면 이전 값을 유지한다", async () => {
    await seed();
    const id = await createPlan(pool, "a", 50, "계획", 315);
    await expect(deletePlan(pool, "b", id)).rejects.toThrow("이 유저의 계획이 아닙니다");
    await expect(updatePlan(pool, "a", id + 100, "x", 315)).rejects.toThrow("없는 계획");
    await expect(updatePlan(pool, "a", id, "새 이름", 307)).rejects.toThrow("새 한도 307");
    expect((await getPlans(pool, "a", 50))[0]).toMatchObject({ name: "계획", salaryCap: 315 });
  });
});

describe("set_plan_change / remove_plan_change", () => {
  it("자리를 바꾸면 급여 합계와 전력이 바뀌고, 되돌리면 원래대로다", async () => {
    await seed();
    const id = await createPlan(pool, "a", 50, "계획", 315);
    expect(await setPlanChange(pool, "a", id, ST, 300)).toBe(310); // 308 - 28 + 30

    const report = (await getPlanReport(pool, "a", id))!;
    expect(report).toMatchObject({ currentSalary: 308, plannedSalary: 310, salaryLeft: 5, changes: 1, starters: 11 });
    expect(report.currentPower).toBe(119); // 100 + 강화 +8(15) + 적응도 4
    expect(report.plannedPower).toBeCloseTo(119 + 10 / 11, 2);
    expect(report.slots.find((slot) => slot.position === ST)).toMatchObject({ changed: true, current: { spid: 109 }, planned: { spid: 300, ovr: 110, final: 129 } });

    await removePlanChange(pool, "a", id, ST);
    expect((await getPlanReport(pool, "a", id))!.plannedSalary).toBe(308);
    await expect(removePlanChange(pool, "a", id, ST)).rejects.toThrow("바꾼 적 없는 자리");
  });

  it.each([
    [ST, 301, "합계가 320로 한도 315를 넘습니다"],
    [ST, 302, "맞지 않는 포지션"],
    [ST, 303, "급여를 모르는 선수"],
    [ST, 109, "지금 뛰는 선수와 같은 카드"],
    [ST, 999, "선수 정보가 없는 카드"],
    [ST, 100, "맞지 않는 포지션"],
    [4, 300, "선발 명단에 없는 자리"],
    [0, 304, "같은 선수가 이미 명단에"],
  ])("자리 %i에 %i를 넣으면 거절하고 이전 계획을 유지한다", async (position, spid, message) => {
    await seed();
    if (spid === 304) await pool.query("UPDATE Players SET name = '중복이름' WHERE spid IN (101, 304)"); // RB와 같은 이름의 GK
    const id = await createPlan(pool, "a", 50, "계획", 315);
    await setPlanChange(pool, "a", id, 18, 100 + POSITIONS.indexOf(18)).catch(() => undefined); // 같은 카드라 거절, 영향 없음
    await expect(setPlanChange(pool, "a", id, position, spid)).rejects.toThrow(message);
    expect(await count("Squad_Plan_Changes")).toBe(0);
    expect((await getPlans(pool, "a", 50))[0].salaryTotal).toBe(308);
  });

  it("한도를 넘는 교체가 거절돼도 먼저 저장한 교체는 남는다", async () => {
    await seed();
    const id = await createPlan(pool, "a", 50, "계획", 315);
    await setPlanChange(pool, "a", id, ST, 300);
    await expect(setPlanChange(pool, "a", id, ST, 301)).rejects.toThrow("한도");
    const [rows] = await pool.query<RowDataPacket[]>("SELECT position, in_spid FROM Squad_Plan_Changes");
    expect(rows).toEqual([{ position: ST, in_spid: 300 }]);
  });

  it("남의 계획에는 교체를 넣을 수 없다", async () => {
    await seed();
    const id = await createPlan(pool, "a", 50, "계획", 315);
    await expect(setPlanChange(pool, "b", id, ST, 300)).rejects.toThrow("이 유저의 계획이 아닙니다");
    expect(await getPlanReport(pool, "b", id)).toBeNull();
  });

  it("CHECK 제약이 프로시저를 거치지 않은 직접 입력도 막는다", async () => {
    await seed();
    const id = await createPlan(pool, "a", 50, "계획", 315);
    await expect(pool.query("INSERT INTO Squad_Plan_Changes VALUES (?, 25, 300, 300, UTC_TIMESTAMP())", [id])).rejects.toThrow(/chk_change_differs/);
    await expect(pool.query("UPDATE Squad_Plans SET salary_cap = 0 WHERE plan_id = ?", [id])).rejects.toThrow(/chk_plan_cap/);
  });
});

describe("자리별 후보와 전력 계산", () => {
  it("같은 역할군 후보를 한도 안인 것부터 최종 OVR 순으로 낸다", async () => {
    await seed();
    const id = await createPlan(pool, "a", 50, "계획", 315);
    const { options } = await getPlanExtras(pool, "a", (await getPlanReport(pool, "a", id))!);
    const st = options.get(ST)!;
    // 110/100/120 + 강화 +8(15) + 4. 한도를 넘는 301은 OVR이 가장 높아도 맨 뒤다.
    expect(st.map((option) => [option.spid, option.affordable, option.ovr])).toEqual([[300, true, 129], [209, true, 119], [301, false, 139]]);
    expect(st.some((option) => option.spid === 303)).toBe(false); // 급여 미상
    expect(options.get(0)!.map((option) => option.spid)).toEqual(expect.arrayContaining([302, 304]));
  });
});

describe("팀컬러 미리보기", () => {
  /** 첼시: 3명 1단계, 4명 2단계. a의 GK·RB·CB(100~102)가 첼시(임대 포함)이고, 후보 300(ST)도 첼시 출신이다. */
  async function seedColors() {
    await seed();
    await pool.query("INSERT INTO Team_Colors VALUES (1, '첼시', 11)");
    await pool.query(`INSERT INTO Team_Color_Levels VALUES (1, 1, 3, '["체력 +1"]'), (1, 2, 4, '["체력 +2"]')`);
    await pool.query("INSERT INTO Player_Clubs (spid, club, from_year, is_loan) VALUES (100, '첼시', 2010, FALSE), (101, '첼시', 2011, TRUE), (102, '첼시', 2012, FALSE), (300, '첼시', 2015, FALSE)");
  }

  it("원래 명단의 팀컬러를 찾고, 교체하면 원래 대비 변화를 낸다", async () => {
    await seedColors();
    const id = await createPlan(pool, "a", 50, "계획", 315);
    const before = await getPlanExtras(pool, "a", (await getPlanReport(pool, "a", id))!);
    expect(before.colors.planned.map((color) => [color.name, color.level, color.count])).toEqual([["첼시", 1, 3]]);
    expect(before.colors.changes).toEqual({ lost: [], gained: [] });

    await setPlanChange(pool, "a", id, ST, 300);
    const after = await getPlanExtras(pool, "a", (await getPlanReport(pool, "a", id))!);
    expect(after.colors.planned.map((color) => [color.name, color.level])).toEqual([["첼시", 2]]);
    expect(after.colors.changes.gained).toEqual([{ id: 1, name: "첼시", from: 1, to: 2 }]);
  });

  it("후보마다 지금 계획 대비 팀컬러가 떨어지는지 오르는지 붙인다", async () => {
    await seedColors();
    const id = await createPlan(pool, "a", 50, "계획", 315);
    const { options } = await getPlanExtras(pool, "a", (await getPlanReport(pool, "a", id))!);
    const st = options.get(ST)!;
    expect(st.find((option) => option.spid === 300)!.colors.gained).toEqual([{ id: 1, name: "첼시", from: 1, to: 2 }]);
    expect(st.find((option) => option.spid === 209)!.colors).toEqual({ lost: [], gained: [] });
    // 임대로 첼시를 채운 RB(101)를 첼시 출신이 아닌 상대 RB(201)로 바꾸면 2명이 되어 해제된다.
    const rb = options.get(3)!.find((option) => option.spid === 201)!;
    expect(rb.colors.lost).toEqual([{ id: 1, name: "첼시", from: 1, to: 0 }]);
  });
});

describe("set_plan_formation", () => {
  // 4-2-3-1(출발) → 4-4-2: CDM(10)·CAM(18)·RW(23)·LW(27)·ST(25) 자리가 RM·LM·RCM·LCM·RS·LS로 바뀐다.
  const to442 = (): Array<[number, number]> => [[0, 0], [3, 3], [5, 4], [7, 7], [10, 13], [13, 12], [15, 15], [18, 16], [23, 6], [25, 24], [27, 26]];

  it("자리를 옮기면 plan_report가 새 자리와 그 자리 OVR을 내고, 되돌리면 행이 지워진다", async () => {
    await seed();
    await pool.query("INSERT INTO Player_Position_Ovr (spid, position, ovr) VALUES (109, 24, 107)"); // ST(25) 선수의 RS OVR
    const id = await createPlan(pool, "a", 50, "계획", 315);
    await setPlanFormation(pool, "a", id, "4-4-2", to442());
    const report = (await getPlanReport(pool, "a", id))!;
    expect(report.formation).toBe("4-4-2");
    expect(report.baseFormation).toBe("4-2-3-1");
    const st = report.slots.find((slot) => slot.slot === ST)!;
    expect([st.position, st.planned.ovr, st.current.ovr]).toEqual([24, 107, 100]); // 계획은 RS OVR, 기존 스쿼드는 원래 자리
    expect(await count("Squad_Plan_Positions")).toBe(7); // 자리가 그대로인 GK·RB·LB·LCM은 저장하지 않는다

    await setPlanFormation(pool, "a", id, null, []);
    expect(await count("Squad_Plan_Positions")).toBe(0);
    expect((await getPlanReport(pool, "a", id))!.formation).toBeNull();
  });

  it("교체 검사는 새 자리의 역할군을 따른다", async () => {
    await seed();
    const id = await createPlan(pool, "a", 50, "계획", 315);
    await setPlanFormation(pool, "a", id, "4-4-2", to442());
    // CB(5)였던 자리는 이제 RCB(4)라 같은 수비 역할군, RW(23)였던 자리는 LCB(6)라 공격수가 못 들어간다.
    await expect(setPlanChange(pool, "a", id, 23, 300)).rejects.toThrow("이 자리에 맞지 않는 포지션의 선수입니다.");
    await expect(setPlanChange(pool, "a", id, ST, 300)).resolves.toBe(310);
  });

  it("잘못된 배치와 역할군이 깨지는 변경을 거절하고 이전 상태를 유지한다", async () => {
    await seed();
    const id = await createPlan(pool, "a", 50, "계획", 315);
    const reject = (formation: string, positions: Array<[number, number]>) => expect(setPlanFormation(pool, "a", id, formation, positions)).rejects.toBeInstanceOf(PlanError);
    await reject("4-4-2", to442().slice(1)); // 10자리
    await reject("4-4-2", to442().map(([slot, position]) => [slot, position === 26 ? 24 : position])); // 같은 자리 둘
    await reject("4-4-2", to442().map(([slot, position]) => [slot, slot === 0 ? 3 : slot === 3 ? 0 : position])); // GK를 RB로
    await reject("4-4-2", to442().map(([slot, position]) => [slot === 25 ? 1 : slot, position])); // 선발에 없는 자리
    await reject("4442x", to442());
    await expect(setPlanFormation(pool, "b", id, "4-4-2", to442())).rejects.toThrow("이 유저의 계획이 아닙니다.");

    // ST에 스트라이커A를 넣은 뒤 그 자리를 수비로 보내는 배치는 거절된다.
    await setPlanChange(pool, "a", id, ST, 300);
    const swapped = to442().map(([slot, position]): [number, number] => [slot, slot === ST ? 6 : slot === 23 ? 24 : position]);
    await expect(setPlanFormation(pool, "a", id, "4-4-2", swapped)).rejects.toThrow("바꿔 넣은 스트라이커A 선수가 새 자리의 역할군과 맞지 않습니다. 그 교체를 먼저 되돌리세요.");
    expect(await count("Squad_Plan_Positions")).toBe(0);
    expect((await getPlanReport(pool, "a", id))!.formation).toBeNull();
  });

  it("자동 배치는 바꿔 넣은 선수를 같은 역할군에 두고 DB 검사를 통과한다", async () => {
    await seed();
    const id = await createPlan(pool, "a", 50, "계획", 315);
    await setPlanChange(pool, "a", id, ST, 300);
    const layout = (await layoutFormation(pool, (await getPlanReport(pool, "a", id))!, findFormation("4-4-2")!))!;
    expect([24, 26]).toContain(new Map(layout).get(ST));
    await setPlanFormation(pool, "a", id, "4-4-2", layout);
    expect((await getPlanReport(pool, "a", id))!.slots.map((slot) => slot.position).sort((a, b) => a - b)).toEqual(findFormation("4-4-2")!.positions.slice().sort((a, b) => a - b));
  });

  it("포메이션 입력을 검사한다", () => {
    expect(validateFormationFields({ userId: "a", planId: "3", formation: "4-3-3" })).toMatchObject({ ok: true, value: { planId: 3, formation: { name: "4-3-3" } } });
    expect(validateFormationFields({ userId: "a", planId: "3", formation: "" })).toMatchObject({ ok: true, value: { formation: null } });
    expect(validateFormationFields({ userId: "a", planId: "3", formation: "9-9-9" }).ok).toBe(false);
  });
});

describe("입력 검증", () => {
  it("계획 필드를 검사한다", () => {
    expect(validatePlanFields({ userId: "a", name: " 계획 ", cap: "315" })).toEqual({ ok: true, value: { userId: "a", name: "계획", cap: 315 } });
    expect(validatePlanFields({ userId: "a", name: "계획", cap: "31.5" }).ok).toBe(false);
    expect(validatePlanFields({ userId: "a", name: "", cap: "315" }).ok).toBe(false);
    expect(validatePlanFields({ userId: "a b", name: "계획", cap: "315" }).ok).toBe(false);
  });
  it("교체 필드를 검사하고 빈 선수는 되돌리기로 본다", () => {
    expect(validateChangeFields({ userId: "a", planId: "1", position: "25", inSpid: "300" })).toEqual({ ok: true, value: { userId: "a", planId: 1, position: 25, inSpid: 300 } });
    expect(validateChangeFields({ userId: "a", planId: "1", position: "25", inSpid: "" })).toEqual({ ok: true, value: { userId: "a", planId: 1, position: 25, inSpid: null } });
    expect(validateChangeFields({ userId: "a", planId: "1", position: "28", inSpid: "300" }).ok).toBe(false);
    expect(validateChangeFields({ userId: "a", planId: "x", position: "25", inSpid: "300" }).ok).toBe(false);
  });
});
