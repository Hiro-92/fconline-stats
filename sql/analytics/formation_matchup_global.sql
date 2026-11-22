-- 모드별 전체 포메이션 상성. 모든 경기를 양쪽 시점에서 한 번씩 센다.
-- 등급 구간을 주면 두 팀 모두 구간 안인 경기만 세어 양쪽 시점의 우위가 계속 부호만 반대가 되게 한다.
SELECT me.formation AS my_formation,
       opp.formation AS opp_formation,
       COUNT(*) AS games,
       SUM(me.result = 'WIN') AS wins,
       SUM(me.result = 'DRAW') AS draws,
       SUM(me.result = 'LOSE') AS losses
FROM Match_Details me
JOIN Match_Details opp ON opp.match_id = me.match_id AND opp.user_id <> me.user_id
JOIN Matches m ON m.match_id = me.match_id
WHERE m.match_type = ? AND me.formation IS NOT NULL AND opp.formation IS NOT NULL
  AND (? IS NULL OR (me.division BETWEEN ? AND ? AND opp.division BETWEEN ? AND ?))
GROUP BY me.formation, opp.formation
