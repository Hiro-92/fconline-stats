"use client";
// 스쿼드 플래너 그라운드. 선발 카드를 누르면 추천 순위로 정렬된 교체 후보가 뜨고, 고르는 즉시 set_plan_change로 저장한다.
// 급여 한도·포지션 역할군·중복·소유자 검사는 프로시저가 하고, 거절 이유(SQLSTATE 45000 메시지)를 그대로 보여 준다.
import { useActionState, useEffect, useMemo, useState } from "react";
import { changeSlotAction, type PlanActionState } from "@/app/users/[nickname]/plans/actions";
import { PlayerFace } from "@/components/PlayerFace";
import { PITCH_SLOT_WIDTH, pitchPosition } from "@/lib/best-eleven";
import { positionName } from "@/lib/format";
import { gradeFill, gradeText } from "@/lib/grade-tone";
import type { PlanSlot, SlotOption } from "@/lib/squad-plans";

interface Base {
  nickname: string;
  userId: string;
  mode: string;
}

interface BoardState extends PlanActionState {
  slot?: number;
}

type Sort = "rank" | "ovr" | "salary";

const INITIAL: BoardState = { status: "idle", message: "" };
const SORTS: { key: Sort; label: string }[] = [
  { key: "rank", label: "추천순" },
  { key: "ovr", label: "OVR" },
  { key: "salary", label: "급여" },
];

function Hidden({ nickname, userId, mode, planId, slot }: Base & { planId: number; slot: number }) {
  return (
    <>
      <input type="hidden" name="nickname" value={nickname} />
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="position" value={slot} />
    </>
  );
}

/** 차이 표시. good이 "up"이면 양수가 좋은 값(OVR), "down"이면 음수가 좋은 값(급여)이다. */
function Diff({ value, good, digits = 0, onTurf = false }: { value: number | null; good: "up" | "down"; digits?: number; onTurf?: boolean }) {
  if (value === null || Math.abs(value) < (digits ? 0.005 : 0.5)) return null;
  const better = good === "up" ? value > 0 : value < 0;
  // 그라운드는 두 테마 모두 어두우므로 다크 테마 값으로 고정한다.
  const tone = onTurf ? (better ? "text-[#4FD18B]" : "text-[#FF6B74]") : better ? "text-up" : "text-loss";
  return (
    <span className={`tabular ${tone}`}>
      {good === "up" ? (value > 0 ? "▲" : "▼") : value > 0 ? "+" : "−"}
      {Math.abs(value).toFixed(digits)}
    </span>
  );
}

const diffOf = (after: number | null, before: number | null) => (after === null || before === null ? null : after - before);

export function SquadBoard({
  planId,
  salaryCap,
  plannedSalary,
  slots,
  options,
  colorBonus,
  ...base
}: Base & {
  planId: number;
  salaryCap: number;
  plannedSalary: number | null;
  slots: PlanSlot[];
  options: Record<number, SlotOption[]>;
  colorBonus: Record<number, number>;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState<number | null>(null);

  const [state, run, pending] = useActionState(async (previous: BoardState, formData: FormData): Promise<BoardState> => {
    const slotNo = Number(formData.get("position"));
    const slot = slots.find((item) => item.slot === slotNo);
    const label = slot ? positionName(slot.position) : "";
    const result = await changeSlotAction(previous, formData);
    if (result.status !== "ok") return { ...result, slot: slotNo, message: `${label} 교체를 DB가 거절했습니다 — ${result.message}` };
    setSelected(null);
    if (formData.get("intent") === "remove") return { ...result, slot: slotNo, message: `${label}을 원래 선수 ${slot?.current.name ?? ""}(으)로 되돌렸습니다.` };
    const incoming = options[slotNo]?.find((option) => option.spid === Number(formData.get("inSpid")));
    return {
      ...result,
      slot: slotNo,
      message: `${label} ${slot?.planned.name ?? ""} → ${incoming?.name ?? "새 선수"} 저장 · 선발 급여 ${result.total ?? "?"}/${salaryCap}`,
    };
  }, INITIAL);

  useEffect(() => {
    if (selected === null) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [selected]);

  const slot = slots.find((item) => item.slot === selected) ?? null;
  const sheetError = state.status === "error" && slot !== null && state.slot === slot.slot ? state.message : null;

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-2">
        <p
          role={state.status === "error" ? "alert" : "status"}
          className={`min-h-5 text-xs leading-5 ${state.status === "error" ? "text-loss" : state.status === "ok" ? "text-up" : "text-muted"}`}
        >
          {state.status === "idle" ? "카드를 누르면 교체 추천이 뜹니다." : state.message}
        </p>
        <section
          aria-label="계획 선발 명단"
          className="relative aspect-[2/3] overflow-hidden rounded-xl border border-line bg-turf bg-[repeating-linear-gradient(180deg,var(--color-turf)_0_10%,var(--color-turf-2)_10%_20%)] sm:aspect-[4/5] lg:aspect-square"
        >
          <div aria-hidden="true" className="absolute inset-3 rounded-sm border border-white/20" />
          <div aria-hidden="true" className="absolute left-3 right-3 top-1/2 h-px bg-white/20" />
          <div aria-hidden="true" className="absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20" />
          <div aria-hidden="true" className="absolute left-1/2 top-3 h-[13%] w-1/2 -translate-x-1/2 border-x border-b border-white/20" />
          <div aria-hidden="true" className="absolute bottom-3 left-1/2 h-[13%] w-1/2 -translate-x-1/2 border-x border-t border-white/20" />
          {slots.map((item) => (
            <PitchCard
              key={item.slot}
              slot={item}
              bonus={colorBonus[item.slot] ?? 0}
              active={item.slot === selected}
              onSelect={() => setSelected(item.slot === selected ? null : item.slot)}
            />
          ))}
        </section>
      </div>

      {slot ? (
        <>
          <button type="button" aria-label="교체 후보 닫기" onClick={() => setSelected(null)} className="fixed inset-0 z-40 bg-black/50 lg:hidden" />
          <aside
            aria-label={`${positionName(slot.position)} 교체 후보`}
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[82vh] flex-col rounded-t-xl border-t border-line-strong bg-surface shadow-2xl lg:sticky lg:top-16 lg:z-auto lg:max-h-[calc(100vh-5rem)] lg:self-start lg:rounded-xl lg:border lg:border-line lg:bg-ink lg:shadow-none"
          >
            <SlotSheet
              key={slot.slot}
              {...base}
              planId={planId}
              slot={slot}
              bonus={colorBonus[slot.slot] ?? 0}
              options={options[slot.slot] ?? []}
              room={plannedSalary === null || slot.planned.salary === null ? null : salaryCap - plannedSalary + slot.planned.salary}
              error={sheetError}
              pending={pending}
              submitted={submitted}
              onSubmit={setSubmitted}
              onClose={() => setSelected(null)}
              run={run}
            />
          </aside>
        </>
      ) : (
        <ChangeList {...base} planId={planId} slots={slots} pending={pending} run={run} onPick={setSelected} />
      )}
    </div>
  );
}

function PitchCard({ slot, bonus, active, onSelect }: { slot: PlanSlot; bonus: number; active: boolean; onSelect: () => void }) {
  const { x, y } = pitchPosition(slot.position);
  const player = slot.planned;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={active}
      aria-label={`${positionName(slot.position)} ${player.name}, OVR ${player.final ?? "정보 없음"}, 강화 +${slot.grade}, 급여 ${player.salary ?? "모름"}${bonus ? `, 팀컬러 전체 능력치 +${bonus}` : ""}${slot.changed ? `, ${slot.current.name}에서 교체됨` : ""}`}
      className={`absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-lg px-0.5 py-1 text-center transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-brand ${active ? "bg-white/15 outline-2 outline-white" : ""}`}
      style={{ left: `${x}%`, top: `${y}%`, width: `${PITCH_SLOT_WIDTH}%` }}
    >
      <span className="relative">
        <PlayerFace
          spid={player.spid}
          name={player.name}
          size={44}
          className={`size-9! bg-black/30 sm:size-11! ${slot.changed ? "border-2 border-brand" : "border-2 border-white/30"}`}
        />
        <span className="num absolute -left-3 -top-1 rounded bg-black/80 px-1 text-[13px] leading-4 text-white">{player.final ?? "-"}</span>
        <span className={`absolute -bottom-1 -right-3 rounded px-1 text-[10px] font-bold leading-4 ${gradeFill(slot.grade)}`}>+{slot.grade}</span>
        {bonus > 0 && (
          <span title={`팀컬러 전체 능력치 +${bonus}`} className="absolute -right-3 -top-1 rounded bg-[#1E5B3C] px-1 text-[10px] font-bold leading-4 text-[#9FF0C4]">
            TC+{bonus}
          </span>
        )}
      </span>
      <span className="mt-1 block w-full truncate text-[11px] font-semibold leading-4 text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.6)] sm:text-xs">
        <span className="mr-0.5 hidden text-[10px] font-bold text-brand sm:inline">{positionName(slot.position)}</span>
        {player.name}
      </span>
      <span className="tabular block w-full truncate text-[10px] leading-3.5 text-white/70">
        <span className="mr-0.5 font-bold text-brand sm:hidden">{positionName(slot.position)}</span>
        급여 {player.salary ?? "?"}
        {slot.changed && (
          <>
            {" "}
            <Diff value={diffOf(player.final, slot.current.final)} good="up" onTurf />
          </>
        )}
      </span>
    </button>
  );
}

function sortOptions(list: SlotOption[], sort: Sort): SlotOption[] {
  if (sort === "rank") return list;
  return [...list].sort((a, b) => (sort === "ovr" ? (b.ovr ?? 0) - (a.ovr ?? 0) || a.salary - b.salary : a.salary - b.salary || (b.teamOvr ?? 0) - (a.teamOvr ?? 0)));
}

/** 후보의 판단 근거: 그 자리 OVR, 팀컬러 변화(누가 잃고 얻는지), 거절될 이유 */
function Reasons({ option, current }: { option: SlotOption; current: number | null }) {
  const { lost, gained } = option.colors;
  return (
    <span className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] leading-4 text-muted">
      <span className="tabular">
        OVR {option.ovr ?? "-"} <Diff value={diffOf(option.ovr, current)} good="up" />
      </span>
      {lost.map((change) => (
        <span key={`l${change.id}`} className="text-loss">
          ▼{change.name} {change.to === 0 ? "해제" : `${change.from}→${change.to}단계`}
        </span>
      ))}
      {gained.map((change) => (
        <span key={`g${change.id}`} className="text-up">
          ▲{change.name} {change.from === 0 ? `${change.to}단계 활성` : `${change.from}→${change.to}단계`}
        </span>
      ))}
      {option.duplicate && <span className="text-loss">이미 명단에 있는 선수</span>}
      {!option.affordable && <span className="text-loss">급여 한도 초과</span>}
    </span>
  );
}

function SlotSheet({
  planId,
  slot,
  bonus,
  options,
  room,
  error,
  pending,
  submitted,
  onSubmit,
  onClose,
  run,
  ...base
}: Base & {
  planId: number;
  slot: PlanSlot;
  bonus: number;
  options: SlotOption[];
  room: number | null;
  error: string | null;
  pending: boolean;
  submitted: number | null;
  onSubmit: (spid: number) => void;
  onClose: () => void;
  run: (formData: FormData) => void;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("rank");
  const label = positionName(slot.position);
  const player = slot.planned;
  const keyword = query.trim().toLowerCase();
  const visible = useMemo(() => sortOptions(keyword ? options.filter((option) => option.label.toLowerCase().includes(keyword)) : options, sort), [keyword, options, sort]);
  const ranked = options.filter((option) => option.rank !== null).length;

  return (
    <>
      <div className="space-y-2.5 border-b border-line p-3">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-bold text-fg">
            <span className="mr-1.5 rounded bg-raised px-1.5 py-0.5 text-xs text-brand-ink">{label}</span>
            교체 추천
          </h3>
          <span className="tabular min-w-0 truncate text-xs text-faint">
            {ranked}명{room !== null && ` · 이 자리 급여 ${room}까지`}
          </span>
          <button type="button" onClick={onClose} aria-label="닫기" className="btn btn-quiet ml-auto h-8 w-8 shrink-0 px-0">
            <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4" fill="none">
              <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <PlayerFace spid={player.spid} name={player.name} size={40} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-fg">{player.name}</p>
            <p className="tabular text-xs text-muted">
              <span className={`font-bold ${gradeText(slot.grade)}`}>+{slot.grade}</span> · OVR {player.final ?? "-"} · 급여 {player.salary ?? "?"}
              {bonus > 0 && <span className="text-up"> · 팀컬러 +{bonus}</span>}
            </p>
          </div>
        </div>
        {slot.changed && (
          <form action={run} className="flex items-center gap-2 text-xs text-muted">
            <Hidden {...base} planId={planId} slot={slot.slot} />
            <span className="min-w-0 flex-1 truncate">
              원래 선수 <span className="text-fg-2">{slot.current.name}</span> · OVR {slot.current.final ?? "-"} · 급여 {slot.current.salary ?? "?"}
            </span>
            <button type="submit" name="intent" value="remove" disabled={pending} className="btn btn-secondary h-8 shrink-0">
              되돌리기
            </button>
          </form>
        )}
        {error && (
          <p role="alert" className="rounded-md border border-loss/40 bg-loss/10 px-2.5 py-2 text-xs leading-5 text-loss">
            {error}
            <span className="block text-faint">저장하지 않았습니다. 계획은 그대로입니다.</span>
          </p>
        )}
        <div className="flex items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="이름 검색"
            aria-label="교체 후보 이름 검색"
            className="input h-8 min-w-0 flex-1 px-2 text-sm"
          />
          <div role="group" aria-label="정렬" className="flex shrink-0 gap-1">
            {SORTS.map((item) => (
              <button key={item.key} type="button" aria-pressed={sort === item.key} onClick={() => setSort(item.key)} className="chip h-8 px-2 text-xs">
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_3.75rem_3rem] gap-2 border-b border-line px-3 py-1.5 text-[11px] text-muted">
        <span className="text-center">#</span>
        <span>선수 · 근거</span>
        <span className="text-right">팀 OVR</span>
        <span className="text-right">급여</span>
      </div>
      {visible.length === 0 ? (
        <p className="p-4 text-center text-sm text-muted">{options.length === 0 ? "급여·포지션 정보가 있는 같은 역할군 후보가 없습니다." : "검색과 맞는 후보가 없습니다."}</p>
      ) : (
        <form action={run} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <Hidden {...base} planId={planId} slot={slot.slot} />
          <input type="hidden" name="intent" value="set" />
          <ul className="divide-y divide-line">
            {visible.map((option) => {
              const busy = pending && submitted === option.spid;
              const top = option.rank !== null && option.rank <= 3;
              return (
                <li key={option.spid}>
                  <button
                    type="submit"
                    name="inSpid"
                    value={option.spid}
                    disabled={pending}
                    onClick={() => onSubmit(option.spid)}
                    className={`grid w-full grid-cols-[1.5rem_minmax(0,1fr)_3.75rem_3rem] items-center gap-2 px-3 py-2 text-left hover:bg-raised disabled:cursor-wait ${option.rank === null ? "opacity-60" : ""}`}
                  >
                    <span className={`num text-center text-[15px] ${top ? "text-brand-ink" : "text-faint"}`}>{option.rank ?? "–"}</span>
                    <span className="flex min-w-0 items-center gap-2">
                      <PlayerFace spid={option.spid} name={option.name} size={32} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-fg">
                          {option.name}
                          {option.season && <span className="ml-1 text-[11px] font-normal text-muted">{option.season}</span>}
                        </span>
                        {busy ? <span className="block text-[11px] leading-4 text-brand-ink">DB에 저장하는 중…</span> : <Reasons option={option} current={player.final} />}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="num block text-[17px] leading-5">
                        {option.delta === null ? "-" : Math.abs(option.delta) < 0.005 ? <span className="text-faint">0</span> : <Diff value={option.delta} good="up" digits={2} />}
                      </span>
                      <span className="tabular block text-[11px] leading-4 text-faint">{option.teamOvr?.toFixed(1) ?? ""}</span>
                    </span>
                    <span className="text-right">
                      <span className="tabular block text-sm leading-5 text-fg-2">{option.salary}</span>
                      <span className="block text-[11px] leading-4">
                        <Diff value={diffOf(option.salary, player.salary)} good="down" />
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </form>
      )}
    </>
  );
}

/** 카드를 고르지 않았을 때: 바꾼 자리 목록과 되돌리기 */
function ChangeList({
  planId,
  slots,
  pending,
  run,
  onPick,
  ...base
}: Base & { planId: number; slots: PlanSlot[]; pending: boolean; run: (formData: FormData) => void; onPick: (slot: number) => void }) {
  const changed = slots.filter((slot) => slot.changed);
  return (
    <aside aria-label="교체 내역" className="rounded-xl border border-line bg-ink p-3 lg:self-start">
      <h3 className="text-sm font-bold text-fg">
        교체 내역 <span className="tabular ml-1 text-xs font-normal text-muted">{changed.length}/{slots.length}자리</span>
      </h3>
      {changed.length === 0 ? (
        <p className="mt-2 text-sm text-muted">아직 바꾼 자리가 없습니다.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {changed.map((slot) => (
            <li key={slot.slot} className="flex items-center gap-2 py-2">
              <button type="button" onClick={() => onPick(slot.slot)} className="min-w-0 flex-1 text-left hover:text-brand-ink">
                <span className="block truncate text-sm">
                  <span className="mr-1.5 text-xs font-bold text-brand-ink">{positionName(slot.position)}</span>
                  <span className="text-faint line-through">{slot.current.name}</span>
                  <span className="mx-1 text-faint">→</span>
                  <span className="font-semibold text-fg">{slot.planned.name}</span>
                </span>
                <span className="tabular block text-[11px] text-muted">
                  OVR {slot.planned.final ?? "-"} <Diff value={diffOf(slot.planned.final, slot.current.final)} good="up" /> · 급여 {slot.planned.salary ?? "?"}{" "}
                  <Diff value={diffOf(slot.planned.salary, slot.current.salary)} good="down" />
                </span>
              </button>
              <form action={run}>
                <Hidden {...base} planId={planId} slot={slot.slot} />
                <button type="submit" name="intent" value="remove" disabled={pending} className="btn btn-secondary h-8">
                  되돌리기
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
