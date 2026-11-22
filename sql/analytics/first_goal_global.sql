-- 모드별 전체 경기의 선제 득점·실점 시 결과. 비교 기준으로 쓴다.
-- 등급 구간을 주면 두 팀 모두 구간 안인 경기만 센다. division이 NULL인 팀이 있는 경기도 빠진다.
SELECT first_goal, COUNT(*) AS games, SUM(result = 'WIN') AS wins
FROM v_first_goal v
WHERE match_type = ? AND first_goal IS NOT NULL
  AND (? IS NULL OR NOT EXISTS (
    SELECT 1 FROM Match_Details x
    WHERE x.match_id = v.match_id AND COALESCE(x.division BETWEEN ? AND ?, FALSE) = FALSE
  ))
GROUP BY first_goal
