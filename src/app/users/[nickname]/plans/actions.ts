"use server";
// 스쿼드 플래너의 쓰기 동작. 입력을 먼저 검사하고, 저장 프로시저가 같은 규칙과 급여 한도를 다시 검사한다.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getPool } from "@/lib/db";
import { parseMode } from "@/lib/modes";
import { createPlan, deletePlan, getPlanReport, layoutFormation, PlanError, removePlanChange, setPlanChange, setPlanFormation, updatePlan, validateChangeFields, validateFormationFields, validatePlanFields, validatePlanId } from "@/lib/squad-plans";

export interface PlanActionState {
  status: "idle" | "ok" | "error";
  message: string;
  /** 교체가 저장된 뒤 DB가 돌려준 선발 급여 합계(set_plan_change의 OUT 값) */
  total?: number;
}

function basePath(formData: FormData): string {
  return `/users/${encodeURIComponent(String(formData.get("nickname") ?? ""))}/plans`;
}

function modeKey(formData: FormData): string {
  return parseMode(String(formData.get("mode") ?? "")).key;
}

function failure(error: unknown): PlanActionState {
  if (error instanceof PlanError) return { status: "error", message: error.message };
  console.error(error);
  return { status: "error", message: "오류가 발생했습니다." };
}

export async function createPlanAction(_previous: PlanActionState, formData: FormData): Promise<PlanActionState> {
  const checked = validatePlanFields(Object.fromEntries(formData));
  if (!checked.ok) return { status: "error", message: checked.error };
  const mode = parseMode(String(formData.get("mode") ?? ""));
  let planId: number;
  try {
    planId = await createPlan(getPool(), checked.value.userId, mode.matchType, checked.value.name, checked.value.cap);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(basePath(formData));
  redirect(`${basePath(formData)}?mode=${mode.key}&plan=${planId}`);
}

export async function editPlanAction(_previous: PlanActionState, formData: FormData): Promise<PlanActionState> {
  if (formData.get("intent") === "delete") {
    const checked = validatePlanId(Object.fromEntries(formData));
    if (!checked.ok) return { status: "error", message: checked.error };
    try {
      await deletePlan(getPool(), checked.value.userId, checked.value.planId);
    } catch (error) {
      return failure(error);
    }
    revalidatePath(basePath(formData));
    redirect(`${basePath(formData)}?mode=${modeKey(formData)}`);
  }

  const id = validatePlanId(Object.fromEntries(formData));
  const fields = validatePlanFields(Object.fromEntries(formData));
  if (!id.ok) return { status: "error", message: id.error };
  if (!fields.ok) return { status: "error", message: fields.error };
  try {
    await updatePlan(getPool(), id.value.userId, id.value.planId, fields.value.name, fields.value.cap);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(basePath(formData));
  return { status: "ok", message: "계획 이름과 한도를 저장했습니다." };
}

export async function changeSlotAction(_previous: PlanActionState, formData: FormData): Promise<PlanActionState> {
  const raw = Object.fromEntries(formData);
  if (formData.get("intent") === "remove") raw.inSpid = "";
  const checked = validateChangeFields(raw);
  if (!checked.ok) return { status: "error", message: checked.error };
  const { userId, planId, position, inSpid } = checked.value;
  try {
    if (inSpid === null) {
      await removePlanChange(getPool(), userId, planId, position);
      revalidatePath(basePath(formData));
      return { status: "ok", message: "원래 선수로 되돌렸습니다." };
    }
    const total = await setPlanChange(getPool(), userId, planId, position, inSpid);
    revalidatePath(basePath(formData));
    return { status: "ok", message: `바꿨습니다. 선발 급여 합계 ${total}`, total };
  } catch (error) {
    return failure(error);
  }
}

/** 포메이션 변경. 누가 어느 자리로 갈지는 자리별 OVR 합이 가장 큰 배치로 정하고, 검사와 저장은 set_plan_formation이 한다. */
export async function changeFormationAction(_previous: PlanActionState, formData: FormData): Promise<PlanActionState> {
  const checked = validateFormationFields(Object.fromEntries(formData));
  if (!checked.ok) return { status: "error", message: checked.error };
  const { userId, planId, formation } = checked.value;
  try {
    if (formation === null) {
      await setPlanFormation(getPool(), userId, planId, null, []);
      revalidatePath(basePath(formData));
      return { status: "ok", message: "출발 경기의 포메이션과 자리로 되돌렸습니다." };
    }
    const report = await getPlanReport(getPool(), userId, planId);
    if (!report) return { status: "error", message: "없는 계획입니다." };
    const layout = await layoutFormation(getPool(), report, formation);
    if (!layout) {
      return { status: "error", message: `${formation.name}에는 바꿔 넣은 선수를 둘 같은 역할군 자리가 없습니다. 그 교체를 먼저 되돌리세요.` };
    }
    await setPlanFormation(getPool(), userId, planId, formation.name, layout);
  } catch (error) {
    return failure(error);
  }
  revalidatePath(basePath(formData));
  return { status: "ok", message: `${formation.name}으로 바꿨습니다. 자리별 OVR이 가장 높게 배치했습니다.` };
}
