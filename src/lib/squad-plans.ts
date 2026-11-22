// 스쿼드 플래너: 보강 계획의 생성·조회·수정·삭제. 쓰기는 모두 저장 프로시저를 거친다.
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import { gradeBonus } from "./inven-player";
import { getTeamColorRules } from "./official";
import { findFormation, placeFormation, type FormationPreset } from "./formations";
import { activeTeamColors, allStatBonus, colorChanges, matchesColor, ovrAt, positionFamily, teamOvrWithColors, type ActiveColor, type Card, type ColorChange, type LineupEntry, type TeamColorRule } from "./recommendation";

export { allStatBonus, teamOvrWithColors };

export const MAX_PLAN_NAME = 40;
export const MAX_PLANS = 10;

/** 프로시저가 SQLSTATE 45000으로 거절한 경우. 메시지를 그대로 화면에 보여 준다. */
export class PlanError extends Error {}

export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

const integer = (value: unknown): number | null => {
  if (typeof value !== "string" || !/^-?\d{1,19}$/.test(value.trim())) return null;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) ? parsed : null;
};

const USER_ID = /^[0-9a-zA-Z_-]{1,64}$/;

function userIdOf(raw: Record<string, unknown>): string | null {
  const userId = typeof raw.userId === "string" ? raw.userId.trim() : "";
  return USER_ID.test(userId) ? userId : null;
}

export interface PlanFields {
  userId: string;
  name: string;
  cap: number;
}

/** 계획 이름과 한도. 프로시저도 같은 규칙을 다시 검사하므로 DB가 최종 기준이다. */
export function validatePlanFields(raw: Record<string, unknown>): Validation<PlanFields> {
  const userId = userIdOf(raw);
  if (!userId) return { ok: false, error: "유저 식별자가 올바르지 않습니다." };
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (name.length === 0 || [...name].length > MAX_PLAN_NAME) return { ok: false, error: `계획 이름은 1~${MAX_PLAN_NAME}자로 입력하세요.` };
  const cap = integer(raw.cap);
  if (cap === null || cap < 1 || cap > 999) return { ok: false, error: "급여 한도는 1~999 사이의 정수여야 합니다." };
  return { ok: true, value: { userId, name, cap } };
}

export interface ChangeFields {
  userId: string;
  planId: number;
  position: number;
  inSpid: number | null;
}

/** 자리 교체 입력. inSpid가 빈 값이면 원래 선수로 되돌리기다. */
export function validateChangeFields(raw: Record<string, unknown>): Validation<ChangeFields> {
  const userId = userIdOf(raw);
  if (!userId) return { ok: false, error: "유저 식별자가 올바르지 않습니다." };
  const planId = integer(raw.planId);
  if (planId === null || planId <= 0) return { ok: false, error: "계획 번호가 올바르지 않습니다." };
  const position = integer(raw.position);
  if (position === null || position < 0 || position > 27) return { ok: false, error: "자리 번호가 올바르지 않습니다." };
  if (raw.inSpid === "" || raw.inSpid === undefined) return { ok: true, value: { userId, planId, position, inSpid: null } };
  const inSpid = integer(raw.inSpid);
  if (inSpid === null || inSpid <= 0) return { ok: false, error: "선수를 고르세요." };
  return { ok: true, value: { userId, planId, position, inSpid } };
}

export function validatePlanId(raw: Record<string, unknown>): Validation<{ userId: string; planId: number }> {
  const userId = userIdOf(raw);
  if (!userId) return { ok: false, error: "유저 식별자가 올바르지 않습니다." };
  const planId = integer(raw.planId);
  if (planId === null || planId <= 0) return { ok: false, error: "계획 번호가 올바르지 않습니다." };
  return { ok: true, value: { userId, planId } };
}

/** 포메이션 변경 입력. formation이 빈 값이면 출발 경기 배치로 되돌리기다. 프리셋에 있는 이름만 받는다. */
export function validateFormationFields(raw: Record<string, unknown>): Validation<{ userId: string; planId: number; formation: FormationPreset | null }> {
  const id = validatePlanId(raw);
  if (!id.ok) return id;
  const name = typeof raw.formation === "string" ? raw.formation.trim() : "";
  if (name === "") return { ok: true, value: { ...id.value, formation: null } };
  const formation = findFormation(name);
  if (!formation) return { ok: false, error: "지원하지 않는 포메이션입니다." };
  return { ok: true, value: { ...id.value, formation } };
}

function isSignal(error: unknown): error is { sqlMessage: string } {
  return typeof error === "object" && error !== null && (error as { sqlState?: string }).sqlState === "45000";
}

/** OUT 변수는 같은 커넥션에서만 읽을 수 있어 커넥션 하나로 CALL과 SELECT를 실행한다. */
async function withConnection<T>(pool: Pool, work: (connection: PoolConnection) => Promise<T>): Promise<T> {
  const connection = await pool.getConnection();
  try {
    return await work(connection);
  } catch (error) {
    if (isSignal(error)) throw new PlanError(error.sqlMessage);
    throw error;
  } finally {
    connection.release();
  }
}

export async function createPlan(pool: Pool, userId: string, matchType: number, name: string, cap: number): Promise<number> {
  return withConnection(pool, async (connection) => {
    await connection.query("CALL create_squad_plan(?, ?, ?, ?, @plan_id)", [userId, matchType, name, cap]);
    const [rows] = await connection.query<RowDataPacket[]>("SELECT @plan_id AS id");
    return Number(rows[0].id);
  });
}

export async function updatePlan(pool: Pool, userId: string, planId: number, name: string, cap: number): Promise<void> {
  await withConnection(pool, (connection) => connection.query("CALL update_squad_plan(?, ?, ?, ?)", [userId, planId, name, cap]));
}

export async function deletePlan(pool: Pool, userId: string, planId: number): Promise<void> {
  await withConnection(pool, (connection) => connection.query("CALL delete_squad_plan(?, ?)", [userId, planId]));
}

/** 자리를 바꾸고 바꾼 뒤 급여 합계를 돌려준다. */
export async function setPlanChange(pool: Pool, userId: string, planId: number, position: number, inSpid: number): Promise<number> {
  return withConnection(pool, async (connection) => {
    await connection.query("CALL set_plan_change(?, ?, ?, ?, @plan_total)", [userId, planId, position, inSpid]);
    const [rows] = await connection.query<RowDataPacket[]>("SELECT @plan_total AS total");
    return Number(rows[0].total);
  });
}

export async function removePlanChange(pool: Pool, userId: string, planId: number, position: number): Promise<void> {
  await withConnection(pool, (connection) => connection.query("CALL remove_plan_change(?, ?, ?)", [userId, planId, position]));
}

const num = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

export interface PlanSummary {
  planId: number;
  name: string;
  salaryCap: number;
  changes: number;
  salaryTotal: number | null;
  updatedAt: string;
}

export async function getPlans(pool: Pool, userId: string, matchType: number): Promise<PlanSummary[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT sp.plan_id, sp.name, sp.salary_cap, sp.updated_at, plan_salary_total(sp.plan_id) AS salary_total,
            (SELECT COUNT(*) FROM Squad_Plan_Changes c WHERE c.plan_id = sp.plan_id) AS changes
     FROM Squad_Plans sp WHERE sp.user_id = ? AND sp.match_type = ?
     ORDER BY sp.updated_at DESC, sp.plan_id DESC`,
    [userId, matchType],
  );
  return rows.map((row) => ({
    planId: Number(row.plan_id),
    name: row.name,
    salaryCap: Number(row.salary_cap),
    changes: Number(row.changes),
    salaryTotal: num(row.salary_total),
    updatedAt: row.updated_at,
  }));
}

export interface PlanSlot {
  /** 출발 경기의 자리. 교체·되돌리기는 이 번호로 한다. */
  slot: number;
  /** 포메이션 변경을 반영해 지금 뛰는 자리 */
  position: number;
  grade: number;
  current: { spid: number; name: string; salary: number | null; ovr: number | null; final: number | null };
  planned: { spid: number; name: string; salary: number | null; ovr: number | null; final: number | null };
  changed: boolean;
}

export interface PlanReport {
  planId: number;
  name: string;
  matchType: number;
  salaryCap: number;
  updatedAt: string;
  /** 바꾼 포메이션. null이면 출발 경기 그대로 */
  formation: string | null;
  /** 출발 경기의 포메이션 */
  baseFormation: string | null;
  currentSalary: number | null;
  plannedSalary: number | null;
  salaryLeft: number | null;
  currentPower: number | null;
  plannedPower: number | null;
  currentKnown: number;
  plannedKnown: number;
  changes: number;
  starters: number;
  slots: PlanSlot[];
}

/** 계획 리포트. 없거나 남의 계획이면 null이다. */
export async function getPlanReport(pool: Pool, userId: string, planId: number): Promise<PlanReport | null> {
  try {
    return await withConnection(pool, async (connection) => {
      const [sets] = await connection.query<RowDataPacket[][]>("CALL plan_report(?, ?)", [userId, planId]);
      const [slots, [summary]] = sets;
      return {
        planId: Number(summary.plan_id),
        name: summary.name,
        matchType: Number(summary.match_type),
        salaryCap: Number(summary.salary_cap),
        updatedAt: summary.updated_at,
        formation: summary.formation ?? null,
        baseFormation: summary.base_formation ?? null,
        currentSalary: num(summary.cur_salary_total),
        plannedSalary: num(summary.new_salary_total),
        salaryLeft: num(summary.salary_left),
        currentPower: num(summary.cur_power),
        plannedPower: num(summary.new_power),
        currentKnown: Number(summary.cur_known ?? 0),
        plannedKnown: Number(summary.new_known ?? 0),
        changes: Number(summary.changes ?? 0),
        starters: Number(summary.starters),
        slots: slots.map((row) => ({
          slot: Number(row.slot),
          position: Number(row.position),
          grade: Number(row.grade),
          current: { spid: Number(row.cur_spid), name: row.cur_name, salary: num(row.cur_salary), ovr: num(row.cur_ovr), final: num(row.cur_final) },
          planned: { spid: Number(row.new_spid), name: row.new_name, salary: num(row.new_salary), ovr: num(row.new_ovr), final: num(row.new_final) },
          changed: Boolean(Number(row.changed)),
        })),
      };
    });
  } catch (error) {
    if (error instanceof PlanError) return null;
    throw error;
  }
}

export interface SlotOption {
  spid: number;
  label: string;
  name: string;
  season: string | null;
  /** 이 자리 최종 OVR(자리 OVR + 바꾸기 전 선수와 같은 강화 + 적응도 Lv.5) */
  ovr: number | null;
  salary: number;
  /** 지금 계획에서 이 자리만 바꿀 때 급여 한도 안에 드는가 */
  affordable: boolean;
  /** 같은 이름의 선수가 다른 자리에 이미 있는가(DB가 거절한다) */
  duplicate: boolean;
  /** 이 후보로 바꾸면 지금 계획 대비 팀컬러가 어떻게 바뀌는가 */
  colors: { lost: ColorChange[]; gained: ColorChange[] };
  /** 바꾼 뒤 팀 OVR(팀컬러 효과 포함) */
  teamOvr: number | null;
  /** 지금 계획 대비 팀 OVR 변화 */
  delta: number | null;
  /** 추천 순위. 한도 안이고 중복이 아닌 후보만 1부터 매긴다 */
  rank: number | null;
}

export interface ColorState {
  id: number;
  name: string;
  type: number;
  level: number;
  count: number;
  requiredCount: number;
  /** 소속 선수가 받는 '전체 능력치' 보너스 */
  bonus: number;
  effects: string[];
  /** 이 팀컬러를 받는 계획 선발 선수 */
  members: string[];
  next: { level: number; requiredCount: number } | null;
}

export interface LockedColor {
  id: number;
  name: string;
  type: number;
  count: number;
  /** 1단계에 필요한 인원 */
  requiredCount: number;
  members: string[];
}

export interface PlanColors {
  /** 계획의 출발점인 원래 선발 명단 */
  original: ActiveColor[];
  /** 교체를 적용한 계획 명단 */
  planned: ActiveColor[];
  /** 원래 명단 대비 변화 */
  changes: { lost: ColorChange[]; gained: ColorChange[] };
  /** 클럽·국적 정보가 없어 팀컬러를 셀 수 없는 계획 선발 수 */
  unknown: number;
  /** 계획 명단에서 활성화된 팀컬러와 받는 선수 */
  board: ColorState[];
  /** 1단계까지 한 명 남아 아직 활성화되지 않은 팀컬러 */
  locked: LockedColor[];
}

export interface PlanExtras {
  /** 출발 경기 자리(slot)별 교체 후보 */
  options: Map<number, SlotOption[]>;
  colors: PlanColors;
  /** 팀컬러 효과를 넣은 팀 OVR: 기존 스쿼드와 계획 */
  teamOvr: { original: number | null; planned: number | null };
  /** 자리(slot)별로 계획 선수가 받는 팀컬러 '전체 능력치' 합 */
  colorBonus: Map<number, number>;
}

/** 자리마다 한도 안 후보 40명과, 시연·비교용 한도 초과 후보 12명까지 낸다. */
const AFFORDABLE_PER_SLOT = 40;
const OVER_CAP_PER_SLOT = 12;
/** 적응도는 인게임 스쿼드 메이커처럼 Lv.5(+4)로 둔다. */
const ADAPTATION_BONUS = 4;
/** 팀컬러 규칙 색인: 팀컬러별 단계(인원 오름차순)와, 클럽·국적 이름으로 팀컬러를 찾는 표 */
interface ColorIndex {
  levels: Map<number, { requiredCount: number; bonus: number }[]>;
  clubs: Map<string, number[]>;
  nations: Map<string, number[]>;
}

export function buildColorIndex(rules: TeamColorRule[]): ColorIndex {
  const levels = new Map<number, { requiredCount: number; bonus: number; level: number }[]>();
  const clubs = new Map<string, number[]>();
  const nations = new Map<string, number[]>();
  for (const rule of rules) {
    levels.set(rule.id, [...(levels.get(rule.id) ?? []), { requiredCount: rule.requiredCount, bonus: allStatBonus(rule.effects), level: rule.level }]);
    const table = rule.type === 12 ? nations : clubs;
    const ids = table.get(rule.name) ?? [];
    if (!ids.includes(rule.id)) table.set(rule.name, [...ids, rule.id]);
  }
  for (const list of levels.values()) list.sort((a, b) => a.level - b.level);
  return { levels, clubs, nations };
}

/** 카드가 소속된 팀컬러 번호(matchesColor와 같은 기준) */
function colorIdsOf(card: Card | undefined, index: ColorIndex): number[] {
  if (!card) return [];
  const ids = new Set<number>(card.nation ? (index.nations.get(card.nation) ?? []) : []);
  for (const club of card.clubs) for (const id of index.clubs.get(club) ?? []) ids.add(id);
  return [...ids];
}

/** count명일 때 달성한 가장 높은 단계의 '전체 능력치'. 단계마다 하나만 고르는 activeTeamColors와 같다. */
function bonusAt(index: ColorIndex, id: number, count: number): number {
  let bonus = 0;
  let best = -1;
  for (const [i, level] of (index.levels.get(id) ?? []).entries()) {
    if (count >= level.requiredCount && i > best) {
      best = i;
      bonus = level.bonus;
    }
  }
  return bonus;
}

/**
 * 한 자리만 바꿀 때의 팀 OVR을 빠르게 낸다. 나머지 10명의 팀컬러 인원과 보너스를 미리 세 두고,
 * 후보가 소속된 팀컬러만 다시 계산한다. 결과는 teamOvrWithColors와 같다(테스트로 확인).
 */
export function makeSwapScorer(others: LineupEntry[], index: ColorIndex): (final: number | null, card: Card | undefined) => number | null {
  const counts = new Map<number, number>();
  const knownMembers = new Map<number, number>();
  let finalSum = 0;
  let known = 0;
  for (const entry of others) {
    if (entry.final !== null) {
      finalSum += entry.final;
      known += 1;
    }
    for (const id of colorIdsOf(entry.card, index)) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
      if (entry.final !== null) knownMembers.set(id, (knownMembers.get(id) ?? 0) + 1);
    }
  }
  let base = 0;
  for (const [id, count] of counts) base += bonusAt(index, id, count) * (knownMembers.get(id) ?? 0);
  return (final, card) => {
    const isKnown = final !== null;
    let bonus = base;
    for (const id of colorIdsOf(card, index)) {
      const count = counts.get(id) ?? 0;
      const members = knownMembers.get(id) ?? 0;
      bonus += bonusAt(index, id, count + 1) * (members + (isKnown ? 1 : 0)) - bonusAt(index, id, count) * members;
    }
    const n = known + (isKnown ? 1 : 0);
    return n === 0 ? null : Math.round(((finalSum + (final ?? 0) + bonus) / n) * 100) / 100;
  };
}

/** 플래너 교체 후보. 추천 화면용 slot_candidates와 달리 능력치·시세·출전 기록을 모으지 않아 가볍다. */
async function planCandidates(pool: Pool, positions: number[]): Promise<Card[]> {
  const family = [...new Set(positions.flatMap(positionFamily))];
  if (family.length === 0) return [];
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.spid, p.name, s.name AS season, p.salary, p.main_position, p.main_ovr, p.nation,
            (SELECT JSON_OBJECTAGG(o.position, o.ovr) FROM Player_Position_Ovr o WHERE o.spid = p.spid) AS position_ovr,
            (SELECT JSON_ARRAYAGG(c.club) FROM Player_Clubs c WHERE c.spid = p.spid) AS clubs
     FROM Players p
     LEFT JOIN Seasons s ON s.season_id = p.spid DIV 1000000
     WHERE p.info_updated_at IS NOT NULL AND p.salary IS NOT NULL AND p.main_position IN (?)`,
    [family],
  );
  const json = <T,>(value: unknown, fallback: T): T => (value === null || value === undefined ? fallback : typeof value === "string" ? (JSON.parse(value) as T) : (value as T));
  return rows.map((row) => ({
    spid: Number(row.spid),
    name: row.name,
    season: row.season ?? null,
    salary: num(row.salary),
    mainPosition: num(row.main_position),
    mainOvr: num(row.main_ovr),
    nation: row.nation ?? null,
    clubs: json<string[]>(row.clubs, []),
    abilities: {},
    positionOvr: json<Record<string, number>>(row.position_ovr, {}),
  }));
}

/** 계획 명단의 팀컬러 상태: 활성 팀컬러와 받는 선수, 다음 단계 조건, 한 명 모자라 잠긴 팀컬러 */
export function colorBoard(lineup: Card[], rules: TeamColorRule[]): { board: ColorState[]; locked: LockedColor[] } {
  const byId = new Map<number, TeamColorRule[]>();
  for (const rule of rules) byId.set(rule.id, [...(byId.get(rule.id) ?? []), rule]);
  const board: ColorState[] = [];
  const locked: LockedColor[] = [];
  for (const [id, levels] of byId) {
    const sorted = [...levels].sort((a, b) => a.level - b.level);
    const members = lineup.filter((card) => matchesColor(card, sorted[0])).map((card) => card.name ?? `카드 ${card.spid}`);
    if (members.length === 0) continue;
    const reached = sorted.filter((rule) => members.length >= rule.requiredCount).at(-1);
    if (reached) {
      const next = sorted.find((rule) => rule.level > reached.level);
      board.push({
        id, name: reached.name, type: reached.type, level: reached.level, count: members.length, requiredCount: reached.requiredCount,
        bonus: allStatBonus(reached.effects), effects: reached.effects, members,
        next: next ? { level: next.level, requiredCount: next.requiredCount } : null,
      });
    } else if (members.length >= 2 && members.length >= sorted[0].requiredCount - 1) {
      locked.push({ id, name: sorted[0].name, type: sorted[0].type, count: members.length, requiredCount: sorted[0].requiredCount, members });
    }
  }
  board.sort((a, b) => b.level - a.level || b.count - a.count);
  locked.sort((a, b) => b.count - a.count);
  return { board, locked: locked.slice(0, 3) };
}

/** 팀컬러 계산에 필요한 클럽(임대 포함)과 국적. 인벤 정보가 없는 카드는 빠진다. */
async function colorCards(pool: Pool, spids: number[]): Promise<Map<number, { card: Card; known: boolean }>> {
  if (spids.length === 0) return new Map();
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT p.spid, p.name, p.nation, p.info_updated_at,
            (SELECT JSON_ARRAYAGG(c.club) FROM Player_Clubs c WHERE c.spid = p.spid) AS clubs
     FROM Players p WHERE p.spid IN (?)`,
    [[...new Set(spids)]],
  );
  return new Map(
    rows.map((row) => [
      Number(row.spid),
      {
        card: {
          spid: Number(row.spid), name: row.name, season: null, salary: null, mainPosition: null, mainOvr: null,
          nation: row.nation ?? null,
          clubs: typeof row.clubs === "string" ? (JSON.parse(row.clubs) as string[]) : ((row.clubs as string[] | null) ?? []),
          abilities: {}, positionOvr: {},
        },
        known: row.info_updated_at !== null,
      },
    ]),
  );
}

/**
 * 자리별 교체 후보(추천 순위)와 팀컬러 상태.
 * 후보는 지금 뛰는 자리와 같은 역할군이 주 포지션이고 급여를 아는 선수다.
 * 추천 순위는 '바꾼 뒤 팀 OVR'이다. 그 자리 OVR, 강화(바꾸기 전 선수와 같은 단계), 적응도 Lv.5, 팀컬러가 깨지거나 생겨서
 * 다른 선수들이 잃거나 얻는 보너스까지 한 숫자에 들어간다. 한도 안이고 명단에 없는 선수만 순위를 매기고, 같으면 급여가 낮은 쪽이다.
 * 한도를 넘거나 이미 명단에 있는 후보도 표시만 해 두고, 실제 거절은 프로시저가 한다.
 */
export async function getPlanExtras(pool: Pool, userId: string, report: PlanReport): Promise<PlanExtras> {
  const [candidates, rules, cards] = await Promise.all([
    planCandidates(pool, report.slots.map((slot) => slot.position)),
    getTeamColorRules(pool),
    colorCards(pool, report.slots.flatMap((slot) => [slot.current.spid, slot.planned.spid])),
  ]);
  const cardOf = (spid: number) => cards.get(spid)?.card;
  const originalLineup = report.slots.map((slot) => cardOf(slot.current.spid)).filter((card): card is Card => card !== undefined);
  const plannedLineup = report.slots.map((slot) => cardOf(slot.planned.spid)).filter((card): card is Card => card !== undefined);
  const original = activeTeamColors(originalLineup, rules);
  const planned = activeTeamColors(plannedLineup, rules);
  const colors: PlanColors = {
    original,
    planned,
    changes: colorChanges(original, planned),
    unknown: report.slots.filter((slot) => !cards.get(slot.planned.spid)?.known).length,
    ...colorBoard(plannedLineup, rules),
  };

  const plannedEntries = report.slots.map((slot) => ({ final: slot.planned.final, card: cardOf(slot.planned.spid) }));
  const teamOvr = {
    original: teamOvrWithColors(report.slots.map((slot) => ({ final: slot.current.final, card: cardOf(slot.current.spid) })), rules),
    planned: teamOvrWithColors(plannedEntries, rules),
  };
  const colorBonus = new Map(
    report.slots.map((slot) => {
      const card = cardOf(slot.planned.spid);
      return [slot.slot, card ? planned.filter((color) => matchesColor(card, color)).reduce((sum, color) => sum + allStatBonus(color.effects), 0) : 0];
    }),
  );

  const index = buildColorIndex(rules);
  const options = new Map<number, SlotOption[]>();
  report.slots.forEach((slot, slotIndex) => {
    const family = positionFamily(slot.position);
    const room = report.plannedSalary === null || slot.planned.salary === null ? null : report.salaryCap - report.plannedSalary + slot.planned.salary;
    const others = plannedLineup.filter((card) => card.spid !== slot.planned.spid);
    const score = makeSwapScorer(plannedEntries.filter((_, i) => i !== slotIndex), index);
    const otherNames = new Set(report.slots.filter((_, i) => i !== slotIndex).map((other) => other.planned.name));
    const list = candidates
      .filter((card) => card.salary !== null && card.mainPosition !== null && family.includes(card.mainPosition) && card.spid !== slot.planned.spid)
      .map((card) => {
        const base = ovrAt(card, slot.position);
        const ovr = base === null ? null : base + (gradeBonus(slot.grade) ?? 0) + ADAPTATION_BONUS;
        const after = score(ovr, card);
        return {
          spid: card.spid,
          label: `${card.name ?? `카드 ${card.spid}`} ${card.season ?? ""}`.trim(),
          name: card.name ?? `카드 ${card.spid}`,
          season: card.season ?? null,
          ovr,
          salary: card.salary!,
          affordable: room !== null && card.salary! <= room,
          duplicate: card.name !== null && otherNames.has(card.name),
          teamOvr: after,
          delta: after === null || teamOvr.planned === null ? null : Math.round((after - teamOvr.planned) * 100) / 100,
          card,
        };
      });
    const eligible = (option: (typeof list)[number]) => option.affordable && !option.duplicate;
    const byScore = (a: (typeof list)[number], b: (typeof list)[number]) => (b.teamOvr ?? -1) - (a.teamOvr ?? -1) || (b.ovr ?? 0) - (a.ovr ?? 0) || a.salary - b.salary;
    const good = list.filter(eligible).sort(byScore).slice(0, AFFORDABLE_PER_SLOT);
    const rest = list.filter((option) => !eligible(option)).sort(byScore).slice(0, OVER_CAP_PER_SLOT);
    options.set(
      slot.slot,
      [...good, ...rest].map(({ card, ...option }, i) => ({
        ...option,
        rank: i < good.length ? i + 1 : null,
        colors: colorChanges(planned, activeTeamColors([...others, card], rules)),
      })),
    );
  });
  return { options, colors, teamOvr, colorBonus };
}

/** 계획 선발의 자리별 OVR(강화 전)과 주 포지션. 포메이션 자동 배치에 쓴다. */
async function placementCards(pool: Pool, spids: number[]): Promise<Map<number, { mainPosition: number | null; mainOvr: number | null; ovr: Map<number, number> }>> {
  const unique = [...new Set(spids)];
  if (unique.length === 0) return new Map();
  const [players] = await pool.query<RowDataPacket[]>("SELECT spid, main_position, main_ovr FROM Players WHERE spid IN (?)", [unique]);
  const [ovrs] = await pool.query<RowDataPacket[]>("SELECT spid, position, ovr FROM Player_Position_Ovr WHERE spid IN (?)", [unique]);
  const result = new Map(players.map((row) => [Number(row.spid), { mainPosition: num(row.main_position), mainOvr: num(row.main_ovr), ovr: new Map<number, number>() }]));
  for (const row of ovrs) result.get(Number(row.spid))?.ovr.set(Number(row.position), Number(row.ovr));
  return result;
}

/** 새 포메이션에서 누가 어느 자리로 가는지. 자리별 OVR 합이 가장 큰 배치다. 둘 수 없으면 null. */
export async function layoutFormation(pool: Pool, report: PlanReport, formation: FormationPreset): Promise<Array<[number, number]> | null> {
  const info = await placementCards(pool, report.slots.map((slot) => slot.planned.spid));
  return placeFormation(
    report.slots.map((slot) => {
      const card = info.get(slot.planned.spid);
      return {
        slot: slot.slot,
        position: slot.position,
        ovrAt: (position: number) => card?.ovr.get(position) ?? card?.mainOvr ?? null,
        lockedTo: slot.changed ? (card?.mainPosition ?? null) : null,
      };
    }),
    formation.positions,
  );
}

/** 포메이션 변경. formation이 null이면 출발 경기 자리로 되돌린다. 검사는 프로시저 set_plan_formation이 한다. */
export async function setPlanFormation(pool: Pool, userId: string, planId: number, formation: string | null, positions: Array<[number, number]>): Promise<void> {
  await withConnection(pool, (connection) => connection.query("CALL set_plan_formation(?, ?, ?, ?)", [userId, planId, formation, formation === null ? null : JSON.stringify(positions)]));
}

/** 닉네임으로 저장된 유저를 찾는다. API를 부르지 않는다. */
export async function findStoredUser(pool: Pool, nickname: string): Promise<{ userId: string; nickname: string } | null> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT user_id, nickname FROM Users WHERE nickname = ? ORDER BY last_synced_at DESC LIMIT 1",
    [nickname.trim()],
  );
  return rows[0] ? { userId: rows[0].user_id, nickname: rows[0].nickname } : null;
}
