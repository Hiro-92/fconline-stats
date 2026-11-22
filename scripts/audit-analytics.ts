// 분석 SQL 결과를 원본 행에서 코드로 다시 계산해 대조한다. 읽기 전용이며 API를 호출하지 않는다.
// 사용법: npm run audit -- [--mode official|manager]
import "./load-env";
import { parseArgs } from "node:util";
import type { RowDataPacket } from "mysql2/promise";
import { getDivisionRecords, getGlobalFirstGoal, getGlobalMatchups, getGoalPeriods, getPeerComparison, getPlayerUsage, getPlayerValue, getPlayStyle, getSquadUpgrades, getTierMatchCount, getTimeOfDay, getWinConditions, getWinLossProfile } from "../src/lib/analytics";
import { getPool } from "../src/lib/db";
import { parseMode } from "../src/lib/modes";

const mode = parseMode(parseArgs({ options: { mode: { type: "string" } } }).values.mode);
const matchType = mode.matchType;

let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${detail ? ` (${detail})` : ""}`);
}

async function main() {
  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT d.match_id, d.user_id, d.result, d.division, d.match_end_type, d.formation, d.own_goals, d.goal_times,
            d.possession, d.shots, d.effective_shots, d.pass_try, d.pass_success, d.tackle_try, d.fouls, m.match_date
     FROM Match_Details d JOIN Matches m USING (match_id)
     WHERE m.match_type = ?`,
    [matchType],
  );
  console.log(`대상: ${mode.label} ${rows.length / 2}경기`);
  if (rows.length === 0) {
    await pool.end();
    return;
  }
  const byMatch = new Map<string, RowDataPacket[]>();
  for (const row of rows) byMatch.set(row.match_id, [...(byMatch.get(row.match_id) ?? []), row]);
  const pairs = [...byMatch.values()].flatMap(([a, b]) => [[a, b], [b, a]]);

  // 상성
  const matchups = await getGlobalMatchups(pool, matchType);
  const expected = new Map<string, number>();
  for (const [me, opp] of pairs) {
    if (me.formation && opp.formation) {
      const key = `${me.formation}|${opp.formation}`;
      expected.set(key, (expected.get(key) ?? 0) + 1);
    }
  }
  check("상성 경기 수가 원본과 일치", matchups.length === expected.size && matchups.every((row) => expected.get(`${row.myFormation}|${row.oppFormation}`) === row.games), `${matchups.length}개 조합`);
  const lookup = new Map(matchups.map((row) => [`${row.myFormation}|${row.oppFormation}`, row]));
  check("상성 우위가 상대 시점과 부호 반대", matchups.every((row) => Math.abs(row.advantage + lookup.get(`${row.oppFormation}|${row.myFormation}`)!.advantage) < 1e-9));
  check("미러전 우위가 0", matchups.filter((row) => row.myFormation === row.oppFormation).every((row) => Math.abs(row.advantage) < 1e-9));

  // 선제골
  const first = { SCORED: [0, 0], CONCEDED: [0, 0] };
  for (const [me, opp] of pairs) {
    if (me.own_goals > 0 || opp.own_goals > 0) continue;
    const mine: number | undefined = me.goal_times[0];
    const theirs: number | undefined = opp.goal_times[0];
    if ((mine === undefined && theirs === undefined) || mine === theirs) continue;
    const kind = theirs === undefined || (mine !== undefined && mine < theirs) ? "SCORED" : "CONCEDED";
    first[kind][0] += 1;
    if (me.result === "WIN") first[kind][1] += 1;
  }
  const firstGoal = await getGlobalFirstGoal(pool, matchType);
  check("선제 득점 경기·승수 일치", firstGoal.scoredFirst.games === first.SCORED[0] && firstGoal.scoredFirst.wins === first.SCORED[1], `${first.SCORED[0]}전 ${first.SCORED[1]}승`);
  check("선제 실점 경기·승수 일치", firstGoal.concededFirst.games === first.CONCEDED[0] && firstGoal.concededFirst.wins === first.CONCEDED[1], `${first.CONCEDED[0]}전 ${first.CONCEDED[1]}승`);
  check("선제 득점과 실점 경기 수가 같음(양쪽 시점)", firstGoal.scoredFirst.games === firstGoal.concededFirst.games);

  // 대상 유저: 경기가 가장 많은 유저
  const gamesByUser = new Map<string, number>();
  for (const row of rows) gamesByUser.set(row.user_id, (gamesByUser.get(row.user_id) ?? 0) + 1);
  const userId = [...gamesByUser.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const mine = rows.filter((row) => row.user_id === userId);

  // 승리 조건: 유효 슈팅과 파울을 원본에서 다시 계산한다.
  const conditions = await getWinConditions(pool, matchType);
  const countLeader = (value: (row: RowDataPacket) => number) => {
    const out = { games: 0, wins: 0, losses: 0 };
    for (const [a, b] of byMatch.values()) {
      if (a.match_end_type !== 0 || value(a) === value(b)) continue;
      const leader = value(a) > value(b) ? a : b;
      out.games += 1;
      if (leader.result === "WIN") out.wins += 1;
      if (leader.result === "LOSE") out.losses += 1;
    }
    return out;
  };
  for (const [stat, value] of [["effectiveShots", (row: RowDataPacket) => row.effective_shots], ["fewerFouls", (row: RowDataPacket) => -row.fouls]] as const) {
    const expectedLeader = countLeader(value);
    const actual = conditions.find((row) => row.stat === stat);
    check(`승리 조건 ${stat} 일치`, actual?.games === expectedLeader.games && actual.leaderWins === expectedLeader.wins && actual.leaderLosses === expectedLeader.losses, `${expectedLeader.games}경기 ${expectedLeader.wins}승 ${expectedLeader.losses}패`);
  }

  // 시간대
  const time = await getTimeOfDay(pool, userId, matchType);
  const hours = { DAWN: 0, MORNING: 0, AFTERNOON: 0, NIGHT: 0 };
  for (const row of mine) {
    const hour = new Date(`${row.match_date.replace(" ", "T")}Z`).getUTCHours();
    const kst = (hour + 9) % 24;
    hours[kst < 6 ? "DAWN" : kst < 12 ? "MORNING" : kst < 18 ? "AFTERNOON" : "NIGHT"] += 1;
  }
  check("시간대 경기 수 일치", time.bands.every((band) => hours[band.key] === band.games), JSON.stringify(hours));
  check("요일 합계가 전체 경기 수", time.days.reduce((sum, day) => sum + day.games, 0) === mine.length);

  // 승패 비교와 실점 시간대: 경기가 가장 많은 유저로 대조한다.
  const profile = await getWinLossProfile(pool, userId, matchType);
  const decided = (result: string) => mine.filter((row) => row.match_end_type === 0 && row.result === result);
  const average = (list: RowDataPacket[], key: string) => list.reduce((sum, row) => sum + row[key], 0) / list.length;
  const shotGap = profile.gaps.find((gap) => gap.stat === "shots");
  if (shotGap) {
    // MySQL의 AVG는 정수 평균을 소수 4자리로 반올림하므로 그만큼의 오차를 허용한다.
    const winDiff = Math.abs(shotGap.winAvg - average(decided("WIN"), "shots"));
    const lossDiff = Math.abs(shotGap.lossAvg - average(decided("LOSE"), "shots"));
    check("승패 비교 슈팅 평균 일치", winDiff < 1e-3 && lossDiff < 1e-3, `${shotGap.winAvg.toFixed(2)} / ${shotGap.lossAvg.toFixed(2)}, 오차 ${winDiff.toExponential(1)}, ${lossDiff.toExponential(1)}`);
  }
  const periods = await getGoalPeriods(pool, userId, matchType);
  const ownGoalTotal = mine.reduce((sum, row) => sum + row.goal_times.length, 0);
  const concededTotal = mine.reduce((sum, row) => {
    const opponent = byMatch.get(row.match_id)!.find((candidate) => candidate.user_id !== userId)!;
    return sum + opponent.goal_times.length;
  }, 0);
  check("득점·실점 구간 합계 일치", periods.reduce((sum, row) => sum + row.scored, 0) === ownGoalTotal && periods.reduce((sum, row) => sum + row.conceded, 0) === concededTotal, `득점 ${ownGoalTotal}, 실점 ${concededTotal}`);

  // 플레이 스타일: 점유율 축
  const normal = rows.filter((row) => row.match_end_type === 0);
  const mean = normal.reduce((sum, row) => sum + row.possession, 0) / normal.length;
  const sd = Math.sqrt(normal.reduce((sum, row) => sum + (row.possession - mean) ** 2, 0) / normal.length);
  const mineNormal = normal.filter((row) => row.user_id === userId);
  const zAvg = mineNormal.reduce((sum, row) => sum + (row.possession - mean) / sd, 0) / mineNormal.length;
  const style = await getPlayStyle(pool, userId, matchType);
  check("지배력 점수 일치", Math.abs(style!.axes.dominance - (50 + (zAvg / 3) * 50)) < 1e-6, `${style!.axes.dominance.toFixed(2)}`);

  // 전체 유저 평균 점유율은 정의상 50 부근
  check("정상 종료 평균 점유율이 50 부근", Math.abs(mean - 50) < 1, mean.toFixed(2));

  // 출전
  const [usage] = await getPlayerUsage(pool, 1, matchType);
  const [raw] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS n FROM Match_Squad s
     JOIN Match_Details d ON d.match_id=s.match_id AND d.user_id=s.user_id
     JOIN Matches m ON m.match_id=s.match_id
     WHERE s.spid = ? AND m.match_type = ? AND s.rating IS NOT NULL AND d.match_end_type = 0`,
    [usage.spid, matchType],
  );
  check("최다 출전 선수 횟수 일치", Number(raw[0].n) === usage.appearances, `${usage.name} ${usage.appearances}회`);

  // 포지션별 가성비: 원본에서 코드로 다시 계산해 포지션별 1위와 대조한다.
  const value = await getPlayerValue(pool, 10, 1000, matchType);
  if (value.length === 0) {
    console.log("SKIP 포지션별 가성비 (급여 데이터 없음)");
  } else {
    const [squad] = await pool.query<RowDataPacket[]>(
      `SELECT s.spid, s.position, s.rating, p.salary
       FROM Match_Squad s
       JOIN Match_Details d ON d.match_id = s.match_id AND d.user_id = s.user_id
       JOIN Matches m ON m.match_id = s.match_id
       JOIN Players p ON p.spid = s.spid
       WHERE m.match_type = ? AND p.salary > 0 AND s.rating IS NOT NULL AND s.position <> 28 AND d.match_end_type = 0`,
      [matchType],
    );
    const groups = new Map<string, { sum: number; n: number; salary: number }>();
    for (const row of squad) {
      const line = row.position === 0 ? "GK" : row.position <= 8 ? "DF" : row.position <= 19 ? "MF" : "FW";
      const key = `${line}|${row.spid}`;
      const group = groups.get(key) ?? { sum: 0, n: 0, salary: row.salary };
      group.sum += Number(row.rating);
      group.n += 1;
      groups.set(key, group);
    }
    const qualified = [...groups.entries()].filter(([, group]) => group.n >= 10);
    check("포지션별 가성비 인원 일치", qualified.length === value.length, `${value.length}건`);
    check(
      "포지션별 가성비 값 일치",
      value.every((row) => {
        const group = groups.get(`${row.line}|${row.spid}`);
        return group !== undefined && group.n === row.appearances && Math.abs(group.sum / group.n / group.salary - row.valueIndex) < 1e-6;
      }),
    );
    check("각 포지션 안에서 순위가 가성비 내림차순", value.every((row, index) => index === 0 || value[index - 1].line !== row.line || value[index - 1].valueIndex >= row.valueIndex));
  }

  // 등급 구간 필터: 월드클래스 구간으로 원본에서 다시 센다.
  const range = { from: 2000, to: 2200 };
  const inRange = (row: RowDataPacket) => row.division !== null && row.division >= range.from && row.division <= range.to;
  const bothIn = [...byMatch.values()].filter(([a, b]) => inRange(a) && inRange(b));
  check("구간 경기 수 일치", (await getTierMatchCount(pool, matchType, range)) === bothIn.length, `${bothIn.length}경기`);

  const rangeMatchups = await getGlobalMatchups(pool, matchType, range);
  const rangeExpected = new Map<string, number>();
  for (const [a, b] of bothIn) {
    for (const [me, opp] of [[a, b], [b, a]]) {
      if (me.formation && opp.formation) {
        const key = `${me.formation}|${opp.formation}`;
        rangeExpected.set(key, (rangeExpected.get(key) ?? 0) + 1);
      }
    }
  }
  check("구간 상성 경기 수 일치", rangeMatchups.length === rangeExpected.size && rangeMatchups.every((row) => rangeExpected.get(`${row.myFormation}|${row.oppFormation}`) === row.games), `${rangeMatchups.length}개 조합`);
  const rangeLookup = new Map(rangeMatchups.map((row) => [`${row.myFormation}|${row.oppFormation}`, row]));
  check("구간 상성 우위가 상대 시점과 부호 반대", rangeMatchups.every((row) => Math.abs(row.advantage + rangeLookup.get(`${row.oppFormation}|${row.myFormation}`)!.advantage) < 1e-9));

  const rangeConditions = await getWinConditions(pool, matchType, range);
  const rangeLeader = { games: 0, wins: 0, losses: 0 };
  for (const [a, b] of bothIn) {
    if (a.match_end_type !== 0 || a.possession === b.possession) continue;
    const leader = a.possession > b.possession ? a : b;
    rangeLeader.games += 1;
    if (leader.result === "WIN") rangeLeader.wins += 1;
    if (leader.result === "LOSE") rangeLeader.losses += 1;
  }
  const rangePossession = rangeConditions.find((row) => row.stat === "possession");
  if (rangeLeader.games > 0) {
    check("구간 승리 조건 점유율 일치", rangePossession?.games === rangeLeader.games && rangePossession.leaderWins === rangeLeader.wins && rangePossession.leaderLosses === rangeLeader.losses, `${rangeLeader.games}경기 ${rangeLeader.wins}승 ${rangeLeader.losses}패`);
  } else {
    console.log("SKIP 구간 승리 조건 (구간 경기 없음)");
  }

  // 등급별 전적: 경기가 가장 많은 유저로 대조한다.
  const divisionRecords = await getDivisionRecords(pool, userId, matchType);
  const rawByDivision = new Map<number, number>();
  for (const row of mine) if (row.division !== null) rawByDivision.set(row.division, (rawByDivision.get(row.division) ?? 0) + 1);
  check("등급별 경기 수 일치", divisionRecords.length === rawByDivision.size && divisionRecords.every((row) => rawByDivision.get(row.division) === row.games), `${divisionRecords.length}개 등급`);

  // 같은 구간 비교: 내 경기를 가진 매치는 양 팀 모두 평균에서 빠진다.
  const peerRange = { from: 2000, to: 2400 };
  const peers = await getPeerComparison(pool, userId, matchType, peerRange);
  const myMatches = new Set(mine.map((row) => row.match_id));
  const peerRows = rows.filter((row) => !myMatches.has(row.match_id) && row.division !== null && row.division >= peerRange.from && row.division <= peerRange.to);
  const peerWins = peerRows.filter((row) => row.result === "WIN").length;
  check("같은 구간 경기·승수 일치", (peers?.peer?.games ?? 0) === peerRows.length && (peers?.peer?.wins ?? 0) === peerWins, `${peerRows.length}경기 ${peerWins}승`);
  check("내 경기·승수 일치", peers?.me.games === mine.length && peers.me.wins === mine.filter((row) => row.result === "WIN").length, `${mine.length}경기`);

  // 스쿼드: 내 선수 수치가 내 경기만의 기록이고, 자리 평균이 내 매치를 뺀 값인지 대조한다.
  const slots = await getSquadUpgrades(pool, userId, matchType, 1);
  const [rawSquad] = await pool.query<RowDataPacket[]>(
    `SELECT s.match_id, s.user_id, s.spid, s.position, s.rating
     FROM Match_Squad s
     JOIN Match_Details d ON d.match_id = s.match_id AND d.user_id = s.user_id
     JOIN Matches m ON m.match_id = s.match_id
     WHERE m.match_type = ? AND d.match_end_type = 0 AND s.rating IS NOT NULL`,
    [matchType],
  );
  const mineOk = slots.every((slot) => {
    const own = rawSquad.filter((row) => row.user_id === userId && row.position === slot.position && Number(row.spid) === slot.mine.spid);
    const sum = own.reduce((total, row) => total + Number(row.rating), 0);
    return own.length === slot.mine.appearances && (own.length === 0 || Math.abs(sum / own.length - slot.mine.avgRating) < 1e-3);
  });
  check("내 선수 수치가 내 경기 기록과 일치", slots.length > 0 && mineOk, `${slots.length}자리`);
  const slotOk = slots.every((slot) => {
    const others = rawSquad.filter((row) => !myMatches.has(row.match_id) && row.position === slot.position);
    const sum = others.reduce((total, row) => total + Number(row.rating), 0);
    return others.length === slot.slotSample && (others.length === 0 || Math.abs(sum / others.length - slot.slotAvg!) < 1e-3);
  });
  check("자리 평균이 내 매치를 뺀 값과 일치", slotOk);

  console.log(failures === 0 ? "모두 통과" : `실패 ${failures}건`);
  await pool.end();
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
