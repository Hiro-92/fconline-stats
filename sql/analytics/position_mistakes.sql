-- 유저의 자리별 미스와 같은 자리의 기준값. 자리마다 공을 다루는 양이 달라 같은 자리끼리만 비교한다.
-- 미스 = 패스 실패 + 공 경합 실패 + 드리블 실패. 몰수 경기, 미출전, 상세 기록이 없는 경기는 뺀다.
-- 기준값에서는 내가 뛴 경기를 양 팀 모두 뺀다. 등급 구간을 주면 그 구간의 팀만 기준으로 쓴다.
WITH apps AS (
  SELECT ms.position, ms.user_id, ms.match_id, ms.spid,
         (ms.pass_try - ms.pass_success) AS pass_miss,
         (ms.possession_try - ms.possession_success) AS possession_lost,
         (ms.dribble_try - ms.dribble_success) AS dribble_fail,
         ms.pass_try, ms.pass_success, ms.rating, ms.goals, ms.assists, ms.shots, ms.effective_shots,
         ms.tackle_try, ms.tackles, ms.intercepts, d.division, m.match_date
  FROM Match_Squad ms
  JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
  JOIN Matches m ON m.match_id = ms.match_id
  WHERE m.match_type = ? AND d.match_end_type = 0 AND d.detail_level = 1 AND ms.rating IS NOT NULL AND ms.position <> 28
),
mine AS (
  SELECT position, COUNT(*) AS games,
         AVG(pass_miss + possession_lost + dribble_fail) AS mistakes,
         STDDEV_SAMP(pass_miss + possession_lost + dribble_fail) AS mistakes_sd,
         AVG(pass_miss) AS pass_miss, AVG(possession_lost) AS possession_lost, AVG(dribble_fail) AS dribble_fail,
         100 * SUM(pass_success) / NULLIF(SUM(pass_try), 0) AS pass_rate,
         AVG(rating) AS rating, AVG(goals + assists) AS attack_points, AVG(tackles + intercepts) AS defensive_actions
  FROM apps
  WHERE user_id = ?
  GROUP BY position
),
-- 자리마다 가장 많이 뛴 선수. 출전 수가 같으면 더 최근에 뛴 선수를 고른다.
top_player AS (
  SELECT position, spid
  FROM (
    SELECT position, spid,
           ROW_NUMBER() OVER (PARTITION BY position ORDER BY COUNT(*) DESC, MAX(match_date) DESC) AS rn
    FROM apps
    WHERE user_id = ?
    GROUP BY position, spid
  ) ranked
  WHERE rn = 1
),
others AS (
  SELECT position, COUNT(*) AS games,
         AVG(pass_miss + possession_lost + dribble_fail) AS mistakes,
         STDDEV_SAMP(pass_miss + possession_lost + dribble_fail) AS mistakes_sd,
         100 * SUM(pass_success) / NULLIF(SUM(pass_try), 0) AS pass_rate,
         AVG(rating) AS rating, AVG(goals + assists) AS attack_points, AVG(tackles + intercepts) AS defensive_actions
  FROM apps a
  WHERE (? IS NULL OR a.division BETWEEN ? AND ?)
    AND NOT EXISTS (SELECT 1 FROM Match_Details x WHERE x.match_id = a.match_id AND x.user_id = ?)
  GROUP BY position
)
SELECT m.position, m.games, m.mistakes, m.mistakes_sd, m.pass_miss, m.possession_lost, m.dribble_fail, m.pass_rate, m.rating, m.attack_points, m.defensive_actions,
       o.games AS base_games, o.mistakes AS base_mistakes, o.mistakes_sd AS base_mistakes_sd, o.pass_rate AS base_pass_rate, o.rating AS base_rating,
       o.attack_points AS base_attack_points, o.defensive_actions AS base_defensive_actions,
       t.spid AS top_spid, p.name AS top_name
FROM mine m
LEFT JOIN others o ON o.position = m.position
LEFT JOIN top_player t ON t.position = m.position
LEFT JOIN Players p ON p.spid = t.spid
ORDER BY m.position
