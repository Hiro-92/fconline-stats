-- 유저가 기용한 선수별 이긴 경기와 진 경기의 평균 평점. 교체 출전과 몰수 경기는 제외한다.
SELECT ms.spid,
       p.name,
       s.name AS season,
       COUNT(*) AS appearances,
       AVG(ms.rating) AS avg_rating,
       SUM(d.result = 'WIN') AS wins,
       SUM(d.result = 'LOSE') AS losses,
       AVG(CASE WHEN d.result = 'WIN' THEN ms.rating END) AS win_rating,
       AVG(CASE WHEN d.result = 'LOSE' THEN ms.rating END) AS loss_rating
FROM Match_Squad ms
JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
JOIN Matches m ON m.match_id = ms.match_id
JOIN Players p ON p.spid = ms.spid
LEFT JOIN Seasons s ON s.season_id = ms.spid DIV 1000000
WHERE ms.user_id = ? AND m.match_type = ? AND d.match_end_type = 0 AND ms.rating IS NOT NULL AND ms.position <> 28
GROUP BY ms.spid, p.name, s.name
HAVING COUNT(*) >= ?
