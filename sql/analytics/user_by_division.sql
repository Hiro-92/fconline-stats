-- 유저의 등급별 전적과 경기 지표. 승패는 몰수를 포함하고, 경기당 지표는 몰수 경기를 뺀다.
SELECT d.division,
       COUNT(*) AS games,
       SUM(d.result = 'WIN') AS wins,
       SUM(d.result = 'DRAW') AS draws,
       SUM(d.result = 'LOSE') AS losses,
       AVG(CASE WHEN d.match_end_type = 0 THEN d.goals + o.own_goals END) AS scored,
       AVG(CASE WHEN d.match_end_type = 0 THEN o.goals + d.own_goals END) AS conceded,
       AVG(CASE WHEN d.match_end_type = 0 THEN d.effective_shots END) AS effective,
       AVG(CASE WHEN d.match_end_type = 0 THEN o.effective_shots END) AS opp_effective
FROM Match_Details d
JOIN Match_Details o ON o.match_id = d.match_id AND o.user_id <> d.user_id
JOIN Matches m ON m.match_id = d.match_id
WHERE d.user_id = ? AND m.match_type = ? AND d.division IS NOT NULL
GROUP BY d.division
ORDER BY d.division
