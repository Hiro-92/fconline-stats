-- 경기별 선제 득점 여부. 득점 시각이 없는 자책골 경기와 같은 초에 득점한 경기는 판별할 수 없어 NULL이다.
CREATE OR REPLACE VIEW v_first_goal AS
SELECT t.match_id,
       t.user_id,
       t.match_type,
       t.result,
       CASE
         WHEN t.my_first IS NULL AND t.opp_first IS NULL THEN NULL
         WHEN t.my_first = t.opp_first THEN NULL
         WHEN t.opp_first IS NULL OR t.my_first < t.opp_first THEN 'SCORED'
         ELSE 'CONCEDED'
       END AS first_goal
FROM (
  SELECT me.match_id,
         me.user_id,
         m.match_type,
         me.result,
         (SELECT MIN(g.t) FROM JSON_TABLE(me.goal_times, '$[*]' COLUMNS (t INT PATH '$')) g) AS my_first,
         (SELECT MIN(g.t) FROM JSON_TABLE(opp.goal_times, '$[*]' COLUMNS (t INT PATH '$')) g) AS opp_first
  FROM Match_Details me
  JOIN Match_Details opp ON opp.match_id = me.match_id AND opp.user_id <> me.user_id
  JOIN Matches m ON m.match_id = me.match_id
  WHERE me.own_goals = 0 AND opp.own_goals = 0
) t;
