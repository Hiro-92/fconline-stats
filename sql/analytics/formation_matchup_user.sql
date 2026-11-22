-- 유저 한 명의 모드별 포메이션 상성.
SELECT me.formation AS my_formation,
       opp.formation AS opp_formation,
       COUNT(*) AS games,
       SUM(me.result = 'WIN') AS wins,
       SUM(me.result = 'DRAW') AS draws,
       SUM(me.result = 'LOSE') AS losses
FROM Match_Details me
JOIN Match_Details opp ON opp.match_id = me.match_id AND opp.user_id <> me.user_id
JOIN Matches m ON m.match_id = me.match_id
WHERE me.user_id = ? AND m.match_type = ? AND me.formation IS NOT NULL AND opp.formation IS NOT NULL
GROUP BY me.formation, opp.formation
ORDER BY games DESC, my_formation, opp_formation
