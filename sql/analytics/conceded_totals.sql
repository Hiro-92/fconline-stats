-- 실점 진단 기준값의 원재료. 같은 모드(등급 구간을 주면 그 구간 팀) 모든 팀 수비 기록의 개수·합·제곱합이다.
-- 유저와 상관없어 분석 캐시에 저장한다. 기준값은 이 합계에서 그 유저가 뛴 경기 몫(conceded_profile.sql의 'touched')을 빼서 만든다.
-- 한 행이 한 팀의 한 경기 수비 기록이고, 값은 그 경기 상대 팀이 만든 슈팅·실점이다. 행 정의는 conceded_profile.sql과 같아야 한다.
-- 몰수 경기와 양 팀 중 한쪽이라도 상세 기록이 없는 경기는 뺀다. 75분(4,500초) 이후 실점은 추가 시간을 포함한다.
WITH late AS (
  SELECT o.match_id, o.user_id, COUNT(*) AS n
  FROM Match_Details o
  JOIN Matches m ON m.match_id = o.match_id
  JOIN JSON_TABLE(o.goal_times, '$[*]' COLUMNS (t INT PATH '$')) g
  WHERE m.match_type = ? AND g.t >= 4500
  GROUP BY o.match_id, o.user_id
),
defense AS (
  SELECT o.goals AS conceded,
         o.effective_shots AS opp_effective,
         o.shots_in_box AS opp_box_shots,
         o.goals_in_box AS conceded_in_box,
         o.shots_out_box AS opp_out_shots,
         o.goals_out_box AS conceded_out_box,
         o.goals_heading AS conceded_heading,
         o.through_pass_success AS opp_through,
         o.possession AS opp_possession,
         COALESCE(late.n, 0) AS late_conceded,
         100 * d.tackle_success / NULLIF(d.tackle_try, 0) AS tackle_rate
  FROM Match_Details d
  JOIN Match_Details o ON o.match_id = d.match_id AND o.user_id <> d.user_id
  JOIN Matches m ON m.match_id = d.match_id
  LEFT JOIN late ON late.match_id = o.match_id AND late.user_id = o.user_id
  WHERE m.match_type = ? AND d.match_end_type = 0 AND d.detail_level = 1 AND o.detail_level = 1
    AND (? IS NULL OR d.division BETWEEN ? AND ?)
)
SELECT 'all' AS scope, COUNT(*) AS games,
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
FROM defense
