-- 플레이 스타일 Z-Score. 모집단은 같은 모드의 경기이고, 몰수 경기는 스탯이 잘리므로 제외한다.
WITH per_match AS (
  SELECT d.user_id,
         d.possession,
         100 * d.pass_success / NULLIF(d.pass_try, 0) AS pass_rate,
         d.shots,
         100 * d.effective_shots / NULLIF(d.shots, 0) AS shot_accuracy,
         d.tackle_try,
         d.fouls,
         d.pass_try
  FROM Match_Details d
  JOIN Matches m ON m.match_id = d.match_id
  WHERE m.match_type = ? AND d.match_end_type = 0
),
z AS (
  SELECT user_id,
         (possession    - AVG(possession)    OVER ()) / NULLIF(STDDEV_POP(possession)    OVER (), 0) AS z_possession,
         (pass_rate     - AVG(pass_rate)     OVER ()) / NULLIF(STDDEV_POP(pass_rate)     OVER (), 0) AS z_pass_rate,
         (shots         - AVG(shots)         OVER ()) / NULLIF(STDDEV_POP(shots)         OVER (), 0) AS z_shots,
         (shot_accuracy - AVG(shot_accuracy) OVER ()) / NULLIF(STDDEV_POP(shot_accuracy) OVER (), 0) AS z_shot_accuracy,
         (tackle_try    - AVG(tackle_try)    OVER ()) / NULLIF(STDDEV_POP(tackle_try)    OVER (), 0) AS z_tackles,
         (fouls         - AVG(fouls)         OVER ()) / NULLIF(STDDEV_POP(fouls)         OVER (), 0) AS z_fouls,
         (pass_try      - AVG(pass_try)      OVER ()) / NULLIF(STDDEV_POP(pass_try)      OVER (), 0) AS z_pass_try
  FROM per_match
)
SELECT COUNT(*) AS games,
       AVG(z_possession) AS dominance,
       (AVG(z_shots) + AVG(z_shot_accuracy)) / 2 AS attack,
       AVG(z_pass_rate) AS build_up,
       AVG(z_tackles) AS pressing,
       -AVG(z_fouls) AS defense,
       AVG(z_pass_try) AS tempo
FROM z
WHERE user_id = ?
