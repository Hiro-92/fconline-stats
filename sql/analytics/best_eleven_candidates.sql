-- 포메이션의 자리별 평점 상위 후보. 같은 선수가 두 자리에서 뽑히지 않도록 자리마다 여러 명을 낸다.
WITH apps AS (
  SELECT ms.position, ms.spid, ms.rating
  FROM Match_Squad ms
  JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
  JOIN Matches m ON m.match_id = ms.match_id
  WHERE m.match_type = ? AND d.formation = ? AND d.match_end_type = 0
    AND (? IS NULL OR d.division BETWEEN ? AND ?)
    AND ms.rating IS NOT NULL AND ms.position IN (?)
),
scored AS (
  SELECT position,
         spid,
         COUNT(*) AS appearances,
         AVG(rating) AS avg_rating,
         ROW_NUMBER() OVER (PARTITION BY position ORDER BY AVG(rating) DESC, COUNT(*) DESC, spid) AS slot_rank
  FROM apps
  GROUP BY position, spid
  HAVING COUNT(*) >= ?
)
SELECT c.position, c.spid, p.name, s.name AS season, p.salary, c.appearances, c.avg_rating
FROM scored c
JOIN Players p ON p.spid = c.spid
LEFT JOIN Seasons s ON s.season_id = c.spid DIV 1000000
WHERE c.slot_rank <= 12
ORDER BY c.position, c.slot_rank
