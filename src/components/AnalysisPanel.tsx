import type { FirstGoal, GoalStat, Matchup, PlayStyle, TimeBand, TimeOfDay } from "@/lib/analytics";
import { MIN_BAND_GAMES } from "@/lib/analytics";
import type { ReactNode } from "react";
import { Reveal } from "./Disclosure";
import { Explain, Section } from "./Explain";
import { MatchupList, MIN_MATCHUP_GAMES } from "./Matchups";
import { PlayStyleRadar } from "./charts/PlayStyleRadar";
import { WinRateBars } from "./charts/WinRateBars";

const BAND_LABELS: Record<TimeBand, string> = { DAWN: "새벽", MORNING: "오전", AFTERNOON: "오후", NIGHT: "야간" };
const BAND_HOURS: Record<TimeBand, string> = { DAWN: "00~06시", MORNING: "06~12시", AFTERNOON: "12~18시", NIGHT: "18~24시" };
const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

interface Props {
  nickname: string;
  totalGames: number;
  modeLabel: string;
  aiControlled: boolean;
  timeOfDay: TimeOfDay;
  firstGoal: FirstGoal;
  globalFirstGoal: FirstGoal;
  playStyle: PlayStyle | null;
  matchups: Matchup[];
  /** 진단에 맞춘 영입·전술 권유. 맨 위에 펼쳐 둔다. */
  advice: ReactNode;
  /** 접어 둘 통계에 더할 패널(감독모드 평점 기반 스쿼드 비교) */
  extra?: ReactNode;
}

export function AnalysisPanel({ nickname, totalGames, modeLabel, aiControlled, timeOfDay, firstGoal, globalFirstGoal, playStyle, matchups, advice, extra }: Props) {
  const golden = timeOfDay.goldenBand;
  // 표본이 적은 막대를 크게 오해하지 않도록 라벨에 경기 수를 함께 쓴다.
  const bands = timeOfDay.bands.map((band) => ({ ...band, label: `${BAND_LABELS[band.key]} (${band.games})` }));
  const days = timeOfDay.days.map((day) => ({ ...day, label: `${DAY_LABELS[day.key - 1]} (${day.games})` }));
  const goldenStat = golden && timeOfDay.bands.find((band) => band.key === golden);
  const goldenLabel = goldenStat ? `${BAND_LABELS[goldenStat.key]} (${goldenStat.games})` : null;

  return (
    <div className="space-y-4">
      {advice}
      <Reveal label="더 많은 통계 보기" count={extra ? 4 : 3}>
      {extra}
      <div>
        <p className="text-sm text-muted">수집된 {modeLabel} {totalGames}경기 기준입니다.</p>
        <Explain>
          <p>표본이 적을수록 우연의 영향이 크니 경기 수와 함께 읽으세요.</p>
          {aiControlled && <p>감독모드는 AI가 경기를 진행하므로 스탯은 직접 조작이 아니라 스쿼드와 전술 설정의 결과로 읽어야 합니다.</p>}
        </Explain>
      </div>

      <section aria-labelledby="first-goal" className="panel">
        <h3 id="first-goal" className="panel-title">선제골 멘탈리티</h3>
        <div className="stat-strip stat-center mt-3 md:grid-cols-2">
          <GoalTile label="선제 득점 시 승률" stat={firstGoal.scoredFirst} baseline={globalFirstGoal.scoredFirst} />
          <GoalTile label="선제 실점 시 역전 승률" stat={firstGoal.concededFirst} baseline={globalFirstGoal.concededFirst} />
        </div>
        <Explain className="mt-2">
          <p>0:0 경기와, 시각 정보가 없는 자책골 경기는 제외합니다.</p>
        </Explain>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="panel">
          {playStyle ? (
            <>
              <PlayStyleRadar style={playStyle} nickname={nickname} />
              <Explain className="mt-2">
                <p>몰수 제외 {playStyle.games}경기. 50이 같은 모드의 수집 경기 평균이고 ±3 표준편차를 0과 100으로 둡니다.</p>
              </Explain>
            </>
          ) : (
            <p className="py-10 text-center text-sm text-muted">정상 종료 경기가 없어 계산할 수 없습니다.</p>
          )}
        </section>

        <section className="panel space-y-3">
          <div>
            <h3 className="panel-title">골든 타임</h3>
            {goldenStat ? (
              <p className="mt-1 text-sm text-fg-2">
                <span className="text-lg font-bold text-fg">{BAND_LABELS[goldenStat.key]}</span> ({BAND_HOURS[goldenStat.key]}, KST) · 승률 {goldenStat.winRate.toFixed(1)}%, {goldenStat.games}경기
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted">{MIN_BAND_GAMES}경기 이상인 시간대가 2개 미만이라 비교할 수 없습니다.</p>
            )}
          </div>
          <WinRateBars title="시간대별 승률" data={bands} highlight={goldenLabel} minGames={MIN_BAND_GAMES} />
          <Section title="요일별 승률 보기">
            <WinRateBars title="요일별 승률" data={days} minGames={MIN_BAND_GAMES} />
          </Section>
          <Explain>
            <p>괄호는 경기 수입니다. 회색 막대는 {MIN_BAND_GAMES}경기 미만이거나 골든 타임이 아닌 구간입니다.</p>
          </Explain>
        </section>
      </div>

      <section className="panel">
        <h3 className="panel-title mb-3">포메이션 상성</h3>
        <MatchupList matchups={matchups} />
        <Explain className="mt-2">
          <p>우위는 승률 − 패율(%p)이며 {MIN_MATCHUP_GAMES}경기 미만은 흐리게 표시합니다.</p>
        </Explain>
      </section>
      </Reveal>
    </div>
  );
}

function GoalTile({ label, stat, baseline }: { label: string; stat: GoalStat; baseline: GoalStat }) {
  return (
    <div>
      <p className="stat-label">{label}</p>
      <p className="num mt-1.5 text-[24px] text-fg">{stat.games ? `${stat.winRate.toFixed(1)}%` : "-"}</p>
      <p className="text-xs text-muted">
        {stat.games}전 {stat.wins}승 · 전체 평균 {baseline.games ? `${baseline.winRate.toFixed(1)}%` : "-"}
      </p>
    </div>
  );
}
