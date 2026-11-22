-- 유저가 해당 모드 최근 경기에 쓴 선발 라인업과, 그 선수가 그 자리에서 낸 내 경기 기록.
-- 선수 정보가 없는 몰수패 경기는 자연히 비어 건너뛴다.
WITH latest AS (
  SELECT d.match_id
  FROM Match_Details d
  JOIN Matches m ON m.match_id = d.match_id
  WHERE d.user_id = ? AND m.match_type = ? AND d.formation IS NOT NULL
  ORDER BY m.match_date DESC
  LIMIT 1
),
my_stats AS (
  SELECT ms.position, ms.spid, COUNT(*) AS appearances, AVG(ms.rating) AS avg_rating
  FROM Match_Squad ms
  JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
  JOIN Matches m ON m.match_id = ms.match_id
  WHERE ms.user_id = ? AND m.match_type = ? AND d.match_end_type = 0 AND ms.rating IS NOT NULL
  GROUP BY ms.position, ms.spid
)
SELECT ms.position, ms.spid, p.name, s.name AS season, p.salary, my.appearances, my.avg_rating
FROM Match_Squad ms
JOIN latest ON latest.match_id = ms.match_id
JOIN Players p ON p.spid = ms.spid
LEFT JOIN Seasons s ON s.season_id = ms.spid DIV 1000000
LEFT JOIN my_stats my ON my.position = ms.position AND my.spid = ms.spid
WHERE ms.user_id = ? AND ms.position <> 28
ORDER BY ms.position
