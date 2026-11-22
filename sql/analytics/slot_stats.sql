-- 해당 모드의 자리별 선수 평균 평점과 그 자리 전체 합계. 몰수 경기와 미출전은 제외한다.
-- 내가 뛴 경기는 내 팀과 상대 팀 모두 뺀다. 내 기록이 기준에 섞이지 않고, 나를 이긴 팀의 높은 평점으로 기준이 부풀지도 않는다.
WITH apps AS (
  SELECT ms.position, ms.spid, COUNT(*) AS appearances, SUM(ms.rating) AS total
  FROM Match_Squad ms
  JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
  JOIN Matches m ON m.match_id = ms.match_id
  WHERE m.match_type = ? AND d.match_end_type = 0 AND ms.rating IS NOT NULL
    AND (? IS NULL OR d.division BETWEEN ? AND ?)
    AND ms.position IN (?)
    AND NOT EXISTS (SELECT 1 FROM Match_Details x WHERE x.match_id = ms.match_id AND x.user_id = ?)
  GROUP BY ms.position, ms.spid
)
SELECT a.position, a.spid, p.name, s.name AS season, p.salary, a.appearances, a.total,
       a.total / a.appearances AS avg_rating,
       SUM(a.total) OVER (PARTITION BY a.position) AS slot_total,
       SUM(a.appearances) OVER (PARTITION BY a.position) AS slot_appearances
FROM apps a
JOIN Players p ON p.spid = a.spid
LEFT JOIN Seasons s ON s.season_id = a.spid DIV 1000000
