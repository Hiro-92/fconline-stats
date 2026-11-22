-- 유저의 15분 단위 득점과 실점. 90분 이후는 한 구간으로 묶는다. 자책골은 시각 정보가 없어 빠진다.
WITH goals AS (
  SELECT 'SCORED' AS side, g.t
  FROM Match_Details me
  JOIN Matches m ON m.match_id = me.match_id
  JOIN JSON_TABLE(me.goal_times, '$[*]' COLUMNS (t INT PATH '$')) g
  WHERE me.user_id = ? AND m.match_type = ?
  UNION ALL
  SELECT 'CONCEDED', g.t
  FROM Match_Details me
  JOIN Match_Details opp ON opp.match_id = me.match_id AND opp.user_id <> me.user_id
  JOIN Matches m ON m.match_id = me.match_id
  JOIN JSON_TABLE(opp.goal_times, '$[*]' COLUMNS (t INT PATH '$')) g
  WHERE me.user_id = ? AND m.match_type = ?
)
SELECT LEAST(FLOOR(t / 900), 6) AS period,
       SUM(side = 'SCORED') AS scored,
       SUM(side = 'CONCEDED') AS conceded
FROM goals
GROUP BY period
