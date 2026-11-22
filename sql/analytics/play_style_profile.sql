-- 추천에 쓰는 플레이 성향. 유저와 같은 모드 전체의 비율을 나란히 낸다. 몰수와 상세 기록이 없는 경기는 뺀다.
SELECT CASE WHEN d.user_id = ? THEN 'me' ELSE 'all' END AS who,
       COUNT(*) AS games,
       SUM(d.through_pass_try) / NULLIF(SUM(d.pass_try), 0) AS through_share,
       SUM(d.long_pass_try) / NULLIF(SUM(d.pass_try), 0) AS long_share,
       SUM(d.driven_pass_try + d.lobbed_through_pass_try) / NULLIF(SUM(d.pass_try), 0) AS direct_share,
       AVG(squad.dribble_try) AS dribble_try,
       SUM(d.shots_out_box) / NULLIF(SUM(d.shots), 0) AS long_shot_share,
       SUM(d.shots_heading) / NULLIF(SUM(d.shots), 0) AS heading_share,
       AVG(d.tackle_try) AS tackle_try
FROM Match_Details d
JOIN Matches m ON m.match_id = d.match_id
JOIN (
  SELECT match_id, user_id, SUM(dribble_try) AS dribble_try
  FROM Match_Squad
  WHERE rating IS NOT NULL
  GROUP BY match_id, user_id
) squad ON squad.match_id = d.match_id AND squad.user_id = d.user_id
WHERE m.match_type = ? AND d.match_end_type = 0 AND d.detail_level = 1
GROUP BY who
