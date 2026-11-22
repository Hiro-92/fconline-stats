-- 실점 진단. 한 행이 한 팀의 한 경기 수비 기록이고, 값은 그 경기 상대 팀이 만든 슈팅·실점이다.
-- 'mine'은 이 유저의 경기, 'base'는 같은 모드 다른 팀의 경기다(등급 구간을 주면 그 구간 팀만). 기준값에서는 내가 뛴 경기를 양 팀 모두 뺀다.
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
         COALESCE(late.n, 0) AS late_conceded,
         100 * d.tackle_success / NULLIF(d.tackle_try, 0) AS tackle_rate
  FROM Match_Details d
  JOIN Match_Details o ON o.match_id = d.match_id AND o.user_id <> d.user_id
  JOIN Matches m ON m.match_id = d.match_id
  LEFT JOIN late ON late.match_id = o.match_id AND late.user_id = o.user_id
  WHERE m.match_type = ? AND d.match_end_type = 0 AND d.detail_level = 1 AND o.detail_level = 1
),
tagged AS (
  SELECT 'mine' AS scope, defense.* FROM defense WHERE user_id = ?
  UNION ALL
  SELECT 'base' AS scope, defense.* FROM defense
  WHERE (? IS NULL OR division BETWEEN ? AND ?)
    AND NOT EXISTS (SELECT 1 FROM Match_Details x WHERE x.match_id = defense.match_id AND x.user_id = ?)
)
SELECT scope, COUNT(*) AS games,
       SUM(conceded) AS conceded_total, SUM(opp_effective) AS opp_effective_total,
       AVG(conceded) AS conceded, STDDEV_SAMP(conceded) AS conceded_sd,
       AVG(opp_effective) AS opp_effective, STDDEV_SAMP(opp_effective) AS opp_effective_sd,
       AVG(opp_box_shots) AS opp_box_shots, STDDEV_SAMP(opp_box_shots) AS opp_box_shots_sd,
       AVG(conceded_in_box) AS conceded_in_box, STDDEV_SAMP(conceded_in_box) AS conceded_in_box_sd,
       AVG(opp_out_shots) AS opp_out_shots, STDDEV_SAMP(opp_out_shots) AS opp_out_shots_sd,
       AVG(conceded_out_box) AS conceded_out_box, STDDEV_SAMP(conceded_out_box) AS conceded_out_box_sd,
       AVG(conceded_heading) AS conceded_heading, STDDEV_SAMP(conceded_heading) AS conceded_heading_sd,
       AVG(opp_through) AS opp_through, STDDEV_SAMP(opp_through) AS opp_through_sd,
       AVG(late_conceded) AS late_conceded, STDDEV_SAMP(late_conceded) AS late_conceded_sd,
       AVG(opp_possession) AS opp_possession, STDDEV_SAMP(opp_possession) AS opp_possession_sd,
       AVG(tackle_rate) AS tackle_rate, STDDEV_SAMP(tackle_rate) AS tackle_rate_sd
FROM tagged
GROUP BY scope
