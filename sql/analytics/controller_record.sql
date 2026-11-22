-- 조작 방식별 성적. 같은 방식끼리의 경기는 빼고, 내가 그 방식으로 치른 경기 수를 함께 낸다. 몰수 경기는 뺀다.
SELECT a.controller,
       COUNT(CASE WHEN a.controller <> b.controller THEN 1 END) AS games,
       SUM(a.controller <> b.controller AND a.result = 'WIN') AS wins,
       SUM(a.controller <> b.controller AND a.result = 'LOSE') AS losses,
       SUM(a.user_id = ?) AS my_games
FROM Match_Details a
JOIN Match_Details b ON b.match_id = a.match_id AND b.user_id <> a.user_id
JOIN Matches m ON m.match_id = a.match_id
WHERE m.match_type = ? AND a.match_end_type = 0 AND a.controller IS NOT NULL AND b.controller IS NOT NULL
GROUP BY a.controller
ORDER BY games DESC
