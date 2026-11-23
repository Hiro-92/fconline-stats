-- 실점 진단의 유저 몫. 한 행이 한 팀의 한 경기 수비 기록이고, 값은 그 경기 상대 팀이 만든 슈팅·실점이다.
-- 'mine'은 이 유저의 수비 기록, 'touched'는 이 유저가 뛴 경기의 양 팀 수비 기록이다(등급 구간을 주면 그 구간 팀만).
-- 기준값은 모드 전체 합계(conceded_totals.sql, 캐시)에서 'touched'를 빼서 만든다. 그래서 이 쿼리는 내 경기만 읽는다.
-- 행 정의는 conceded_totals.sql과 같아야 한다. 몰수 경기와 양 팀 중 한쪽이라도 상세 기록이 없는 경기는 뺀다.
WITH my_matches AS (
  SELECT x.match_id
  FROM Match_Details x
  JOIN Matches m ON m.match_id = x.match_id
  WHERE x.user_id = ? AND m.match_type = ?
),
defense AS (
  SELECT d.user_id, d.match_id, d.division,
         o.goals AS conceded,
         o.effective_shots AS opp_effective,
         o.shots_in_box AS opp_box_shots,
         o.goals_in_box AS conceded_in_box,
         o.shots_out_box AS opp_out_shots,
         o.goals_out_box AS conceded_out_box,
         o.goals_heading AS conceded_heading,
         o.through_pass_success AS opp_through,
         o.possession AS opp_possession,
         (SELECT COUNT(*) FROM JSON_TABLE(o.goal_times, '$[*]' COLUMNS (t INT PATH '$')) g WHERE g.t >= 4500) AS late_conceded,
         100 * d.tackle_success / NULLIF(d.tackle_try, 0) AS tackle_rate
  FROM my_matches mm
  JOIN Match_Details d ON d.match_id = mm.match_id
  JOIN Match_Details o ON o.match_id = d.match_id AND o.user_id <> d.user_id
  WHERE d.match_end_type = 0 AND d.detail_level = 1 AND o.detail_level = 1
),
tagged AS (
  SELECT 'mine' AS scope, defense.* FROM defense WHERE user_id = ?
  UNION ALL
  SELECT 'touched' AS scope, defense.* FROM defense WHERE (? IS NULL OR division BETWEEN ? AND ?)
)
SELECT scope, COUNT(*) AS games,
       COUNT(conceded) AS conceded_n, SUM(conceded) AS conceded_s, SUM(conceded * conceded) AS conceded_q,
       COUNT(opp_effective) AS opp_effective_n, SUM(opp_effective) AS opp_effective_s, SUM(opp_effective * opp_effective) AS opp_effective_q,
       COUNT(opp_box_shots) AS opp_box_shots_n, SUM(opp_box_shots) AS opp_box_shots_s, SUM(opp_box_shots * opp_box_shots) AS opp_box_shots_q,
       COUNT(conceded_in_box) AS conceded_in_box_n, SUM(conceded_in_box) AS conceded_in_box_s, SUM(conceded_in_box * conceded_in_box) AS conceded_in_box_q,
       COUNT(opp_out_shots) AS opp_out_shots_n, SUM(opp_out_shots) AS opp_out_shots_s, SUM(opp_out_shots * opp_out_shots) AS opp_out_shots_q,
       COUNT(conceded_out_box) AS conceded_out_box_n, SUM(conceded_out_box) AS conceded_out_box_s, SUM(conceded_out_box * conceded_out_box) AS conceded_out_box_q,
       COUNT(conceded_heading) AS conceded_heading_n, SUM(conceded_heading) AS conceded_heading_s, SUM(conceded_heading * conceded_heading) AS conceded_heading_q,
       COUNT(opp_through) AS opp_through_n, SUM(opp_through) AS opp_through_s, SUM(opp_through * opp_through) AS opp_through_q,
       COUNT(late_conceded) AS late_conceded_n, SUM(late_conceded) AS late_conceded_s, SUM(late_conceded * late_conceded) AS late_conceded_q,
       COUNT(opp_possession) AS opp_possession_n, SUM(opp_possession) AS opp_possession_s, SUM(opp_possession * opp_possession) AS opp_possession_q,
       COUNT(tackle_rate) AS tackle_rate_n, SUM(tackle_rate) AS tackle_rate_s, SUM(tackle_rate * tackle_rate) AS tackle_rate_q
FROM tagged
GROUP BY scope
