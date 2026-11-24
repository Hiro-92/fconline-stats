import Link from "next/link";
import { gradeText } from "@/lib/grade-tone";
import { MoreList, MoreRows } from "./Disclosure";
import { PlayerFace } from "./PlayerFace";
import { Explain, Section } from "./Explain";
import { formatBp, positionName } from "@/lib/format";
import { decisivePowerGap, MIN_GAP_GAMES, POWER_EDGE, powerDecides, strongerWinShare, summarizeLosses, type Baselines, type MatchRow, type PowerGapBucket } from "@/lib/loss-factors";
import type { ControllerRecord, PositionMistake, ShotZone, StreakRecord } from "@/lib/official";
import { ovrAt, STYLE_LABELS, type ActiveColor, type LineupCard, type Recommendation, type RecommendOutput, type StyleKey } from "@/lib/recommendation";
import { CLEAR_MISTAKE_Z, MISTAKE_DIRECTION } from "@/lib/position-mistakes";
import { CONFIDENCE_LABELS, MIN_STATS_APPS, MIN_STATS_USERS, type RecruitExplanation } from "@/lib/recruit-explain";

interface SlotPlan {
  slot: LineupCard;
  reason: string;
  /** 진단 약점을 메울 능력치 묶음 이름. 예: 제공권 */
  focus: string | null;
  output: RecommendOutput;
  /** 후보 spid → 추천 이유·예상되는 변화·감수할 점 */
  explanations: Record<number, RecruitExplanation>;
}

interface Props {
  nickname: string;
  rows: MatchRow[];
  baselines: Baselines & { gaps: PowerGapBucket[] };
  mistakes: PositionMistake[];
  mistakeScope: string;
  lineup: LineupCard[];
  plans: SlotPlan[];
  colors: ActiveColor[];
  styles: { key: StyleKey; ratio: number }[];
  styleGames: number;
  salaryCap: number;
  /** 폼을 보낸 뒤 같은 화면으로 돌아오기 위한 값 */
  mode: string;
  modeLabel: string;
  /** 선수별 기록을 아직 재수집하지 않은 경기 수 */
  pendingGames: number;
  keepColor: boolean;
  usedCards: Set<number>;
  shotZones: ShotZone[];
  streaks: StreakRecord[];
  controllers: ControllerRecord[];
}

const MIN_LOSSES = 3;

/**
 * part="main"은 진단 탭에 펼쳐 둘 핵심(패인·미스), "more"는 접어 둘 부가 진단(전력 차이·경기 패턴),
 * "recruit"는 분석 탭의 영입 권유다.
 */
export function OfficialDiagnosis({ part = "main", ...props }: Props & { part?: "main" | "more" | "recruit" }) {
  if (part === "recruit") return <Recommendations {...props} />;
  if (part === "more") {
    return (
      <>
        <PowerSection rows={props.rows} baselines={props.baselines} />
        <PlayPatterns zones={props.shotZones} streaks={props.streaks} controllers={props.controllers} modeLabel={props.modeLabel} />
      </>
    );
  }
  return (
    <div className="space-y-4">
      {props.pendingGames > 0 && (
        <p role="status" className="notice-warn">
          이 구단주의 {props.modeLabel} {props.pendingGames}경기는 선수별 기록을 아직 재수집하지 않아 아래 진단에서 빠집니다.
        </p>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <LossSummary rows={props.rows} baselines={props.baselines} />
        <MistakeTable mistakes={props.mistakes} scope={props.mistakeScope} mode={props.mode} modeLabel={props.modeLabel} />
      </div>
    </div>
  );
}

const ZONE_LABELS: Record<ShotZone["zone"], string> = { box_center: "골문 앞", box_wide: "박스 안 측면", outside: "박스 밖" };
const CONTROLLER_LABELS: Record<string, string> = { keyboard: "키보드", gamepad: "패드" };
const MIN_ZONE_SHOTS = 20;
const MIN_STREAK_GAMES = 5;

/** 받침 유무에 따라 목적격 조사(을/를)를 붙인다. 한글이 아니면 "을(를)"로 둔다. */
function withObject(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${word}을(를)`;
  return `${word}${code % 28 === 0 ? "를" : "을"}`;
}

function percentOf(part: number, total: number): string {
  return total === 0 ? "-" : `${((100 * part) / total).toFixed(1)}%`;
}

function PlayPatterns({ zones, streaks, controllers, modeLabel }: { zones: ShotZone[]; streaks: StreakRecord[]; controllers: ControllerRecord[]; modeLabel: string }) {
  const totalShots = zones.reduce((sum, zone) => sum + zone.shots, 0);
  const myController = controllers.find((row) => row.myGames > 0 && row.myGames === Math.max(...controllers.map((other) => other.myGames)));

  return (
    <section className="panel space-y-3">
      <h2 className="panel-title">내 경기 패턴</h2>

      <div>
        <h3 className="mb-1.5 text-sm font-semibold text-fg">어디서 슈팅하나</h3>
        {totalShots < MIN_ZONE_SHOTS ? (
          <p className="text-sm text-muted">슈팅 기록이 {MIN_ZONE_SHOTS}개 이상 쌓이면 보여 줍니다. 지금 {totalShots}개입니다.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th scope="col" className="py-1 font-normal">위치</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">내 슈팅</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">득점</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">득점률</th>
              </tr>
            </thead>
            <tbody>
              {zones.map((zone) => (
                <tr key={zone.zone} className="border-t border-line">
                  <td className="py-1.5">{ZONE_LABELS[zone.zone]}</td>
                  <td className="py-1.5 pl-3 text-right">{zone.shots}<span className="hidden sm:inline"> ({percentOf(zone.shots, totalShots)})</span></td>
                  <td className="py-1.5 pl-3 text-right">{zone.goals}</td>
                  <td className="py-1.5 pl-3 text-right">{percentOf(zone.goals, zone.shots)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div>
        <h3 className="mb-1.5 text-sm font-semibold text-fg">연패 뒤에 더 지나</h3>
        {streaks.every((row) => row.games < MIN_STREAK_GAMES) ? (
          <p className="text-sm text-muted">구간별 {MIN_STREAK_GAMES}경기 이상이 쌓이면 보여 줍니다.</p>
        ) : (
          <ul className="stat-strip stat-center text-sm md:grid-cols-3">
            {streaks.map((row) => (
              <li key={row.lossesBefore} className={row.games < MIN_STREAK_GAMES ? "text-muted" : ""}>
                <p className="text-xs text-muted">{row.lossesBefore === 0 ? "직전에 지지 않았을 때" : row.lossesBefore === 1 ? "1패 직후" : "2연패 이상 직후"}</p>
                <p className="mt-1 font-semibold">승률 {percentOf(row.wins, row.games)}</p>
                <p className="text-xs text-muted">{row.games}경기{row.games < MIN_STREAK_GAMES ? ", 표본 부족" : ""}</p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1 text-xs text-muted">2시간 넘게 쉬면 연패를 이어서 세지 않습니다.</p>
      </div>


      {myController && (
        <div>
          <h3 className="mb-1.5 text-sm font-semibold text-fg">조작 방식</h3>
          <p className="text-sm text-fg-2">
            주로 {withObject(CONTROLLER_LABELS[myController.controller] ?? myController.controller)} 씁니다({myController.myGames}경기). 수집한 {modeLabel}에서 이 방식은 다른 방식 상대로{" "}
            {myController.games >= 30 ? `승률 ${percentOf(myController.wins, myController.games)}, 패율 ${percentOf(myController.losses, myController.games)}(${myController.games}경기)입니다.` : `${myController.games}경기뿐이라 아직 비교하지 않습니다.`}
          </p>
        </div>
      )}
    </section>
  );
}

function LossSummary({ rows, baselines }: { rows: MatchRow[]; baselines: Baselines }) {
  const summary = summarizeLosses(rows, baselines);

  return (
    <section className="panel">
      <h2 className="panel-title mb-3">왜 지고 있나</h2>
      {summary.losses === 0 ? (
        <p className="py-4 text-center text-sm text-muted">선수별 기록이 있는 패배가 없습니다.</p>
      ) : baselines.games < 30 ? (
        <p className="py-4 text-center text-sm text-muted">판정 기준이 되는 경기가 {baselines.games}경기뿐입니다. 30경기 이상 재수집되면 판정합니다.</p>
      ) : (
        <>
          {summary.losses < MIN_LOSSES && <p className="mb-2 text-sm text-fg-2">패배가 {summary.losses}경기뿐이라 반복되는 패인으로 보기는 이릅니다.</p>}
          {summary.factors.length > 0 && (
            <ul className="stat-strip stat-center mb-2">
              {summary.factors.map((factor) => (
                <li key={factor.key}>
                  <p className="stat-label">{factor.label}</p>
                  <p className="mt-1.5 text-sm text-muted"><span className="num text-[21px] text-loss">{factor.count}</span>회 / {summary.losses}패</p>
                </li>
              ))}
            </ul>
          )}
          <Explain className="mt-2">
            <p>패배마다 두 팀의 차이를 같은 모드 전체 경기의 평소 차이와 비교해, 크게 벌어진 항목만 패인 후보로 냅니다. 상대 전력 우위는 전력 차가 실제로 승패를 갈랐던 구간에서만 냅니다. 원인을 단정하지는 않습니다.</p>
          </Explain>
        </>
      )}
    </section>
  );
}

function shareText(gap: PowerGapBucket): string {
  const share = strongerWinShare(gap);
  return share === null ? "-" : `${(100 * share).toFixed(0)}%`;
}

function average(values: number[]): number | null {
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function PowerSection({ rows, baselines }: { rows: MatchRow[]; baselines: Baselines & { gaps: PowerGapBucket[] } }) {
  const compared = rows.filter((row) => row.power !== null && row.oppPower !== null);
  const myPower = average(compared.map((row) => row.power!));
  const oppPower = average(compared.map((row) => row.oppPower!));
  const valued = rows.filter((row) => row.squadValue !== null && row.oppSquadValue !== null);
  // +10 시세로 친 선수는 팀마다 다르다. 한쪽이 더 많으면 그쪽 가치가 더 낮게 나와 비교가 기운다.
  const myFloored = average(valued.map((row) => row.valueFloored ?? 0)) ?? 0;
  const oppFloored = average(valued.map((row) => row.oppValueFloored ?? 0)) ?? 0;
  const outmatched = rows.filter((row) => row.result === "LOSE" && decisivePowerGap(row, baselines.gaps)).length;
  const gaps = baselines.gaps.filter((gap) => gap.games > 0);
  const decidingGaps = gaps.filter(powerDecides);

  return (
    <section className="panel">
      <h2 className="panel-title mb-3">전력 차이로 진 경기인가</h2>
      {compared.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">양 팀 선수 정보가 모두 있는 경기가 아직 없습니다.</p>
      ) : (
        <>
          <dl className="stat-strip stat-center md:grid-cols-3">
            <div>
              <dt className="text-xs text-muted">평균 추정 전력 (나 : 상대)</dt>
              <dd className="num mt-2 whitespace-nowrap text-xl text-fg md:text-[22px]">{myPower!.toFixed(1)} : {oppPower!.toFixed(1)}</dd>
              <dd className="text-xs text-muted">{compared.length}경기</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">전력 차로 갈렸을 만한 패배</dt>
              <dd className="num mt-2 text-xl text-fg md:text-[22px]">{outmatched}경기</dd>
              <dd className="text-xs text-muted">전체 패배 {rows.filter((row) => row.result === "LOSE").length}경기 중</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">평균 선발 가치 (나 : 상대, 하한)</dt>
              {valued.length === 0 ? (
                <dd className="mt-2 text-sm text-fg-2">시세를 아는 경기가 없습니다</dd>
              ) : (
                <>
                  <dd className="num mt-2 whitespace-nowrap text-xl text-fg md:text-[22px]">{formatBp(average(valued.map((row) => row.squadValue!))!)} : {formatBp(average(valued.map((row) => row.oppSquadValue!))!)}</dd>
                  <dd className="text-xs text-muted">{valued.length}경기, 선발 11명 시세 합계</dd>
                  {(myFloored > 0 || oppFloored > 0) && (
                    <dd className="text-xs text-muted">+10 시세로 친 선수 경기당 {myFloored.toFixed(1)}명 : {oppFloored.toFixed(1)}명</dd>
                  )}
                </>
              )}
            </div>
          </dl>
          {gaps.some((gap) => gap.games >= MIN_GAP_GAMES) && (
            <Section title="전력 차이가 승패를 얼마나 가르나 (이 모드 전체 경기)" className="mt-3">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted">
                  <tr>
                    <th scope="col" className="py-1 font-normal">전력 차이</th>
                    <th scope="col" className="py-1 pl-3 text-right font-normal">경기</th>
                    <th scope="col" className="py-1 pl-3 text-right font-normal">높은 팀 승률</th>
                    <th scope="col" className="py-1 pl-3 text-right font-normal">높은 팀 패율</th>
                    <th scope="col" className="py-1 pl-3 text-right font-normal">무승부 뺀 높은 팀 승</th>
                  </tr>
                </thead>
                <tbody>
                  {gaps.map((gap) => (
                    <tr key={gap.label} className={`border-t border-line ${gap.games < MIN_GAP_GAMES ? "text-muted" : ""}`}>
                      <td className="py-1.5">{gap.label}</td>
                      <td className="py-1.5 pl-3 text-right">{gap.games}</td>
                      <td className="py-1.5 pl-3 text-right">{((100 * gap.wins) / gap.games).toFixed(1)}%</td>
                      <td className="py-1.5 pl-3 text-right">{((100 * gap.losses) / gap.games).toFixed(1)}%</td>
                      <td className={`py-1.5 pl-3 text-right ${powerDecides(gap) ? "font-semibold text-fg" : ""}`}>{shareText(gap)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-xs text-muted">
                흐리게 표시한 구간은 {MIN_GAP_GAMES}경기 미만입니다.{" "}
                {decidingGaps.length === 0
                  ? "이 모드에서는 전력 차가 승패를 가른 구간이 아직 없어 '상대 전력 우위'를 패인으로 내지 않습니다."
                  : `전력 차 ${decidingGaps.map((gap) => gap.label).join(", ")} 구간에서만 '상대 전력 우위'를 패인으로 냅니다.`}
              </p>
            </Section>
          )}
          <Explain className="mt-2">
            <p>&apos;상대 전력 우위&apos;는 상대가 더 강했고, 그 전력 차 구간에서 무승부를 뺀 경기의 {Math.round(POWER_EDGE * 100)}% 이상을 강한 팀이 이겼을 때({MIN_GAP_GAMES}경기 이상)만 패인으로 냅니다. 강한 팀이 조금 더 이기는 정도로는 패인으로 보지 않습니다. 구간별 실제 승률은 위 표에 있습니다. 데이터가 쌓여 구간 승률이 바뀌면 기준도 따라 바뀝니다.</p>
            <p>추정 전력은 선발 11명의 뛴 자리 OVR + 강화 보너스 + 적응도 보너스의 평균입니다. 적응도는 인게임 스쿼드 메이커처럼 양 팀 모두 Lv.5(+4)로 둡니다. 집중훈련과 팀컬러는 넣지 않습니다. 선발 가치는 선발 11명의 시세 합계이며, 등록 선수 50명을 합한 인게임 구단가치와 다릅니다. 인벤 시세는 +10까지만 있어 +11 이상 선수는 같은 카드의 +10 시세로 계산하므로 실제 가치보다 낮은 하한입니다. +10 시세로 친 선수가 더 많은 팀일수록 더 낮게 나오므로, 두 팀의 그 수가 다르면 선발 가치 비교는 그만큼 기울어 있습니다.</p>
            {valued.length === 0 && <p>선발 11명의 최근 시세를 모두 아는 경기가 없습니다. 90일이 넘은 시세는 쓰지 않고, +11 이상 선수는 같은 카드의 +10 시세도 없으면 계산할 수 없습니다.</p>}
          </Explain>
        </>
      )}
    </section>
  );
}

function MistakeTable({ mistakes, scope, mode, modeLabel }: { mistakes: PositionMistake[]; scope: string; mode: string; modeLabel: string }) {
  const direction = MISTAKE_DIRECTION[mode];
  return (
    <section className="panel">
      <h2 className="panel-title mb-3">미스가 많은 자리</h2>
      {mistakes.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">선수별 기록이 있는 경기가 없습니다.</p>
      ) : (
        <div className="scroll-row overflow-x-auto">
          <table className="w-full whitespace-nowrap text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th scope="col" className="py-1 font-normal">자리</th>
                <th scope="col" className="py-1 pl-3 font-normal">주로 뛴 선수</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">경기</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">경기당 미스</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">자리 평균</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">패스 성공률</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">판정</th>
              </tr>
            </thead>
            <tbody>
              <MoreRows colSpan={7} initial={3} unit="자리" rows={[...mistakes].sort((a, b) => Number(b.clearlyHigh) - Number(a.clearlyHigh) || (b.gap ?? -999) - (a.gap ?? -999)).map((row) => (
                <tr key={row.position} className="border-t border-line">
                  <td className="py-1.5 text-xs font-semibold text-muted">{positionName(row.position)}</td>
                  <td className="py-1.5 pl-3">
                    {row.topSpid === null ? "-" : (
                      <Link href={`/players/${row.topSpid}`} className="hover:text-brand-ink hover:underline">{row.topName ?? `#${row.topSpid}`}</Link>
                    )}
                  </td>
                  <td className="py-1.5 pl-3 text-right">{row.games}</td>
                  <td className="py-1.5 pl-3 text-right font-semibold">{row.mistakes.toFixed(1)}</td>
                  <td className="py-1.5 pl-3 text-right text-fg-2">{row.baseMistakes?.toFixed(1) ?? "-"}</td>
                  <td className="py-1.5 pl-3 text-right">{row.passRate === null ? "-" : `${row.passRate.toFixed(1)}%`}</td>
                  <td className={`py-1.5 pl-3 text-right text-xs ${row.clearlyHigh ? "font-semibold text-loss" : ""}`}>{row.gap === null ? "표본 부족" : row.clearlyHigh ? "미스 많음" : "-"}</td>
                </tr>
              ))} />
            </tbody>
          </table>
        </div>
      )}
      <Explain className="mt-2">
        <p>경기당 패스 실패 + 공 경합 실패 + 드리블 실패입니다. 선수 이름은 그 자리에서 가장 많이 뛴 선수입니다(출전 수가 같으면 더 최근 선수). 자리마다 공을 다루는 양이 달라 {scope} 같은 자리 평균과 비교합니다. 내가 뛴 경기는 평균에서 뺍니다. 미스가 뚜렷이 많은 자리, 평균과 차이가 큰 자리 순으로 보여 줍니다.</p>
        <p>&apos;미스 많음&apos;은 평균과의 차이가 표본 오차의 {CLEAR_MISTAKE_Z}배 이상일 때입니다. 우연히 많아 보이는 경우를 줄이려고 경기 수가 적으면 더 큰 차이가 있어야 합니다.</p>
        {direction && (
          <p>
            검증: {modeLabel} 구단주 {direction.owners}명의 경기를 반으로 나눠 따로 판정하면, 한쪽에서 &apos;미스 많음&apos;인 자리는 다른 쪽에서도 같은 자리 평균보다 미스가 많았습니다({direction.low}~{direction.high}%, 우연이면 50%).
            {mode === "manager" && " 감독모드는 선수를 AI가 움직여 구단주 사이 차이가 작으므로 공식경기보다 약한 신호로 보세요."}
          </p>
        )}
      </Explain>
    </section>
  );
}

function Recommendations({ plans, colors, styles, styleGames, salaryCap, lineup, mode, nickname, keepColor, usedCards }: Props) {
  const salaryTotal = plans[0]?.output.salaryTotal ?? null;
  const unknown = lineup.filter((card) => !card.known);
  const color = colors[0] ?? null;

  return (
    <section className="panel">
      <h2 className="panel-title">영입 권유</h2>
      <div className="mb-3 flex flex-wrap items-baseline justify-end gap-2">
        <a href={`/users/${encodeURIComponent(nickname)}/plans?mode=${mode}`} className="link text-xs">
          스쿼드 플래너에서 넣어 보기 →
        </a>
      </div>

      <Section title={`추천 조건 · 급여 한도 ${salaryCap} · 팀컬러 ${keepColor ? (color ? `${color.name} 유지` : "유지") : "유지 안 함"}`} className="mb-3">
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm" aria-label="급여 한도 변경">
        <input type="hidden" name="mode" value={mode} />
        <input type="hidden" name="tab" value="analysis" />
        <label className="flex flex-col gap-1 text-xs text-muted">
          선발 급여 한도
          <input name="cap" type="number" min={1} max={999} defaultValue={salaryCap} className="w-24 input px-2" />
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          팀컬러 조건
          <select name="color" defaultValue={keepColor ? "keep" : "none"} className="input px-2">
            <option value="keep">찾은 팀컬러 유지</option>
            <option value="none">유지 안 함</option>
          </select>
        </label>
        <button type="submit" className="btn btn-secondary">적용</button>
        <p className="text-xs text-muted">
          현재 선발 합계 {salaryTotal ?? "확인 불가"}{salaryTotal !== null && ` / ${salaryCap}`}. 인게임 한도가 오르면 여기서 바꾸세요.
        </p>
      </form>
      <div className="mt-3">
      <dl className="stat-strip text-sm md:grid-cols-2">
        <div>
          <dt className="text-xs text-muted">유지할 팀컬러</dt>
          <dd className="mt-1">
            {!keepColor ? (
              "유지 조건을 끈 상태입니다."
            ) : color ? (
              <>
                <span className="font-semibold">{color.name} {color.level}단계</span>
                <span className="text-fg-2"> ({color.count}명, {color.requiredCount}명 이상 유지)</span>
                {color.effects.length > 0 && <span className="block text-xs text-muted">{color.effects.join(", ")}</span>}
              </>
            ) : (
              "클럽·국가 팀컬러를 찾지 못했습니다."
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">내 플레이 성향 ({styleGames}경기, 전체 평균 대비)</dt>
          <dd className="mt-1">
            {styles.length > 0
              ? styles.map((style) => `${STYLE_LABELS[style.key]} ${style.ratio.toFixed(1)}배`).join(", ")
              : "평균과 크게 다른 성향이 없어 OVR과 평점으로만 고릅니다."}
          </dd>
        </div>
      </dl>
      </div>
      </Section>



      {unknown.length > 0 && (
        <p role="status" className="mb-3 notice-warn">
          선발 {unknown.length}명의 능력치를 아직 모릅니다. 팀컬러와 급여 판정이 부정확할 수 있습니다. <code>npm.cmd run inven:players -- --user {nickname}</code>를 실행하면 채워집니다.
        </p>
      )}

      {plans.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">라인업 정보가 있는 경기가 없습니다.</p>
      ) : (
        <ul className="divide-y divide-line">
          {plans.map((plan) => <SlotPlanView key={plan.slot.position} plan={plan} usedCards={usedCards} color={keepColor ? color : null} />)}
        </ul>
      )}

      <Explain className="mt-2">
        <p>권유할 자리는 진단 탭의 실점 진단에서 &apos;나쁨&apos;으로 나온 지표 → 미스가 뚜렷이 많은 자리 → OVR이 낮은 자리 순으로 최대 3자리를 고릅니다. 예를 들어 헤딩 실점이 많으면 OVR이 가장 낮은 센터백을 고르고 헤더·점프·몸싸움이 더 높은 후보를 앞에 둡니다.</p>
        <p>급여 한도를 넘지 않고 팀컬러 단계를 유지하는 선수 중, 같은 역할이 주 포지션인 선수만 고릅니다. 내 카드와 같은 강화 단계라고 보고 그 자리의 OVR을 비교하며, OVR이 3 이상 낮으면 성향이 맞아도 제외합니다. 지금 선수의 다른 시즌 카드는 이 역할의 실전 평점(양쪽 모두 10경기 이상)이 지금 카드보다 높을 때만 권합니다. 이 역할에서 다른 구단주 2명 이상이 10경기 이상 쓴 기록이 없는 후보는 OVR 3만큼 낮춰 줄 세웁니다. 능력치로만 좋아 보이는 카드보다 실제로 쓰여 검증된 카드를 먼저 보여 주기 위해서입니다. 같은 선수의 다른 시즌 카드 기록은 참고로만 보여 주고 근거로 쓰지 않습니다. 수집한 경기에서 다른 시즌 카드의 성적과 그 카드의 성적은 거의 따로 움직였습니다(상관 0.17, 방향이 같은 경우 56%).</p>
        <p>팀컬러는 클럽(임대 포함)과 국적만 판정합니다. ICON 같은 테마 팀컬러를 쓴다면 조건을 끄고 직접 확인하세요.</p>
        <p>추천 이유는 진단에서 부족했던 능력치, 그 자리에서 체감이 큰 능력치, 새로 생기는 AI 특성(게임 안 설명 그대로) 순으로 씁니다. 예상되는 변화는 다른 구단주들이 그 카드를 같은 역할에서 쓴 실전 기록을 같은 자리 평균과 비교한 것이고, 10경기 미만이거나 한 구단주의 기록뿐이면 쓰지 않습니다. 평점은 같은 경기 팀 동료 평균과의 차이로 비교합니다. 잘하는 구단주가 쓴 카드는 팀 전체 평점이 함께 높아서, 평점을 그대로 비교하면 카드가 실제보다 좋아 보이기 때문입니다. 그래도 같은 역할 안에서 카드 사이의 차이는 경기마다의 변동보다 훨씬 작습니다. 수집한 기록을 쓴 구단주로 둘로 나눠 보면 두 그룹에서 같은 카드의 평점 차이가 거의 따로 움직였습니다(상관 공식경기 0.11~0.20, 감독모드 0 근처). 그래서 출전 수가 적을수록 차이를 0 쪽으로 더 당긴 &apos;보정한 차이&apos;가 0.15 이상일 때만 평점을 변화나 감수할 점으로 씁니다. 이렇게 고른 카드는 공식경기에서 다른 그룹에서도 같은 방향인 경우가 65~71%였습니다(보정 전 53~57%). 감독모드는 차이가 더 작아 평점 문장이 거의 나오지 않습니다. 감수할 점(!)은 낮아지는 능력치, 약발·개인기·키, 사라지는 AI 특성, 평균보다 나쁜 실전 기록입니다. 신뢰도는 50경기·5명 이상 높음, 20경기·3명 이상 보통, 그보다 적으면 낮음입니다. 평점 외의 기록에는 구단주의 실력 차이가 남아 있어 같은 결과를 보장하지 않습니다.</p>
        <p>성향과 능력치의 연결은 데이터로 검증한 값이 아니라 게임 지식에 따른 기준입니다. 내 선수의 집중훈련은 알 수 없어 비교에 넣지 않습니다. 시세는 수집 시점 기준이고, 라이브 퍼포먼스로 능력치가 바뀌면 다시 수집해야 합니다. 후보는 수집한 카드로 한정됩니다.</p>
      </Explain>
    </section>
  );
}

function SlotPlanView({ plan, usedCards, color }: { plan: SlotPlan; usedCards: Set<number>; color: ActiveColor | null }) {
  const { slot, reason, focus, output } = plan;
  return (
    <li className="flex gap-3 py-3.5 text-sm first:pt-0">
      <PlayerFace spid={slot.spid} name={slot.name} size={40} />
      <div className="min-w-0 flex-1">
      <p>
        <span className="mr-1.5 text-xs font-semibold text-muted">바꿀 자리</span>
        <span className="mr-2 text-xs font-semibold text-muted">{positionName(slot.position)}</span>
        <Link href={`/players/${slot.spid}${slot.grade ? `?grade=${slot.grade}` : ""}`} className="font-semibold hover:text-brand-ink hover:underline">{slot.name ?? `#${slot.spid}`}</Link>
        {slot.season && <span className="ml-1 text-xs text-muted">{slot.season}</span>}
        {slot.grade !== null && <span className={`ml-1 text-xs font-bold ${gradeText(slot.grade)}`}>+{slot.grade}</span>}
        {ovrAt(slot, slot.position) !== null && <span className="ml-2 text-xs text-fg-2">이 자리 OVR {ovrAt(slot, slot.position)}</span>}
        {slot.salary !== null && <span className="ml-2 text-xs text-fg-2">급여 {slot.salary}</span>}
      </p>
      <p className="text-xs text-muted">
        {reason}
        {(focus || color) && (
          <span className="text-fg-2">
            {" "}
            {[color && `${color.name} ${color.level}단계를 유지하면서`, focus && `${focus} 능력치가 더 높은`].filter(Boolean).join(" ")} 선수를 찾습니다.
          </span>
        )}
      </p>
      {output.recommendations.length === 0 ? (
        <p className="mt-2 text-fg-2">조건을 만족하면서 더 나은 후보가 없습니다.</p>
      ) : (
        <div className="mt-2">
          <MoreList className="space-y-2" initial={1} unit="명" items={output.recommendations.map((recommendation) => <RecommendationRow key={recommendation.candidate.spid} recommendation={recommendation} explanation={plan.explanations[recommendation.candidate.spid] ?? null} slot={slot.position} used={usedCards.has(recommendation.candidate.spid)} />)} />
        </div>
      )}
      {output.excludedBySalary + output.excludedByColor > 0 && (
        <p className="mt-1 text-xs text-muted">조건에서 제외: 급여 한도 {output.excludedBySalary}명, 팀컬러 {output.excludedByColor}명</p>
      )}
      </div>
    </li>
  );
}

const CONFIDENCE_TONE: Record<RecruitExplanation["confidence"]["level"], string> = { high: "text-up", mid: "text-fg-2", low: "text-warn" };

function RecommendationRow({ recommendation, explanation, slot, used }: { recommendation: Recommendation; explanation: RecruitExplanation | null; slot: number; used: boolean }) {
  const { candidate, salaryAfter, priceAtGrade, ovrGain, reasons } = recommendation;
  const ovr = ovrAt(candidate, slot);
  return (
    <li className="rounded-lg border border-line bg-raised p-3">
      {/* 추천 선수 */}
      <div className="flex gap-2.5">
        <PlayerFace spid={candidate.spid} name={candidate.name} size={36} />
        <div className="min-w-0 flex-1">
          <p>
            <span className="mr-1.5 text-xs font-semibold text-muted">추천 선수</span>
            <Link href={`/players/${candidate.spid}`} className="font-semibold hover:text-brand-ink hover:underline">{candidate.name ?? `#${candidate.spid}`}</Link>
            {candidate.season && <span className="ml-1 text-xs text-muted">{candidate.season}</span>}
            {used && <span className="ml-1 text-xs text-info">써 본 카드</span>}
          </p>
          <p className="text-xs text-fg-2">
            이 자리 OVR {ovr ?? "-"}
            {ovrGain !== 0 && <span className={ovrGain > 0 ? "text-up" : "text-warn"}> ({ovrGain > 0 ? "+" : ""}{ovrGain})</span>}
            {" · "}급여 {candidate.salary} (교체 후 합계 {salaryAfter}){" · "}
            {priceAtGrade === null ? "최근 시세 없음" : `같은 강화 시세 ${formatBp(priceAtGrade)}`}
          </p>
        </div>
      </div>

      {explanation === null ? (
        reasons.length > 0 && <p className="mt-2 text-xs text-muted">{reasons.join(", ")}</p>
      ) : (
        <div className="mt-2.5 grid gap-3 text-[13px] leading-relaxed md:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold text-muted">추천 이유</p>
            {explanation.reasons.length > 0 ? (
              <ul className="space-y-1">
                {explanation.reasons.map((text) => <li key={text} className="flex gap-1.5"><span aria-hidden className="text-brand-ink">•</span><span>{text}</span></li>)}
              </ul>
            ) : (
              <p className="text-fg-2">조건을 지키면서 이 자리 OVR을 유지하는 대안입니다.</p>
            )}
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold text-muted">예상되는 변화</p>
            <ul className="space-y-1">
              {explanation.changes.map((text) => <li key={text} className="flex gap-1.5"><span aria-hidden className="text-up">▲</span><span>{text}</span></li>)}
              {explanation.changes.length === 0 && (
                <li className="text-fg-2">
                  {explanation.confidence.apps < MIN_STATS_APPS
                    ? "실전 기록이 적어 능력치와 특성으로만 판단했습니다."
                    : explanation.confidence.users < MIN_STATS_USERS
                      ? "한 구단주의 기록뿐이라 능력치와 특성으로만 판단했습니다."
                      : "실전 기록에서 같은 자리 평균과 뚜렷한 차이는 없습니다."}
                </li>
              )}
              {explanation.tradeoffs.map((text) => <li key={text} className="flex gap-1.5"><span aria-hidden className="text-warn">!</span><span><span className="sr-only">감수할 점: </span>{text}</span></li>)}
            </ul>
          </div>
        </div>
      )}

      {explanation && (
        <p className="mt-2.5 border-t border-line pt-2 text-xs text-muted">
          근거: 다른 구단주 {explanation.confidence.users}명 · 실전 {explanation.confidence.apps}경기 · 신뢰도{" "}
          <span className={`font-semibold ${CONFIDENCE_TONE[explanation.confidence.level]}`}>{CONFIDENCE_LABELS[explanation.confidence.level]}</span>
          {explanation.seasons.length > 0 && (
            <span className="block">
              참고(근거 아님) · 같은 선수 다른 시즌 {explanation.seasons.map((row) => `${row.season}${row.current ? "(지금 카드)" : ""} 평점 ${row.rating.toFixed(2)}(${row.users}명 · ${row.apps}경기)`).join(", ")}
            </span>
          )}
        </p>
      )}
    </li>
  );
}
