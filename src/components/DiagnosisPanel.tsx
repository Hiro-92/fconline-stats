import Link from "next/link";
import { MoreList, MoreRows, Reveal } from "./Disclosure";
import { Explain, Section } from "./Explain";
import { InsufficientPopup } from "./InsufficientPopup";
import type { ReactNode } from "react";
import { MIN_SLOT_SAMPLE, type DivisionRecord, type PeerComparison, type PlayerImpact, type SquadSlot, type SquadSlotPlayer, type WinCondition, type WinLossGap, type WinLossProfile, type WinLossStat } from "@/lib/analytics";
import { buildPeerRows, type PeerRow, type PeerRowKey } from "@/lib/diagnosis";
import { divisionName, positionName } from "@/lib/format";
import { WinConditions } from "./WinConditions";

const STAT_LABELS: Record<WinLossStat, string> = {
  shots: "내 슈팅",
  effectiveShots: "내 유효 슈팅",
  shotAccuracy: "슈팅 정확도(%)",
  possession: "점유율(%)",
  passRate: "패스 성공률(%)",
  passTry: "패스 시도",
  tackleTry: "태클 시도",
  tackleRate: "태클 성공률(%)",
  fouls: "파울",
  oppShots: "상대 슈팅 허용",
  oppEffectiveShots: "상대 유효 슈팅 허용",
};

/** 진 경기 쪽 값이 이긴 경기보다 높을수록 나쁜 지표 */
const LOWER_IS_BETTER: WinLossStat[] = ["fouls", "oppShots", "oppEffectiveShots"];
const MIN_RESULT_GAMES = 5;
/** 평점 표준편차가 1 안팎이라 이보다 작은 차이는 수십 경기 표본에서 잡음과 구분되지 않는다. */
const WEAK_GAP = -0.3;
/**
 * 이보다 적으면 비교하지 않는다. 표본이 작을 때의 우연은 판정 기준(표준오차의 2.5배)이 걸러 내므로,
 * 여기서는 평균을 낼 수 있는 최소 경기 수만 요구한다. 표본이 작으면 '판정'이 거의 붙지 않는다.
 */
const MIN_PEER_GAMES = 10;
const MIN_MY_GAMES = 5;
/** 이보다 적은 등급은 전적을 보여 주되 표본이 적다고 표시한다. */
const MIN_DIVISION_GAMES = 10;

const PEER_LABELS: Record<PeerRowKey, string> = {
  win_rate: "승률(%)",
  scored: "경기당 득점",
  conceded: "경기당 실점",
  shots: "슈팅",
  effective: "유효 슈팅",
  opp_effective: "상대 유효 슈팅",
  finishing: "유효 슈팅당 득점(%)",
  opp_finishing: "상대 유효 슈팅당 실점(%)",
  possession: "점유율(%)",
  pass_rate: "패스 성공률(%)",
  tackle: "태클 시도",
  fouls: "파울",
};

const DIRECTION_LABELS: Record<"better" | "worse", string> = { better: "유리", worse: "불리" };

interface Props {
  modeLabel: string;
  aiControlled: boolean;
  profile: WinLossProfile;
  impact: PlayerImpact[];
  conditions: WinCondition[];
  conditionScope: string;
  peers: PeerComparison | null;
  peerScope: string;
  divisions: DivisionRecord[];
  /** 어디서·언제·어떻게 실점하나 */
  conceded: ReactNode;
  /** 실점 진단의 경기 수가 모자라면 무엇이 모자란지 */
  concededShortage: string | null;
  /** 패인·미스가 많은 자리 */
  official: ReactNode;
  /** 부가 진단(접어 둔다) */
  officialMore: ReactNode;
}

export function DiagnosisPanel({ modeLabel, aiControlled, profile, impact, conditions, conditionScope, peers, peerScope, divisions, conceded, concededShortage, official, officialMore }: Props) {
  // 승리 조건은 홈 화면에도 있는 전체 집계라, 진단에서는 내 구간 기준으로 '자세한 진단' 안에 둔다.
  const conditionSection = <WinConditions conditions={conditions} modeLabel={`${conditionScope} ${modeLabel}`} scopeLabel={conditionScope} />;

  // 내 경기로 하는 핵심 비교 중 하나라도 경기 수가 모자라면 팝업으로 알린다.
  const shortages: string[] = [];
  if (concededShortage) shortages.push(concededShortage);
  if (profile.wins < MIN_RESULT_GAMES || profile.losses < MIN_RESULT_GAMES) {
    shortages.push(`이긴 경기·진 경기 비교: 승 ${profile.wins} · 패 ${profile.losses} (각 ${MIN_RESULT_GAMES}경기 필요)`);
  }
  if (peers && (peers.me.normalGames < MIN_MY_GAMES || (peers.peer?.normalGames ?? 0) < MIN_PEER_GAMES)) {
    shortages.push(`같은 구간 비교: 내 경기 ${peers.me.normalGames} (${MIN_MY_GAMES} 필요) · 구간 경기 ${peers.peer?.normalGames ?? 0} (${MIN_PEER_GAMES} 필요)`);
  }

  return (
    <div className="space-y-4">
      <InsufficientPopup key={modeLabel} show={shortages.length > 0} details={shortages} />
      <p className="text-sm text-muted">
        모든 진단은 수집된 경기로 계산한 <strong className="font-semibold text-fg">후보</strong>입니다. 이 진단에 맞춘 영입·전술 권유는 분석 탭에 있습니다.
      </p>
      {/* 먼저 볼 핵심 진단(실점·패인·미스)만 펼쳐 두고, 나머지는 '자세한 진단'으로 묶는다. */}
      {conceded}
      {official}
      <Reveal label="자세한 진단 보기" count={5}>
        {officialMore}
        <PeerSection peers={peers} scope={peerScope} divisions={divisions} />
        <WhyLost profile={profile} impact={impact} aiControlled={aiControlled} />
        {conditionSection}
      </Reveal>
    </div>
  );
}

function PeerSection({ peers, scope, divisions }: { peers: PeerComparison | null; scope: string; divisions: DivisionRecord[] }) {
  const comparable = peers !== null && peers.peer !== null && peers.peer.normalGames >= MIN_PEER_GAMES && peers.me.normalGames >= MIN_MY_GAMES;
  const rows = comparable ? buildPeerRows(peers) : [];
  const clear = rows.filter((row) => row.clear);

  return (
    <section className="panel space-y-3">
      <h2 className="panel-title">같은 구간과 비교 · {scope}</h2>

      {comparable ? (
        <div>
          <p className="mb-3 text-sm font-medium text-fg">
            {clear.length === 0
              ? "표본 오차를 넘는 차이가 있는 지표가 없습니다. 지금 표본으로는 구간 평균과 뚜렷이 다르다고 말할 수 없습니다."
              : `표본 오차를 넘는 차이: ${clear.map((row) => PEER_LABELS[row.key]).join(", ")}`}
          </p>
          <table className="w-full text-sm">
            <caption className="sr-only">내 지표와 구간 평균</caption>
            <thead className="text-left text-xs text-muted">
              <tr>
                <th scope="col" className="py-1 font-normal">지표</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">나 ({peers.me.games}경기)</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">구간 평균 ({peers.peer!.games.toLocaleString()}경기)</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">판정</th>
              </tr>
            </thead>
            <tbody>
              <MoreRows colSpan={4} rows={[...rows.filter((row) => row.clear), ...rows.filter((row) => !row.clear)].map((row) => <PeerTableRow key={row.key} row={row} />)} unit="개 지표" />
            </tbody>
          </table>
          <Explain className="mt-2">
            <p>{scope} 구단주의 평균과 비교합니다. 승률은 몰수 경기를 포함하고 나머지는 뺍니다. 내가 뛴 경기는 평균에서 뺍니다.</p>
            <p>판정은 차이가 표준오차의 2.5배 이상인 지표에만 붙습니다. 그보다 작은 차이는 우연일 수 있습니다. 판정이 붙은 지표를 먼저 보여 줍니다.</p>
          </Explain>
        </div>
      ) : (
        <p className="well p-3.5 text-sm text-muted">
          내 경기가 {MIN_MY_GAMES}경기, 구간 경기가 {MIN_PEER_GAMES}경기 이상 쌓이면 비교합니다.
          {peers ? ` 지금은 내 경기 ${peers.me.normalGames}경기, 구간 경기 ${peers.peer?.normalGames ?? 0}경기입니다.` : " 등급 기록이 있는 경기가 없습니다."}
        </p>
      )}

      {divisions.length >= 2 && (
        <Section title="등급별 전적 보기">
          <div className="scroll-row overflow-x-auto">
            <table className="w-full whitespace-nowrap text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th scope="col" className="py-1 font-normal">경기 당시 등급</th>
                  <th scope="col" className="py-1 pl-3 text-right font-normal">경기</th>
                  <th scope="col" className="py-1 pl-3 text-right font-normal">전적</th>
                  <th scope="col" className="py-1 pl-3 text-right font-normal">득점 / 실점</th>
                  <th scope="col" className="py-1 pl-3 text-right font-normal">유효 슈팅 / 상대</th>
                </tr>
              </thead>
              <tbody>
                {divisions.map((row) => (
                  <tr key={row.division} className={`border-t border-line ${row.games < MIN_DIVISION_GAMES ? "text-muted" : ""}`}>
                    <td className="py-1.5">{divisionName(row.division) ?? row.division}</td>
                    <td className="py-1.5 pl-3 text-right">{row.games}</td>
                    <td className="py-1.5 pl-3 text-right">{row.wins}승 {row.draws}무 {row.losses}패</td>
                    <td className="py-1.5 pl-3 text-right">{pair(row.scored, row.conceded)}</td>
                    <td className="py-1.5 pl-3 text-right">{pair(row.effective, row.oppEffective)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-muted">흐리게 표시한 등급은 {MIN_DIVISION_GAMES}경기 미만이라 참고만 하세요. 경기당 지표는 몰수 경기를 뺍니다.</p>
        </Section>
      )}
    </section>
  );
}

function pair(a: number | null, b: number | null): string {
  return a === null || b === null ? "-" : `${a.toFixed(2)} / ${b.toFixed(2)}`;
}

function PeerTableRow({ row }: { row: PeerRow }) {
  const digits = row.key === "win_rate" || row.key === "finishing" || row.key === "opp_finishing" || row.key === "possession" || row.key === "pass_rate" ? 1 : 2;
  return (
    <tr className="border-t border-line">
      <td className="py-1.5">{PEER_LABELS[row.key]}</td>
      <td className="py-1.5 pl-3 text-right font-semibold">{row.me.toFixed(digits)}</td>
      <td className="py-1.5 pl-3 text-right text-fg-2">{row.peer.toFixed(digits)}</td>
      <td className="py-1.5 pl-3 text-right text-xs">{row.direction ? DIRECTION_LABELS[row.direction] : row.clear ? "다름" : "-"}</td>
    </tr>
  );
}

function format(stat: WinLossGap): [string, string] {
  return [stat.winAvg.toFixed(1), stat.lossAvg.toFixed(1)];
}

function WhyLost({ profile, impact, aiControlled }: { profile: WinLossProfile; impact: PlayerImpact[]; aiControlled: boolean }) {
  const comparable = profile.wins >= MIN_RESULT_GAMES && profile.losses >= MIN_RESULT_GAMES;
  const worse = profile.gaps.filter((gap) => (LOWER_IS_BETTER.includes(gap.stat) ? gap.effect < 0 : gap.effect > 0));
  const topGaps = worse.slice(0, 3);
  const comparablePlayers = impact.filter((row) => row.drop !== null && row.wins >= 3 && row.losses >= 3);
  const averageDrop = comparablePlayers.reduce((sum, row) => sum + row.drop!, 0) / (comparablePlayers.length || 1);
  const drops = comparablePlayers.filter((row) => row.drop! > 0).slice(0, 5);

  return (
    <section className="panel space-y-3">
      <h2 className="panel-title">이길 때와 질 때</h2>

      {comparable ? (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-fg">가장 차이 나는 지표</h3>
          <ul className="stat-strip stat-center md:grid-cols-3">
            {topGaps.map((gap) => {
              const [win, loss] = format(gap);
              return (
                <li key={gap.stat}>
                  <p className="text-xs text-muted">{STAT_LABELS[gap.stat]}</p>
                  <p className="mt-1 text-sm">이길 때 <span className="font-semibold">{win}</span> → 질 때 <span className="font-semibold">{loss}</span></p>
                </li>
              );
            })}
          </ul>
          <details className="mt-2 text-xs text-muted">
            <summary className="cursor-pointer">모든 지표 보기</summary>
            <table className="mt-1 w-full text-left">
              <thead>
                <tr>
                  <th scope="col" className="py-1 font-normal">지표</th>
                  <th scope="col" className="py-1 pl-3 text-right font-normal">이긴 경기</th>
                  <th scope="col" className="py-1 pl-3 text-right font-normal">진 경기</th>
                </tr>
              </thead>
              <tbody>
                {profile.gaps.map((gap) => {
                  const [win, loss] = format(gap);
                  return (
                    <tr key={gap.stat} className="border-t border-line text-fg">
                      <td className="py-1">{STAT_LABELS[gap.stat]}</td>
                      <td className="py-1 pl-3 text-right">{win}</td>
                      <td className="py-1 pl-3 text-right">{loss}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </details>
        </div>
      ) : (
        <p className="well p-3.5 text-sm text-muted">
          승과 패가 각각 {MIN_RESULT_GAMES}경기 이상 쌓이면 이겼을 때와 졌을 때를 비교합니다.
        </p>
      )}

      {drops.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-fg">질 때 평점이 크게 떨어지는 선수</h3>
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th scope="col" className="py-1 font-normal">선수</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">이긴 경기</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">진 경기</th>
                <th scope="col" className="py-1 pl-3 text-right font-normal">차이</th>
              </tr>
            </thead>
            <tbody>
              <MoreRows colSpan={4} initial={3} unit="명" rows={drops.map((row) => (
                <tr key={row.spid} className="border-t border-line">
                  <td className="py-1.5"><Name player={row} /></td>
                  <td className="py-1.5 pl-3 text-right">{row.winRating?.toFixed(2)}</td>
                  <td className="py-1.5 pl-3 text-right">{row.lossRating?.toFixed(2)}</td>
                  <td className="py-1.5 pl-3 text-right font-semibold">-{row.drop?.toFixed(2)}</td>
                </tr>
              ))} />
            </tbody>
          </table>
        </div>
      )}
      <Explain>
        <p>정상 종료 {profile.wins}승 {profile.draws}무 {profile.losses}패 기준입니다.{aiControlled && " 감독모드는 AI가 경기를 진행하므로, 스쿼드와 전술 설정을 바꿀 단서로 읽으세요."}</p>
        {drops.length > 0 && <p>평점 하락 선수는 승과 패가 각각 3경기 이상인 선수만 봅니다. 지면 팀 전체 평점이 내려갑니다. 이 스쿼드의 평균 하락은 {averageDrop.toFixed(2)}이니, 이보다 크게 벗어난 선수만 눈여겨보세요.</p>}
      </Explain>
    </section>
  );
}

export function SquadUpgrade({ squad, modeLabel, scope }: { squad: SquadSlot[]; modeLabel: string; scope: string }) {
  return (
    <section className="panel">
      <h2 className="panel-title mb-3">스쿼드 보강 후보</h2>
      {squad.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">라인업 정보가 있는 경기가 없습니다.</p>
      ) : (
        <>
          <MoreList className="divide-y divide-line" items={squad.map((slot) => <SlotRow key={slot.position} slot={slot} />)} unit="자리" />
          <Explain className="mt-2">
            <p>최근 라인업 선수가 내 경기에서 받은 평점을 {modeLabel} {scope} 구단주의 같은 자리 평균과 비교합니다. 내가 뛴 경기는 평균에서 뺍니다. 약한 자리부터 보여 주며, 0.3 이상 낮으면 &quot;약함&quot;으로 표시합니다. 비교 대상이 {MIN_SLOT_SAMPLE}회 미만이면 판정하지 않습니다.</p>
            <p>대안은 같은 범위에서 그 자리에 5회 이상 선발로 뛰었고 평점이 더 높은 선수입니다. 급여를 아는 경우 내 선수 이하만 냅니다. 평점은 카드 강화의 영향을 받으므로 직접 비교해 보고 판단하세요.</p>
          </Explain>
        </>
      )}
    </section>
  );
}

function SlotRow({ slot }: { slot: SquadSlot }) {
  const weak = slot.gap !== null && slot.gap <= WEAK_GAP;
  return (
    <li className="py-3 text-sm first:pt-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p>
          <span className="mr-2 text-xs font-semibold text-muted">{positionName(slot.position)}</span>
          <Name player={slot.mine} />
          {slot.mine.salary !== null && <span className="ml-1 text-xs text-muted">급여 {slot.mine.salary}</span>}
        </p>
        <p className="tabular text-xs text-fg-2">
          {slot.gap !== null && slot.slotAvg !== null ? (
            <>
              평점 {slot.mine.avgRating.toFixed(2)} · 자리 평균 {slot.slotAvg.toFixed(2)} ·{" "}
              <span className={weak ? "font-bold text-loss" : ""}>{slot.gap >= 0 ? "+" : ""}{slot.gap.toFixed(2)}</span>
              {weak && " 약함"}
            </>
          ) : slot.rated ? (
            `평점 ${slot.mine.avgRating.toFixed(2)} · 비교 표본 부족 (자리 기록 ${slot.slotSample}회)`
          ) : (
            `표본 부족 (${slot.mine.appearances}회)`
          )}
        </p>
      </div>
      {slot.alternatives.length > 0 && (
        <p className="mt-1 text-xs text-muted">
          대안:{" "}
          {slot.alternatives.map((player, index) => (
            <span key={player.spid}>
              {index > 0 && ", "}
              <Link href={`/players/${player.spid}`} className="text-fg hover:text-brand-ink hover:underline">{player.name ?? `#${player.spid}`}</Link>
              {player.season && ` ${player.season}`} ({player.avgRating.toFixed(2)}, {player.appearances}회{player.salary !== null ? `, 급여 ${player.salary}` : ""})
            </span>
          ))}
        </p>
      )}
    </li>
  );
}

function Name({ player }: { player: Pick<SquadSlotPlayer, "spid" | "name" | "season"> }) {
  return (
    <Link href={`/players/${player.spid}`} className="hover:text-brand-ink hover:underline">
      {player.name ?? `#${player.spid}`}
      {player.season && <span className="ml-1 text-xs text-muted">{player.season}</span>}
    </Link>
  );
}
