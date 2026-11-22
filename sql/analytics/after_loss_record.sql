-- 직전 연패 수에 따른 다음 경기 성적. 승패는 몰수 경기를 포함한다.
-- 앞 경기와 2시간 넘게 떨어지면 새 세션으로 보고 연패를 0으로 되돌린다.
WITH games AS (
  SELECT d.result, m.match_date,
         LAG(m.match_date) OVER (ORDER BY m.match_date) AS previous_date
  FROM Match_Details d
  JOIN Matches m ON m.match_id = d.match_id
  WHERE d.user_id = ? AND m.match_type = ?
),
sessions AS (
  SELECT result, match_date,
         SUM(previous_date IS NULL OR TIMESTAMPDIFF(MINUTE, previous_date, match_date) > 120) OVER (ORDER BY match_date) AS session_no
  FROM games
),
runs AS (
  -- 이 경기 앞에 나온 패배 아닌 경기 수. 값이 같은 앞선 경기는 모두 패배이므로 그 수가 직전 연패 수다.
  SELECT result, match_date, session_no,
         COALESCE(SUM(result <> 'LOSE') OVER (PARTITION BY session_no ORDER BY match_date ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS run_no
  FROM sessions
),
counted AS (
  SELECT result,
         COUNT(*) OVER (PARTITION BY session_no, run_no ORDER BY match_date ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS losses_before
  FROM runs
)
SELECT LEAST(losses_before, 2) AS losses_before,
       COUNT(*) AS games,
       SUM(result = 'WIN') AS wins,
       SUM(result = 'LOSE') AS losses
FROM counted
GROUP BY LEAST(losses_before, 2)
ORDER BY 1
