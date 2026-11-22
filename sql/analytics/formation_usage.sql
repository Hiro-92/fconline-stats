-- 모드별 포메이션 사용 횟수와 승률. 베스트 11의 포메이션 선택지로 쓴다. 등급 구간은 그 팀의 등급으로 거른다.
SELECT d.formation, COUNT(*) AS games, SUM(d.result = 'WIN') AS wins
FROM Match_Details d
JOIN Matches m ON m.match_id = d.match_id
WHERE m.match_type = ? AND d.formation IS NOT NULL
  AND (? IS NULL OR d.division BETWEEN ? AND ?)
GROUP BY d.formation
ORDER BY games DESC, d.formation
