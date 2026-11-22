-- 유저의 이긴 경기와 진 경기 스탯 평균. 표준편차로 차이의 크기를 비교한다. 몰수 경기는 제외한다.
WITH games AS (
  SELECT me.result, me.shots, me.effective_shots,
         100 * me.effective_shots / NULLIF(me.shots, 0) AS shot_accuracy,
         me.possession,
         100 * me.pass_success / NULLIF(me.pass_try, 0) AS pass_rate,
         me.pass_try, me.tackle_try,
         100 * me.tackle_success / NULLIF(me.tackle_try, 0) AS tackle_rate,
         me.fouls,
         opp.shots AS opp_shots, opp.effective_shots AS opp_effective_shots
  FROM Match_Details me
  JOIN Match_Details opp ON opp.match_id = me.match_id AND opp.user_id <> me.user_id
  JOIN Matches m ON m.match_id = me.match_id
  WHERE me.user_id = ? AND m.match_type = ? AND me.match_end_type = 0
)
SELECT SUM(result = 'WIN') AS wins, SUM(result = 'LOSE') AS losses, SUM(result = 'DRAW') AS draws,
       AVG(CASE WHEN result = 'WIN' THEN shots END) AS win_shots, AVG(CASE WHEN result = 'LOSE' THEN shots END) AS loss_shots, STDDEV_POP(shots) AS sd_shots,
       AVG(CASE WHEN result = 'WIN' THEN effective_shots END) AS win_effectiveShots, AVG(CASE WHEN result = 'LOSE' THEN effective_shots END) AS loss_effectiveShots, STDDEV_POP(effective_shots) AS sd_effectiveShots,
       AVG(CASE WHEN result = 'WIN' THEN shot_accuracy END) AS win_shotAccuracy, AVG(CASE WHEN result = 'LOSE' THEN shot_accuracy END) AS loss_shotAccuracy, STDDEV_POP(shot_accuracy) AS sd_shotAccuracy,
       AVG(CASE WHEN result = 'WIN' THEN possession END) AS win_possession, AVG(CASE WHEN result = 'LOSE' THEN possession END) AS loss_possession, STDDEV_POP(possession) AS sd_possession,
       AVG(CASE WHEN result = 'WIN' THEN pass_rate END) AS win_passRate, AVG(CASE WHEN result = 'LOSE' THEN pass_rate END) AS loss_passRate, STDDEV_POP(pass_rate) AS sd_passRate,
       AVG(CASE WHEN result = 'WIN' THEN pass_try END) AS win_passTry, AVG(CASE WHEN result = 'LOSE' THEN pass_try END) AS loss_passTry, STDDEV_POP(pass_try) AS sd_passTry,
       AVG(CASE WHEN result = 'WIN' THEN tackle_try END) AS win_tackleTry, AVG(CASE WHEN result = 'LOSE' THEN tackle_try END) AS loss_tackleTry, STDDEV_POP(tackle_try) AS sd_tackleTry,
       AVG(CASE WHEN result = 'WIN' THEN tackle_rate END) AS win_tackleRate, AVG(CASE WHEN result = 'LOSE' THEN tackle_rate END) AS loss_tackleRate, STDDEV_POP(tackle_rate) AS sd_tackleRate,
       AVG(CASE WHEN result = 'WIN' THEN fouls END) AS win_fouls, AVG(CASE WHEN result = 'LOSE' THEN fouls END) AS loss_fouls, STDDEV_POP(fouls) AS sd_fouls,
       AVG(CASE WHEN result = 'WIN' THEN opp_shots END) AS win_oppShots, AVG(CASE WHEN result = 'LOSE' THEN opp_shots END) AS loss_oppShots, STDDEV_POP(opp_shots) AS sd_oppShots,
       AVG(CASE WHEN result = 'WIN' THEN opp_effective_shots END) AS win_oppEffectiveShots, AVG(CASE WHEN result = 'LOSE' THEN opp_effective_shots END) AS loss_oppEffectiveShots, STDDEV_POP(opp_effective_shots) AS sd_oppEffectiveShots
FROM games
