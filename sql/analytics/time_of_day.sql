-- 모드별 시간대·요일 승률. match_date는 UTC이므로 KST로 변환한 뒤 묶는다.
WITH kst AS (
  SELECT d.result, CONVERT_TZ(m.match_date, '+00:00', '+09:00') AS played_at
  FROM Match_Details d
  JOIN Matches m ON m.match_id = d.match_id
  WHERE d.user_id = ? AND m.match_type = ?
)
SELECT CASE
         WHEN HOUR(played_at) < 6 THEN 'DAWN'
         WHEN HOUR(played_at) < 12 THEN 'MORNING'
         WHEN HOUR(played_at) < 18 THEN 'AFTERNOON'
         ELSE 'NIGHT'
       END AS time_band,
       DAYOFWEEK(played_at) AS day_of_week,
       COUNT(*) AS games,
       SUM(result = 'WIN') AS wins
FROM kst
GROUP BY time_band, day_of_week
