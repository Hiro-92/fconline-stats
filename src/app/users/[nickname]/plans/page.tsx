// 스쿼드 플래너: 최근 선발 명단을 그라운드에 놓고 자리를 바꿔 보는 보강 계획.
// 교체·되돌리기·저장·삭제는 모두 저장 프로시저를 거치고, 급여 한도·포지션·중복·소유자 검사는 DB가 한다.
import Link from "next/link";
import { Explain } from "@/components/Explain";
import { ModeTabs } from "@/components/ModeTabs";
import { CreatePlanForm, EditPlanForm, FormationPicker, Popover } from "@/components/PlanForms";
import { SquadBoard } from "@/components/SquadBoard";
import { getPool } from "@/lib/db";
import { formatKst } from "@/lib/format";
import { parseMode } from "@/lib/modes";
import { DEFAULT_SALARY_CAP } from "@/lib/recommendation";
import { findStoredUser, getPlanExtras, getPlanReport, getPlans, MAX_PLANS, type PlanColors, type PlanExtras, type PlanReport, type SlotOption } from "@/lib/squad-plans";

interface PageProps {
  params: Promise<{ nickname: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function decodeNickname(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export default async function PlansPage({ params, searchParams }: PageProps) {
  const nickname = decodeNickname((await params).nickname);
  const query = await searchParams;
  const mode = parseMode(query.mode);
  const pool = getPool();
  const user = await findStoredUser(pool, nickname);
  const userPath = `/users/${encodeURIComponent(nickname)}`;

  if (!user) {
    return (
      <div className="py-20 text-center">
        <h1 className="text-xl font-bold">{nickname}</h1>
        <p className="mt-2 text-muted">저장된 구단주가 아닙니다. 먼저 검색해 경기를 불러오세요.</p>
      </div>
    );
  }

  const plans = await getPlans(pool, user.userId, mode.matchType);
  const requested = typeof query.plan === "string" ? Number(query.plan) : NaN;
  const selectedId = plans.some((plan) => plan.planId === requested) ? requested : plans[0]?.planId;
  const report = selectedId ? await getPlanReport(pool, user.userId, selectedId) : null;
  const extras = report ? await getPlanExtras(pool, user.userId, report) : null;
  const base = { nickname: user.nickname, userId: user.userId, mode: mode.key };
  const full = plans.length >= MAX_PLANS;

  const newPlan = (
    <Popover label={`새 계획 ${plans.length}/${MAX_PLANS}`} primary={plans.length === 0}>
      {full ? (
        <p className="text-sm text-muted">계획은 모드마다 {MAX_PLANS}개까지입니다. 안 쓰는 계획을 지운 뒤 만드세요.</p>
      ) : (
        <CreatePlanForm {...base} defaultCap={DEFAULT_SALARY_CAP} modeLabel={mode.label} />
      )}
    </Popover>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold leading-7 tracking-tight md:text-2xl">
          <Link href={`${userPath}?mode=${mode.key}`} className="hover:text-brand-ink">{user.nickname}</Link>
          <span className="text-faint"> · </span>스쿼드 플래너
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <ModeTabs basePath={`${userPath}/plans`} current={mode.key} />
          <Link href={`${userPath}?mode=${mode.key}&tab=diagnosis`} className="btn btn-secondary h-9">진단으로</Link>
        </div>
      </div>

      {plans.length === 0 ? (
        <section className="panel flex flex-col items-center gap-3 py-10 text-center">
          <h2 className="text-base font-bold text-fg">{mode.label} 보강 계획이 없습니다</h2>
          <p className="max-w-md text-sm text-muted">최근 선발 명단을 그라운드에 올려 두고, 카드를 눌러 같은 포지션군 선수로 바꿔 봅니다. 바꿀 때마다 DB가 급여 한도와 포지션을 검사합니다.</p>
          <div className="w-full max-w-md">
            <CreatePlanForm {...base} defaultCap={DEFAULT_SALARY_CAP} modeLabel={mode.label} />
          </div>
        </section>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <nav aria-label="내 계획" className="scroll-row -ml-4 flex min-w-0 flex-1 gap-2 overflow-x-auto pl-4 md:ml-0 md:flex-wrap md:pl-0">
              {plans.map((plan) => (
                <Link
                  key={plan.planId}
                  prefetch={false}
                  href={`${userPath}/plans?mode=${mode.key}&plan=${plan.planId}`}
                  aria-current={plan.planId === selectedId ? "page" : undefined}
                  className="chip shrink-0 gap-1.5"
                >
                  {plan.name}
                  <span className="tabular text-[11px] font-normal text-muted">교체 {plan.changes}</span>
                </Link>
              ))}
            </nav>
            {newPlan}
          </div>

          {report && extras ? (
            <section className="panel space-y-3" aria-label={`${report.name} 계획`}>
              <div className="flex flex-wrap items-start gap-2 pr-8">
                <div className="min-w-0">
                  <h2 className="panel-title truncate">{report.name}</h2>
                  <p className="text-xs text-faint">수정 {formatKst(report.updatedAt)}</p>
                </div>
                <div className="ml-auto flex items-start gap-2">
                  <FormationPicker
                    {...base}
                    planId={report.planId}
                    current={report.formation ?? report.baseFormation}
                    base={report.baseFormation}
                    changed={report.formation !== null}
                  />
                  <Popover label="계획 설정">
                    <EditPlanForm key={report.planId} {...base} planId={report.planId} name={report.name} cap={report.salaryCap} />
                  </Popover>
                </div>
              </div>
              <Explain>
                <p className="font-semibold text-fg">팀 OVR = 선발 11명 평균 · 포지션 OVR + 강화 + 적응도 Lv.5 + 팀컬러</p>
                <p>추천순은 바꾼 뒤 팀 OVR이 높은 순서입니다(새 선수도 같은 강화로 가정).</p>
                <p>저장할 때 DB가 급여 한도·포지션·중복 선수를 검사합니다.</p>
                {(extras.colors.unknown > 0 || report.plannedKnown < report.starters) && <p>정보가 없는 선수는 계산에서 빠집니다.</p>}
              </Explain>

              <Summary report={report} colors={extras.colors} teamOvr={extras.teamOvr} />

              <SquadBoard
                key={report.planId}
                {...base}
                planId={report.planId}
                salaryCap={report.salaryCap}
                plannedSalary={report.plannedSalary}
                slots={report.slots}
                options={Object.fromEntries(extras.options) as Record<number, SlotOption[]>}
                colorBonus={Object.fromEntries(extras.colorBonus) as Record<number, number>}
              />
            </section>
          ) : (
            <p className="panel py-10 text-center text-sm text-muted">계획을 불러오지 못했습니다. 계획 목록에서 다시 고르세요.</p>
          )}
        </>
      )}
    </div>
  );
}

const TYPE_LABELS: Record<number, string> = { 11: "클럽", 12: "국가", 13: "특수" };

/** 그라운드 위 요약: 선발 급여/한도, 팀 OVR, 팀컬러(받는 선수·다음 단계 조건·잠긴 팀컬러). 변화는 기존 스쿼드 대비다. */
function Summary({ report, colors, teamOvr }: { report: PlanReport; colors: PlanColors; teamOvr: PlanExtras["teamOvr"] }) {
  const total = report.plannedSalary;
  const ratio = total === null ? 0 : Math.min(100, (total / report.salaryCap) * 100);
  const over = total !== null && total > report.salaryCap;
  const salaryDiff = total !== null && report.currentSalary !== null ? total - report.currentSalary : null;
  const ovrDiff = teamOvr.planned !== null && teamOvr.original !== null ? teamOvr.planned - teamOvr.original : null;
  const gained = new Map(colors.changes.gained.map((change) => [change.id, change]));
  const dropped = new Map(colors.changes.lost.map((change) => [change.id, change]));
  const removed = colors.changes.lost.filter((change) => change.to === 0);

  return (
    <div className="stat-strip lg:grid-cols-[1fr_1fr_2.4fr]">
      <div className="flex flex-col justify-center">
        <p className="stat-label">선발 급여</p>
        <p className="mt-1 flex items-baseline gap-1.5">
          <span className={`num text-[24px] leading-7 ${over ? "text-loss" : "text-fg"}`}>{total ?? "?"}</span>
          <span className="num text-[15px] text-faint">/ {report.salaryCap}</span>
        </p>
        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-raised" role="meter" aria-label="선발 급여 한도 사용" aria-valuemin={0} aria-valuemax={report.salaryCap} aria-valuenow={total ?? 0}>
          <div className={`h-full rounded-full ${over ? "bg-loss-fill" : ratio >= 97 ? "bg-warn" : "bg-data"}`} style={{ width: `${ratio}%` }} />
        </div>
        <p className="stat-note mt-1 tabular">
          {report.salaryLeft !== null && `${report.salaryLeft} 남음`}
          {salaryDiff !== null && salaryDiff !== 0 && (
            <span className={salaryDiff > 0 ? "text-loss" : "text-up"}> · 기존 급여 대비 {salaryDiff > 0 ? "+" : "−"}{Math.abs(salaryDiff)}</span>
          )}
          {total === null && "급여를 모르는 선수가 있습니다"}
        </p>
      </div>

      <div className="flex flex-col justify-center">
        <p className="stat-label">팀 OVR</p>
        <p className="mt-1 flex items-baseline gap-1.5">
          <span className="num text-[24px] leading-7 text-fg">{teamOvr.planned?.toFixed(1) ?? "-"}</span>
          {ovrDiff !== null && Math.abs(ovrDiff) >= 0.05 && (
            <span className={`num text-[15px] ${ovrDiff > 0 ? "text-up" : "text-loss"}`}>
              {ovrDiff > 0 ? "▲" : "▼"}
              {Math.abs(ovrDiff).toFixed(1)}
            </span>
          )}
        </p>
        <p className="stat-note mt-1 tabular">기존 스쿼드 OVR {teamOvr.original?.toFixed(1) ?? "-"}</p>
      </div>

      <div className="col-span-2 flex flex-col justify-center lg:col-span-1">
        <p className="stat-label">팀컬러</p>
        {colors.board.length === 0 && removed.length === 0 && colors.locked.length === 0 ? (
          <p className="mt-1.5 text-sm text-muted">활성 팀컬러 없음</p>
        ) : (
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {colors.board.map((color) => {
              const up = gained.get(color.id);
              const down = dropped.get(color.id);
              return (
                <li key={color.id}>
                  <details className="group/tc relative">
                    <summary
                      className={`flex cursor-pointer list-none items-center gap-1 rounded-md border px-2 py-0.5 text-[13px] hover:bg-raised [&::-webkit-details-marker]:hidden ${up ? "border-up/50 text-fg" : down ? "border-loss/50 text-fg-2" : "border-line-strong text-fg-2"}`}
                    >
                      {color.name}
                      <span className="font-semibold text-brand-ink">{color.level}단계</span>
                      <span className="tabular text-[11px] text-faint">{color.count}명</span>
                      {up && <span className="text-[11px] font-semibold text-up">▲{up.from === 0 ? "활성" : `${up.from}→${up.to}`}</span>}
                      {down && <span className="text-[11px] font-semibold text-loss">▼{down.from}→{down.to}</span>}
                    </summary>
                    <div className="absolute left-0 top-full z-30 mt-1 w-64 rounded-lg border border-line-strong bg-raised p-2.5 text-left text-xs leading-5 shadow-2xl">
                      <p className="font-semibold text-fg">
                        {TYPE_LABELS[color.type] ?? ""} {color.name} {color.level}단계 · 전체 능력치 +{color.bonus}
                      </p>
                      <p className="text-muted">{color.requiredCount}명 이상 조건 충족 ({color.count}명)</p>
                      {color.effects.length > 0 && <p className="text-faint">{color.effects.join(", ")}</p>}
                      <p className="mt-1 text-fg-2">
                        <span className="text-muted">받는 선수 </span>
                        {color.members.join(", ")}
                      </p>
                      {color.next && (
                        <p className="mt-1 text-muted">
                          {color.next.level}단계까지 {color.next.requiredCount - color.count}명 더 ({color.next.requiredCount}명)
                        </p>
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
            {removed.map((change) => (
              <li key={`lost-${change.id}`} className="rounded-md border border-loss/50 px-2 py-0.5 text-[13px] text-fg-2">
                {change.name} <span className="text-[11px] font-semibold text-loss">▼{change.from}단계→해제</span>
              </li>
            ))}
            {colors.locked.map((color) => (
              <li
                key={`locked-${color.id}`}
                title={`${color.members.join(", ")} · ${color.requiredCount}명부터 1단계`}
                className="rounded-md border border-dashed border-line-strong px-2 py-0.5 text-[13px] text-faint"
              >
                {color.name} <span className="tabular text-[11px]">미활성 {color.count}/{color.requiredCount}명</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
