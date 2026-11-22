-- 모드별로 많이 출전한 선수와 평균 평점. 급여 입력 대상을 고를 때도 쓴다.
SELECT ms.spid,
       p.name,
       s.name AS season,
       p.salary,
       COUNT(*) AS appearances,
       AVG(ms.rating) AS avg_rating
FROM Match_Squad ms
JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
JOIN Matches m ON m.match_id = ms.match_id
JOIN Players p ON p.spid = ms.spid
LEFT JOIN Seasons s ON s.season_id = ms.spid DIV 1000000
WHERE m.match_type = ? AND d.match_end_type = 0 AND ms.rating IS NOT NULL
  AND (? IS NULL OR d.division BETWEEN ? AND ?)
GROUP BY ms.spid, p.name, s.name, p.salary
ORDER BY appearances DESC, ms.spid
LIMIT ?
