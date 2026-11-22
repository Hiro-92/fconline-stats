-- 해당 포메이션에서 가장 많이 쓰인 선발 배치(포지션 코드 11개). 몰수 경기는 제외한다.
WITH lineups AS (
  SELECT GROUP_CONCAT(ms.position ORDER BY ms.position) AS arrangement
  FROM Match_Squad ms
  JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
  JOIN Matches m ON m.match_id = ms.match_id
  WHERE m.match_type = ? AND d.formation = ? AND d.match_end_type = 0 AND ms.position <> 28
    AND (? IS NULL OR d.division BETWEEN ? AND ?)
  GROUP BY ms.match_id, ms.user_id
)
SELECT arrangement, COUNT(*) AS games
FROM lineups
GROUP BY arrangement
ORDER BY games DESC, arrangement
LIMIT 1
