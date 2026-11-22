// 적재된 데이터의 정합성을 점검한다. 읽기 전용이며 API를 호출하지 않는다.
// 사용법: npm run verify
import "./load-env";
import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "../src/lib/db";

async function main() {
  const pool = getPool();
  const one = async (sql: string) => (await pool.query<RowDataPacket[]>(sql))[0][0];
  const all = async (sql: string) => (await pool.query<RowDataPacket[]>(sql))[0];

  console.log("행 수:", {
    ...(await one(`SELECT (SELECT COUNT(*) FROM Users) AS users,
      (SELECT COUNT(*) FROM Users WHERE last_synced_at IS NOT NULL) AS synced_users,
      (SELECT COUNT(*) FROM Matches) AS matches,
      (SELECT COUNT(*) FROM Match_Details) AS details,
      (SELECT COUNT(*) FROM Match_Squad) AS squad,
      (SELECT COUNT(*) FROM Players) AS players`)),
  });

  console.log("오늘 API 호출:", (await one("SELECT COALESCE(SUM(calls), 0) AS calls FROM Api_Usage WHERE usage_date = CURDATE()")).calls);

  // 트리거로 쌓은 전적과 Match_Details 집계가 일치해야 한다.
  console.log("전적 불일치 유저:", (await one(`
    SELECT COUNT(*) AS n FROM Users u
    LEFT JOIN (
      SELECT user_id, SUM(result='WIN') AS w, SUM(result='DRAW') AS d, SUM(result='LOSE') AS l
      FROM Match_Details GROUP BY user_id
    ) t USING (user_id)
    WHERE u.wins <> COALESCE(t.w,0) OR u.draws <> COALESCE(t.d,0) OR u.losses <> COALESCE(t.l,0)`)).n);

  console.log("매치당 참가자가 2명이 아닌 매치:", (await one(`
    SELECT COUNT(*) AS n FROM (SELECT match_id FROM Match_Details GROUP BY match_id HAVING COUNT(*) <> 2) t`)).n);

  // goals에는 자책골이 빠져 있으므로 상대의 자책골을 더하고, 동점이면 승부차기로 가린다.
  // 몰수 경기는 스코어와 무관하게 승패가 정해지므로 정상 종료만 검사한다.
  console.log("정상 종료인데 승패와 실제 스코어가 모순되는 매치:", (await one(`
    WITH score AS (
      SELECT a.result,
             (a.goals + b.own_goals) * 100 + a.shootout_score AS mine,
             (b.goals + a.own_goals) * 100 + b.shootout_score AS theirs
      FROM Match_Details a JOIN Match_Details b
        ON a.match_id = b.match_id AND a.user_id < b.user_id
      WHERE a.match_end_type = 0
    )
    SELECT COUNT(*) AS n FROM score
    WHERE NOT ((result = 'WIN' AND mine > theirs) OR (result = 'LOSE' AND mine < theirs) OR (result = 'DRAW' AND mine = theirs))`)).n);

  console.log("goals와 goal_times 길이가 다른 행:", {
    ...(await one(`SELECT COUNT(*) AS n, SUM(own_goals > 0) AS with_own_goal,
        SUM(match_end_type <> 0) AS abnormal_end
      FROM Match_Details WHERE goals <> JSON_LENGTH(goal_times)`)),
  });

  console.log("종료 유형 분포:", await all("SELECT match_end_type, COUNT(*) AS n FROM Match_Details GROUP BY match_end_type"));
  console.log("자책골이 있는 행:", (await one("SELECT COUNT(*) AS n FROM Match_Details WHERE own_goals > 0")).n);

  console.log("등급별 행 수:", (await all(
    "SELECT division, COUNT(*) AS n FROM Match_Details GROUP BY division ORDER BY division IS NULL, division",
  )).map((row) => `${row.division ?? "NULL"}:${row.n}`).join(" "));

  console.log("포메이션 NULL 비율:", {
    ...(await one("SELECT SUM(formation IS NULL) AS nulls, COUNT(*) AS total FROM Match_Details")),
  });
  console.log("포메이션 상위 10개:", await all(
    "SELECT formation, COUNT(*) AS n FROM Match_Details GROUP BY formation ORDER BY n DESC LIMIT 10",
  ));

  // 최신 경기 시각이 현재 UTC보다 뒤라면 matchDate는 UTC가 아니다.
  console.log("시간대 판별:", {
    ...(await one("SELECT MAX(match_date) AS newest, UTC_TIMESTAMP() AS utc_now, TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), MAX(match_date)) AS minutes_after_utc_now FROM Matches")),
  });
  console.log("match_date 시(hour)별 경기 수:", (await all(
    "SELECT HOUR(match_date) AS h, COUNT(*) AS n FROM Matches GROUP BY h ORDER BY h",
  )).map((row) => `${row.h}:${row.n}`).join(" "));

  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
