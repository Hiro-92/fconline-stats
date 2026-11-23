import type { GoalPeriod } from "@/lib/analytics";
import {
  comparable,
  formatConceded,
  GROUP_LABELS,
  MIN_CONCEDED_BASE,
  MIN_CONCEDED_GAMES,
  TACTIC_AREA_LABELS,
  type ConcededFinding,
  type ConcededProfile,
  type TacticAdvice,
} from "@/lib/conceded";
import type { ShotZone } from "@/lib/official";
import { MoreList } from "./Disclosure";
import { Explain, Section } from "./Explain";

const ZONE_LABELS: Record<ShotZone["zone"], string> = { box_center: "골문 앞", box_wide: "박스 안 측면", outside: "박스 밖" };
const PERIOD_LABELS = ["0~15분", "15~30분", "30~45분", "45~60분", "60~75분", "75~90분", "90분 이후"];

function percentOf(part: number, total: number): string {
  return total === 0 ? "-" : `${((100 * part) / total).toFixed(1)}%`;
}

function NotEnough({ profile }: { profile: ConcededProfile }) {
  return (
    <p className="well p-3.5 text-sm text-muted">
      상세 기록이 있는 내 경기가 {MIN_CONCEDED_GAMES}경기, 비교할 경기가 {MIN_CONCEDED_BASE}경기 이상 쌓이면 진단합니다. 지금은 내 경기 {profile.mine?.games ?? 0}경기, 비교 경기 {profile.base?.games ?? 0}경기입니다.
    </p>
  );
}

interface DiagnosisProps {
  profile: ConcededProfile;
  findings: ConcededFinding[];
  periods: GoalPeriod[];
  zones: ShotZone[];
  scope: string;
}

/** 진단 탭의 첫 패널. 어디서·언제·어떻게 실점하는지를 기준값과 비교한다. */
export function ConcededDiagnosis({ profile, findings, periods, zones, scope }: DiagnosisProps) {
  const ok = comparable(profile);
  const worse = findings.filter((row) => row.worse);
  const unjudged = findings.filter((row) => !row.judged).map((row) => row.label);
  const zoneConceded = zones.reduce((sum, zone) => sum + zone.conceded, 0);
  const zoneAllowed = zones.reduce((sum, zone) => sum + zone.concededShots, 0);
  const topZone = zoneConceded > 0 ? zones.reduce((best, zone) => (zone.conceded > best.conceded ? zone : best), zones[0]) : null;
  const periodConceded = periods.reduce((sum, row) => sum + row.conceded, 0);
  const topPeriod = periodConceded > 0 ? periods.reduce((best, row) => (row.conceded > best.conceded ? row : best), periods[0]) : null;
  const mine = profile.mine?.means.conceded ?? null;
  const base = profile.base?.means.conceded ?? null;

  return (
    <section className="panel space-y-3">
      <h2 className="panel-title">어디서 · 언제 · 어떻게 실점하나</h2>

      {!ok ? (
        <NotEnough profile={profile} />
      ) : (
        <>
          <dl className="stat-strip stat-center md:grid-cols-3">
            <div>
              <dt className="stat-label">경기당 실점 (나 : 기준)</dt>
              <dd className="num mt-1.5 text-[24px] text-fg">
                <span className={mine !== null && base !== null && mine > base ? "text-loss" : ""}>{mine === null ? "-" : mine.toFixed(2)}</span>
                <span className="text-faint"> : </span>
                {base === null ? "-" : base.toFixed(2)}
              </dd>
              <dd className="stat-note">{profile.mine!.games}경기</dd>
            </div>
            <div>
              <dt className="stat-label">가장 많이 실점한 위치</dt>
              <dd className="mt-1.5 text-[18px] font-bold text-fg">{topZone ? ZONE_LABELS[topZone.zone] : "-"}</dd>
              <dd className="stat-note">{topZone ? `좌표가 있는 실점 ${zoneConceded}골의 ${percentOf(topZone.conceded, zoneConceded)}` : "좌표가 있는 실점이 없습니다"}</dd>
            </div>
            <div className="col-span-2 md:col-span-1">
              <dt className="stat-label">가장 많이 실점한 시간</dt>
              <dd className="mt-1.5 text-[18px] font-bold text-fg">{topPeriod ? PERIOD_LABELS[topPeriod.period] : "-"}</dd>
              <dd className="stat-note">{topPeriod ? `수집한 실점 ${periodConceded}골의 ${percentOf(topPeriod.conceded, periodConceded)}` : "시각이 있는 실점이 없습니다"}</dd>
            </div>
          </dl>

          {worse.length === 0 ? (
            <p className="text-sm text-fg-2">{scope} 기준보다 뚜렷이 나쁜 실점 지표가 없습니다.</p>
          ) : (
            <MoreList
              className="divide-y divide-line"
              initial={3}
              unit="개 지표"
              items={worse.map((row) => (
                <li key={row.key} className="flex items-baseline gap-3 py-2 text-sm first:pt-0">
                  <span className="w-10 shrink-0 text-xs font-semibold text-muted">{GROUP_LABELS[row.group]}</span>
                  <span className="min-w-0 flex-1 font-semibold text-fg">{row.label}</span>
                  <span className="tabular shrink-0 text-fg-2">
                    <span className="font-semibold text-loss">{formatConceded(row.mine)}</span>
                    <span className="text-faint"> · 기준 </span>
                    {formatConceded(row.base)}
                  </span>
                </li>
              ))}
            />
          )}

          <Section title="위치 · 시간대 · 전체 지표 보기">
            <div className="space-y-4">
              {zoneAllowed > 0 && (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th scope="col" className="py-1 font-normal">허용 위치</th>
                      <th scope="col" className="py-1 pl-3 text-right font-normal">허용 슈팅</th>
                      <th scope="col" className="py-1 pl-3 text-right font-normal">실점</th>
                      <th scope="col" className="py-1 pl-3 text-right font-normal">실점률</th>
                    </tr>
                  </thead>
                  <tbody>
                    {zones.map((zone) => (
                      <tr key={zone.zone} className="border-t border-line">
                        <td className="py-1.5">{ZONE_LABELS[zone.zone]}</td>
                        <td className="py-1.5 pl-3 text-right">{zone.concededShots}<span className="hidden sm:inline"> ({percentOf(zone.concededShots, zoneAllowed)})</span></td>
                        <td className="py-1.5 pl-3 text-right">{zone.conceded}</td>
                        <td className="py-1.5 pl-3 text-right">{percentOf(zone.conceded, zone.concededShots)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {periodConceded > 0 && (
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th scope="col" className="py-1 text-left font-normal">시간</th>
                      {periods.map((row) => <th key={row.period} scope="col" className="py-1 text-right font-normal">{PERIOD_LABELS[row.period].replace("분", "").replace(" 이후", "+")}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t border-line">
                      <th scope="row" className="py-1 text-left font-normal text-muted">득점</th>
                      {periods.map((row) => <td key={row.period} className="py-1 text-right">{row.scored}</td>)}
                    </tr>
                    <tr className="border-t border-line">
                      <th scope="row" className="py-1 text-left font-normal text-muted">실점</th>
                      {periods.map((row) => <td key={row.period} className={`py-1 text-right ${row.period === topPeriod?.period ? "font-bold text-loss" : ""}`}>{row.conceded}</td>)}
                    </tr>
                  </tbody>
                </table>
              )}

              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted">
                  <tr>
                    <th scope="col" className="py-1 font-normal">지표 (경기당)</th>
                    <th scope="col" className="py-1 pl-3 text-right font-normal">나</th>
                    <th scope="col" className="py-1 pl-3 text-right font-normal">기준</th>
                    <th scope="col" className="py-1 pl-3 text-right font-normal">판정</th>
                  </tr>
                </thead>
                <tbody>
                  {findings.map((row) => (
                    <tr key={row.key} className="border-t border-line">
                      <td className="py-1.5">{row.label}</td>
                      <td className="py-1.5 pl-3 text-right font-semibold">{formatConceded(row.mine)}</td>
                      <td className="py-1.5 pl-3 text-right text-fg-2">{formatConceded(row.base)}</td>
                      <td className={`py-1.5 pl-3 text-right text-xs ${row.worse ? "font-semibold text-loss" : row.judged ? "" : "text-muted"}`}>{row.worse ? "나쁨" : row.judged ? "-" : "판정 제외"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        </>
      )}

      <Explain>
        <p>상세 기록이 있는 내 경기에서 상대가 만든 슈팅·실점을 {scope} 다른 팀의 같은 값과 비교합니다. 내가 뛴 경기는 기준에서 뺍니다. 몰수 경기는 뺍니다. 상대 전력은 보정하지 않습니다. 수집한 경기에서 상대와의 추정 전력 차·등급 차는 실점과 관계가 거의 없었습니다(상관 0.02 이하, 감독모드 0.11). 보정해도 경기당 실점이 0.1골도 바뀌지 않습니다.</p>
        <p>차이가 표준오차의 2.5배 이상이면서 크기도 충분히 나쁜 지표만 &apos;나쁨&apos;으로 판정하고 나쁜 정도 순으로 보여 줍니다. 크기 기준은 비율(%) 지표는 기준보다 5%p 이상, 경기당 지표는 기준보다 20% 이상입니다. 경기마다 변동이 작은 지표에서 의미 없는 작은 차이가 걸리지 않게 하기 위해서입니다. 유효 슈팅 대비 실점은 슈팅 하나를 한 번의 시행으로 보고 판정합니다. {unjudged.length > 0 && `${unjudged.join(", ")}은 값만 보여 주고 판정하지 않습니다. 같은 구단주의 경기를 둘로 나눠 보니 두 절반의 결과가 서로 맞지 않거나, 구단주 사이의 차이가 경기마다의 변동에 묻혀(30경기 기준 신뢰도 0에 가까움) 지금 경기 수로는 우연과 구분되지 않기 때문입니다. 권유의 근거로도 쓰지 않습니다.`}</p>
        <p>위치는 슈팅 좌표로 나눕니다. 골문 앞은 박스 안에서 경기장 폭 가운데 20%입니다. 75분 이후 실점에는 추가 시간이 들어갑니다. 자책골은 시각과 좌표가 없어 위치·시간 표에서 빠집니다. 경기당 실점과 판정은 상세 기록이 있는 경기, 위치는 좌표가 있는 슈팅, 시간은 수집한 모든 경기의 실점 시각으로 세어 합계가 서로 다를 수 있습니다.</p>
      </Explain>
    </section>
  );
}

interface TacticProps {
  profile: ConcededProfile;
  advice: TacticAdvice[];
  aiControlled: boolean;
}

/** 분석 탭의 전술 권유. 진단에서 뚜렷이 나쁜 지표에만 규칙을 적용한다. */
export function TacticPanel({ profile, advice, aiControlled }: TacticProps) {
  return (
    <section className="panel space-y-3">
      <h2 className="panel-title">전술 권유</h2>
      {!comparable(profile) ? (
        <NotEnough profile={profile} />
      ) : advice.length === 0 ? (
        <p className="py-2 text-sm text-fg-2">진단에서 뚜렷이 나쁜 실점 지표가 없어 전술을 바꿀 근거가 없습니다. 지금 전술을 유지하세요.</p>
      ) : (
        <MoreList
          className="divide-y divide-line"
          initial={3}
          unit="개 권유"
          items={advice.map((row) => (
            <li key={`${row.area}-${row.menu}-${row.target ?? ""}`} className="py-2.5 text-sm first:pt-0">
              <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="text-xs font-semibold text-muted">{TACTIC_AREA_LABELS[row.area]}</span>
                <span className="font-semibold text-fg">{row.target ? `${row.target} · ${row.menu}` : row.menu}</span>
                <span className="text-faint" aria-hidden="true">→</span>
                <span className="font-bold text-brand-ink">{row.change}</span>
              </p>
              <p className="mt-0.5 text-xs text-muted">{row.why}</p>
            </li>
          ))}
        />
      )}
      <Explain>
        <p>진단에서 &apos;나쁨&apos;으로 나온 지표마다 정해 둔 규칙으로 전술 변경 후보를 냅니다. 규칙은 게임 지식에 따른 기준이고, 경기 기록과 전술 사이의 인과를 검증한 값이 아닙니다. 지표와 실점이 함께 나타났다는 상관관계일 뿐입니다.</p>
        <p>넥슨 Open API는 경기에 쓴 전술 값을 주지 않아 지금 설정을 모릅니다. 그래서 &apos;몇 단계로&apos;가 아니라 바꿀 방향만 권합니다. 이미 그렇게 쓰고 있다면 넘어가세요. 같은 메뉴를 다르게 바꾸라는 규칙이 겹치면 근거가 더 뚜렷한 쪽만 남깁니다.</p>
        <p>메뉴 이름은 팀 전술(수비 스타일·수비 폭·깊이·빌드업 플레이·찬스 메이킹·공격 폭·박스 안 침투 인원)과 개인 전술(공격 시·수비 시)을 따릅니다.{aiControlled && " 감독모드는 AI가 경기를 진행하므로 전술 설정이 직접 조작보다 결과에 크게 작용합니다."}</p>
        {aiControlled && (
          <p>감독모드는 진단 탭의 플레이 스타일에서 &apos;승률 낮은 쪽&apos;으로 나온 지표에 맞춰 빌드업 플레이(빠른 빌드업)와 찬스 메이킹(앞 공간 침투)도 권합니다. 수집한 감독모드 경기에서는 점유율이 높을수록 승률이 낮았으므로, 상대 점유율이 높아도 &apos;볼 점유&apos;는 권하지 않습니다.</p>
        )}
      </Explain>
    </section>
  );
}
