-- 슈팅과 실점의 위치. 박스 안 중앙은 골문 앞(경기장 폭의 가운데 20%)이다. 페널티 박스 자체가 폭의 약 60%라 그보다 좁게 잡는다. 몰수 경기는 뺀다.
-- 좌표계의 y 방향이 팀마다 같은지 확인하지 않았으므로 좌우 구분 없이 가운데에서 떨어진 거리만 쓴다.
WITH shots AS (
  SELECT s.user_id = ? AS mine,
         CASE WHEN s.in_box = FALSE THEN 'outside'
              WHEN ABS(s.y - 0.5) <= 0.1 THEN 'box_center'
              ELSE 'box_wide' END AS zone,
         s.result
  FROM Match_Shots s
  JOIN Match_Details d ON d.match_id = s.match_id AND d.user_id = s.user_id
  JOIN Matches m ON m.match_id = s.match_id
  JOIN Match_Details me ON me.match_id = s.match_id AND me.user_id = ?
  WHERE m.match_type = ? AND d.match_end_type = 0 AND s.in_box IS NOT NULL AND s.y IS NOT NULL
)
SELECT zone,
       SUM(mine) AS shots,
       SUM(mine AND result = 3) AS goals,
       SUM(NOT mine) AS conceded_shots,
       SUM(NOT mine AND result = 3) AS conceded
FROM shots
GROUP BY zone
