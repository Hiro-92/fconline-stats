-- 나와 같은 등급 구간 구단주의 경기 지표. 내 경기는 상대 팀 기록까지 구간 평균에서 뺀다.
-- 승패는 몰수를 포함하고, 경기당 지표는 몰수 경기를 뺀다. 득점과 실점은 자책골을 더한 실제 스코어다.
-- 결정력(유효 슈팅당 득점)은 시각 기록이 있는 goals로 계산해 자책골을 넣지 않는다.
WITH base AS (
  SELECT d.match_id, d.user_id, d.division, d.result, d.match_end_type,
         d.goals + o.own_goals AS scored,
         o.goals + d.own_goals AS conceded,
         d.goals AS plain_goals,
         o.goals AS opp_plain_goals,
         d.shots, d.effective_shots,
         o.effective_shots AS opp_effective,
         d.possession,
         100 * d.pass_success / NULLIF(d.pass_try, 0) AS pass_rate,
         d.tackle_try AS tackle,
         d.fouls
  FROM Match_Details d
  JOIN Match_Details o ON o.match_id = d.match_id AND o.user_id <> d.user_id
  JOIN Matches m ON m.match_id = d.match_id
  WHERE m.match_type = ?
),
tagged AS (
  SELECT 'me' AS who, b.* FROM base b WHERE b.user_id = ?
  UNION ALL
  SELECT 'peer' AS who, b.* FROM base b
  WHERE b.user_id <> ? AND b.division BETWEEN ? AND ?
    AND NOT EXISTS (SELECT 1 FROM Match_Details x WHERE x.match_id = b.match_id AND x.user_id = ?)
),
normal AS (
  SELECT who, COUNT(*) AS normal_games,
         AVG(scored) AS scored_avg, STDDEV_SAMP(scored) AS scored_sd,
         AVG(conceded) AS conceded_avg, STDDEV_SAMP(conceded) AS conceded_sd,
         AVG(shots) AS shots_avg, STDDEV_SAMP(shots) AS shots_sd,
         AVG(effective_shots) AS effective_avg, STDDEV_SAMP(effective_shots) AS effective_sd,
         AVG(opp_effective) AS opp_effective_avg, STDDEV_SAMP(opp_effective) AS opp_effective_sd,
         AVG(possession) AS possession_avg, STDDEV_SAMP(possession) AS possession_sd,
         AVG(pass_rate) AS pass_rate_avg, STDDEV_SAMP(pass_rate) AS pass_rate_sd,
         AVG(tackle) AS tackle_avg, STDDEV_SAMP(tackle) AS tackle_sd,
         AVG(fouls) AS fouls_avg, STDDEV_SAMP(fouls) AS fouls_sd,
         SUM(plain_goals) AS plain_goals, SUM(effective_shots) AS effective_total,
         SUM(opp_plain_goals) AS opp_plain_goals, SUM(opp_effective) AS opp_effective_total
  FROM tagged
  WHERE match_end_type = 0
  GROUP BY who
),
outcomes AS (
  SELECT who, COUNT(*) AS games, SUM(result = 'WIN') AS wins, SUM(result = 'DRAW') AS draws, SUM(result = 'LOSE') AS losses
  FROM tagged
  GROUP BY who
)
SELECT o.who, o.games, o.wins, o.draws, o.losses, n.*
FROM outcomes o
LEFT JOIN normal n ON n.who = o.who
