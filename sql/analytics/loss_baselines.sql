-- 패인 판정의 기준이 되는 분포. 같은 모드의 두 팀 차이의 표준편차와, 전력 차 구간별 결과를 낸다.
-- 한 경기를 한 번만 세고 몰수 경기와 상세 기록이 없는 경기는 뺀다. 전력은 양 팀 모두 9명 이상 알 때만 쓴다.
WITH pairs AS (
  SELECT a.match_id, a.user_id AS a_user, b.user_id AS b_user, a.result AS a_result,
         a.effective_shots - b.effective_shots AS effective_diff,
         a.shots - b.shots AS shots_diff,
         100 * a.pass_success / NULLIF(a.pass_try, 0) - 100 * b.pass_success / NULLIF(b.pass_try, 0) AS pass_rate_diff,
         100 * a.tackle_success / NULLIF(a.tackle_try, 0) - 100 * b.tackle_success / NULLIF(b.tackle_try, 0) AS tackle_rate_diff
  FROM Match_Details a
  JOIN Match_Details b ON b.match_id = a.match_id AND a.user_id < b.user_id
  JOIN Matches m ON m.match_id = a.match_id
  WHERE m.match_type = ? AND a.match_end_type = 0 AND a.detail_level = 1 AND b.detail_level = 1
),
power AS (
  SELECT ms.match_id, ms.user_id, SUM(COALESCE(pp.ovr, p.main_ovr) IS NOT NULL) AS known,
         AVG(COALESCE(pp.ovr, p.main_ovr) + CASE ms.grade WHEN 2 THEN 1 WHEN 3 THEN 2 WHEN 4 THEN 4 WHEN 5 THEN 6 WHEN 6 THEN 8 WHEN 7 THEN 11 WHEN 8 THEN 15 WHEN 9 THEN 17
                               WHEN 10 THEN 19 WHEN 11 THEN 21 WHEN 12 THEN 24 WHEN 13 THEN 27 ELSE 0 END) AS power
  FROM Match_Squad ms
  JOIN pairs ON pairs.match_id = ms.match_id
  JOIN Players p ON p.spid = ms.spid
  LEFT JOIN Player_Position_Ovr pp ON pp.spid = ms.spid AND pp.position = ms.position
  WHERE ms.position <> 28
  GROUP BY ms.match_id, ms.user_id
),
gaps AS (
  SELECT pairs.*, pa.power - pb.power AS power_diff
  FROM pairs
  LEFT JOIN power pa ON pa.match_id = pairs.match_id AND pa.user_id = pairs.a_user AND pa.known >= 9
  LEFT JOIN power pb ON pb.match_id = pairs.match_id AND pb.user_id = pairs.b_user AND pb.known >= 9
)
SELECT COUNT(*) AS games,
       STDDEV_POP(effective_diff) AS effective_sd,
       STDDEV_POP(shots_diff) AS shots_sd,
       STDDEV_POP(pass_rate_diff) AS pass_rate_sd,
       STDDEV_POP(tackle_rate_diff) AS tackle_rate_sd,
       COUNT(power_diff) AS power_games,
       STDDEV_POP(power_diff) AS power_sd,
       -- 전력이 높은 팀 기준의 결과. 동률은 0으로 두어 구간 표에서 빠지지 않게 한다.
       SUM(ABS(power_diff) < 2) AS gap0_games,
       SUM(ABS(power_diff) < 2 AND ((power_diff >= 0 AND a_result = 'WIN') OR (power_diff < 0 AND a_result = 'LOSE'))) AS gap0_wins,
       SUM(ABS(power_diff) < 2 AND ((power_diff >= 0 AND a_result = 'LOSE') OR (power_diff < 0 AND a_result = 'WIN'))) AS gap0_losses,
       SUM(ABS(power_diff) >= 2 AND ABS(power_diff) < 5) AS gap1_games,
       SUM(ABS(power_diff) >= 2 AND ABS(power_diff) < 5 AND ((power_diff >= 0 AND a_result = 'WIN') OR (power_diff < 0 AND a_result = 'LOSE'))) AS gap1_wins,
       SUM(ABS(power_diff) >= 2 AND ABS(power_diff) < 5 AND ((power_diff >= 0 AND a_result = 'LOSE') OR (power_diff < 0 AND a_result = 'WIN'))) AS gap1_losses,
       SUM(ABS(power_diff) >= 5 AND ABS(power_diff) < 10) AS gap2_games,
       SUM(ABS(power_diff) >= 5 AND ABS(power_diff) < 10 AND ((power_diff >= 0 AND a_result = 'WIN') OR (power_diff < 0 AND a_result = 'LOSE'))) AS gap2_wins,
       SUM(ABS(power_diff) >= 5 AND ABS(power_diff) < 10 AND ((power_diff >= 0 AND a_result = 'LOSE') OR (power_diff < 0 AND a_result = 'WIN'))) AS gap2_losses,
       SUM(ABS(power_diff) >= 10) AS gap3_games,
       SUM(ABS(power_diff) >= 10 AND ((power_diff >= 0 AND a_result = 'WIN') OR (power_diff < 0 AND a_result = 'LOSE'))) AS gap3_wins,
       SUM(ABS(power_diff) >= 10 AND ((power_diff >= 0 AND a_result = 'LOSE') OR (power_diff < 0 AND a_result = 'WIN'))) AS gap3_losses
FROM gaps
