"use client";
// 스쿼드 플래너의 계획 단위 폼: 새 계획 만들기, 이름·한도 저장, 계획 삭제, 포메이션 변경. 자리 교체는 SquadBoard가 한다.
// 결과 메시지는 폼 바로 아래에 보여 주고, DB가 거절한 이유(SQLSTATE 45000 메시지)는 그대로 쓴다.
import { useActionState, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { changeFormationAction, createPlanAction, editPlanAction, type PlanActionState } from "@/app/users/[nickname]/plans/actions";
import { FormationMap } from "@/components/FormationMap";
import { FORMATIONS } from "@/lib/formations";

const INITIAL: PlanActionState = { status: "idle", message: "" };
const FIELD = "input h-8 px-2";

interface Base {
  nickname: string;
  userId: string;
  mode: string;
}

function Hidden({ nickname, userId, mode }: Base) {
  return (
    <>
      <input type="hidden" name="nickname" value={nickname} />
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="mode" value={mode} />
    </>
  );
}

function Message({ state }: { state: PlanActionState }) {
  if (state.status === "idle") return null;
  return (
    <p role={state.status === "error" ? "alert" : "status"} className={`w-full text-xs leading-5 ${state.status === "error" ? "text-loss" : "text-up"}`}>
      {state.message}
    </p>
  );
}

function Fields({ name, cap }: { name?: string; cap: number }) {
  return (
    <>
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted">
        계획 이름
        <input name="name" required maxLength={40} defaultValue={name} placeholder="예: ST 보강" className={`${FIELD} w-full min-w-0`} />
      </label>
      <label className="flex w-24 flex-col gap-1 text-xs text-muted">
        선발 급여 한도
        <input name="cap" type="number" required min={1} max={999} defaultValue={cap} className={`${FIELD} w-full`} />
      </label>
    </>
  );
}

/**
 * 버튼을 누르면 아래로 떠서 열리는 작은 창. details 요소라 자바스크립트 없이도 열린다.
 * 창은 버튼의 오른쪽 끝에 맞춰 왼쪽으로 펼쳐, 화면 오른쪽에 있는 버튼에서도 사이트 밖으로 나가지 않는다.
 */
export function Popover({
  label,
  children,
  primary = false,
  wide = false,
  detailsRef,
}: {
  label: ReactNode;
  children: ReactNode;
  primary?: boolean;
  wide?: boolean;
  detailsRef?: RefObject<HTMLDetailsElement | null>;
}) {
  const ownRef = useRef<HTMLDetailsElement>(null);
  const ref = detailsRef ?? ownRef;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 열린 창은 바깥을 누르거나 Esc를 누르면 닫고, 마우스가 창을 벗어나면 잠시 뒤 닫는다.
  // 마우스가 다시 올라오거나 창 안의 입력칸에 입력 중(포커스)이면 닫지 않는다.
  useEffect(() => {
    const details = ref.current;
    if (!details) return;
    const cancel = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    const typing = () => {
      const active = document.activeElement;
      return active instanceof HTMLElement && details.contains(active) && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT");
    };
    const closeLater = () => {
      cancel();
      timer.current = setTimeout(() => {
        if (!details.matches(":hover") && !typing()) details.open = false;
      }, 700);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (details.open && !details.contains(event.target as Node)) details.open = false;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && details.open) details.open = false;
    };
    const onFocusOut = () => {
      // 입력칸에서 포커스가 빠졌는데 마우스도 창 밖이면 닫는다.
      if (details.open) closeLater();
    };
    details.addEventListener("mouseleave", closeLater);
    details.addEventListener("mouseenter", cancel);
    details.addEventListener("focusout", onFocusOut);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      cancel();
      details.removeEventListener("mouseleave", closeLater);
      details.removeEventListener("mouseenter", cancel);
      details.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [ref]);

  return (
    <details ref={ref} className="group/pop relative shrink-0">
      <summary className={`btn ${primary ? "btn-primary" : "btn-secondary"} h-8 cursor-pointer list-none gap-1.5 [&::-webkit-details-marker]:hidden`}>
        {label}
        <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5 transition-transform group-open/pop:rotate-180" fill="none">
          <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div
        className={`absolute right-0 top-full z-30 mt-1.5 rounded-lg border border-line-strong bg-raised p-3 shadow-2xl ${wide ? "w-[min(26rem,calc(100vw-2rem))]" : "w-[min(22rem,calc(100vw-2rem))]"}`}
      >
        {children}
      </div>
    </details>
  );
}

export function CreatePlanForm({ defaultCap, modeLabel, ...base }: Base & { defaultCap: number; modeLabel: string }) {
  const [state, action, pending] = useActionState(createPlanAction, INITIAL);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2 text-left" aria-label="새 보강 계획">
      <Hidden {...base} />
      <Fields cap={defaultCap} />
      <button type="submit" disabled={pending} className="btn btn-primary h-8">
        {pending ? "만드는 중…" : "만들기"}
      </button>
      <p className="w-full text-[11px] leading-4 text-faint">최근 {modeLabel} 선발 명단에서 시작합니다.</p>
      <Message state={state} />
    </form>
  );
}

export function EditPlanForm({ planId, name, cap, ...base }: Base & { planId: number; name: string; cap: number }) {
  const [state, action, pending] = useActionState(editPlanAction, INITIAL);
  // 브라우저 확인창(window.confirm)은 앱 내장 브라우저 등에서 막히거나 자동 취소되어 삭제가 안 될 수 있어, 화면 안에서 한 번 더 누르게 한다.
  const [confirming, setConfirming] = useState(false);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2" aria-label="계획 설정">
      <Hidden {...base} />
      <input type="hidden" name="planId" value={planId} />
      <Fields name={name} cap={cap} />
      <div className="flex w-full items-center gap-2">
        <button type="submit" name="intent" value="update" disabled={pending} className="btn btn-primary h-8">
          저장
        </button>
        {confirming ? (
          <span className="ml-auto flex items-center gap-1.5">
            <span className="text-xs text-loss">교체 내역까지 지웁니다</span>
            <button type="button" onClick={() => setConfirming(false)} className="btn btn-quiet h-8">
              취소
            </button>
            <button type="submit" name="intent" value="delete" formNoValidate disabled={pending} className="btn h-8 bg-loss-fill text-white hover:opacity-90">
              {pending ? "지우는 중…" : "삭제"}
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="btn btn-quiet ml-auto h-8 text-loss">
            계획 삭제
          </button>
        )}
      </div>
      <Message state={state} />
    </form>
  );
}

/** 포메이션 고르기. 고르면 자리별 OVR이 가장 높은 배치로 옮기고 set_plan_formation으로 저장한다. */
export function FormationPicker({ planId, current, base: baseFormation, changed, ...base }: Base & { planId: number; current: string | null; base: string | null; changed: boolean }) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [state, action, pending] = useActionState(async (previous: PlanActionState, formData: FormData) => {
    const result = await changeFormationAction(previous, formData);
    if (result.status === "ok" && detailsRef.current) detailsRef.current.open = false;
    return result;
  }, INITIAL);
  return (
    <div className="flex flex-col items-end gap-1">
      <Popover label={<span className="num text-[15px]">{current ?? "포메이션"}</span>} wide detailsRef={detailsRef}>
        <form action={action} aria-label="포메이션 변경" className="space-y-2">
          <Hidden {...base} />
          <input type="hidden" name="planId" value={planId} />
          <p className="text-xs text-muted">OVR이 가장 높아지게 자동 배치합니다.</p>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {FORMATIONS.map((formation) => (
              <button
                key={formation.name}
                type="submit"
                name="formation"
                value={formation.name}
                disabled={pending}
                aria-pressed={formation.name === current}
                className="flex flex-col items-center gap-1 rounded-md border border-line-strong p-1.5 text-xs font-semibold text-fg-2 hover:bg-surface aria-pressed:border-brand-ink aria-pressed:bg-brand-tint aria-pressed:text-fg disabled:cursor-wait"
              >
                <FormationMap formation={formation.name} width={34} />
                <span className="num text-[13px]">{formation.name}</span>
              </button>
            ))}
          </div>
          {changed && (
            <button type="submit" name="formation" value="" disabled={pending} className="btn btn-quiet h-8 w-full text-xs">
              출발 경기 배치로 되돌리기{baseFormation ? ` (${baseFormation})` : ""}
            </button>
          )}
          <Message state={state} />
        </form>
      </Popover>
      {state.status === "ok" && <p role="status" className="text-xs text-up">{state.message}</p>}
    </div>
  );
}
