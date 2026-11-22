-- 승리 조건: 같은 경기의 두 팀을 비교해, 지표에서 앞선 쪽이 이긴 비율을 구한다.
-- 한 경기를 한 번만 세고, 지표가 같은 경기와 몰수 경기는 제외한다. 파울은 적은 쪽을 앞선 것으로 본다.
-- 등급 구간을 주면 두 팀 모두 구간 안인 경기만 센다.
WITH pairs AS (
  SELECT a.result, a.shots AS a_shots, b.shots AS b_shots,
         a.effective_shots AS a_effective, b.effective_shots AS b_effective,
         100 * a.effective_shots / NULLIF(a.shots, 0) AS a_accuracy, 100 * b.effective_shots / NULLIF(b.shots, 0) AS b_accuracy,
         a.possession AS a_possession, b.possession AS b_possession,
         100 * a.pass_success / NULLIF(a.pass_try, 0) AS a_pass_rate, 100 * b.pass_success / NULLIF(b.pass_try, 0) AS b_pass_rate,
         a.pass_try AS a_pass_try, b.pass_try AS b_pass_try,
         a.tackle_try AS a_tackle, b.tackle_try AS b_tackle,
         100 * a.tackle_success / NULLIF(a.tackle_try, 0) AS a_tackle_rate, 100 * b.tackle_success / NULLIF(b.tackle_try, 0) AS b_tackle_rate,
         -a.fouls AS a_fouls, -b.fouls AS b_fouls
  FROM Match_Details a
  JOIN Match_Details b ON b.match_id = a.match_id AND a.user_id < b.user_id
  JOIN Matches m ON m.match_id = a.match_id
  WHERE m.match_type = ? AND a.match_end_type = 0
    AND (? IS NULL OR (a.division BETWEEN ? AND ? AND b.division BETWEEN ? AND ?))
),
stats AS (
  SELECT 'effectiveShots' AS stat, result, a_effective AS a, b_effective AS b FROM pairs
  UNION ALL SELECT 'shots', result, a_shots, b_shots FROM pairs
  UNION ALL SELECT 'shotAccuracy', result, a_accuracy, b_accuracy FROM pairs
  UNION ALL SELECT 'possession', result, a_possession, b_possession FROM pairs
  UNION ALL SELECT 'passRate', result, a_pass_rate, b_pass_rate FROM pairs
  UNION ALL SELECT 'passTry', result, a_pass_try, b_pass_try FROM pairs
  UNION ALL SELECT 'tackleTry', result, a_tackle, b_tackle FROM pairs
  UNION ALL SELECT 'tackleRate', result, a_tackle_rate, b_tackle_rate FROM pairs
  UNION ALL SELECT 'fewerFouls', result, a_fouls, b_fouls FROM pairs
)
SELECT stat,
       COUNT(*) AS games,
       SUM((a > b AND result = 'WIN') OR (a < b AND result = 'LOSE')) AS leader_wins,
       SUM((a > b AND result = 'LOSE') OR (a < b AND result = 'WIN')) AS leader_losses
FROM stats
WHERE a IS NOT NULL AND b IS NOT NULL AND a <> b
GROUP BY stat
