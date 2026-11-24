-- 유저의 최근 정상 종료 경기와 양 팀의 지표, 선발 11명의 전력과 시세 합계.
-- 전력은 실제로 뛴 자리의 OVR + 강화 보너스 + 적응도 보너스의 평균이다. 자리별 OVR이 없으면 주 포지션 OVR을 쓴다.
-- 적응도는 인게임 스쿼드 메이커처럼 모든 선수를 Lv.5(+4)로 둔다. 집중훈련과 팀컬러는 넣지 않는다.
-- 시세는 카드·강화 단계별 가장 최근 값이다. 90일이 넘은 값은 현재 시세로 볼 수 없어 쓰지 않는다. 시세나 능력치를 모르는 선수가 있으면 known 수로 드러낸다.
-- 인벤 시세는 +10까지만 있어, +11 이상 선수는 그 단계 시세가 없으면 같은 카드의 +10 시세로 친다(value_floored). 그래서 선발 가치는 하한이다.
WITH recent AS (
  SELECT d.match_id, m.match_date
  FROM Match_Details d
  JOIN Matches m ON m.match_id = d.match_id
  WHERE d.user_id = ? AND m.match_type = ? AND d.match_end_type = 0 AND d.detail_level = 1
  ORDER BY m.match_date DESC
  LIMIT ?
),
prices AS (
  SELECT spid, grade, price,
         ROW_NUMBER() OVER (PARTITION BY spid, grade ORDER BY price_date DESC, source = 'trade' DESC) AS latest
  FROM Player_Prices
  -- 2026-08-20 BP 단위 변경(1억 BP → 1 BP) 이전 시세는 단위가 1억 배라 쓰지 않는다.
  WHERE price_date >= GREATEST(CURDATE() - INTERVAL 90 DAY, DATE '2026-08-20')
),
power AS (
  SELECT ms.match_id, ms.user_id,
         COUNT(*) AS starters,
         SUM(COALESCE(pp.ovr, p.main_ovr) IS NOT NULL) AS ovr_known,
         AVG(COALESCE(pp.ovr, p.main_ovr) + grade_bonus(ms.grade) + 4) AS power,
         SUM(ms.grade > 10) AS over_ten,
         SUM(COALESCE(pr.price, p10.price)) AS squad_value,
         SUM(COALESCE(pr.price, p10.price) IS NOT NULL) AS value_known,
         SUM(pr.price IS NULL AND p10.price IS NOT NULL) AS value_floored,
         SUM(p.salary) AS salary_total,
         SUM(p.salary IS NOT NULL) AS salary_known
  FROM Match_Squad ms
  JOIN recent r ON r.match_id = ms.match_id
  JOIN Players p ON p.spid = ms.spid
  LEFT JOIN Player_Position_Ovr pp ON pp.spid = ms.spid AND pp.position = ms.position
  LEFT JOIN prices pr ON pr.spid = ms.spid AND pr.grade = ms.grade AND pr.latest = 1
  LEFT JOIN prices p10 ON p10.spid = ms.spid AND p10.grade = 10 AND p10.latest = 1 AND ms.grade > 10
  WHERE ms.position <> 28
  GROUP BY ms.match_id, ms.user_id
)
SELECT r.match_id, r.match_date, me.result, me.formation,
       me.goals + opp.own_goals AS goals, opp.goals + me.own_goals AS conceded,
       me.shots, me.effective_shots, me.pass_try, me.pass_success, me.tackle_try, me.tackle_success, me.fouls, me.red_cards,
       me.possession, me.through_pass_try, me.through_pass_success,
       opp.shots AS opp_shots, opp.effective_shots AS opp_effective_shots, opp.pass_try AS opp_pass_try, opp.pass_success AS opp_pass_success,
       opp.tackle_try AS opp_tackle_try, opp.tackle_success AS opp_tackle_success, opp.red_cards AS opp_red_cards, opp.possession AS opp_possession,
       u.nickname AS opponent,
       mp.starters, mp.ovr_known, mp.power, mp.over_ten, mp.squad_value, mp.value_known, mp.value_floored, mp.salary_total, mp.salary_known,
       op.starters AS opp_starters, op.ovr_known AS opp_ovr_known, op.power AS opp_power, op.over_ten AS opp_over_ten,
       op.squad_value AS opp_squad_value, op.value_known AS opp_value_known, op.value_floored AS opp_value_floored, op.salary_total AS opp_salary_total, op.salary_known AS opp_salary_known
FROM recent r
JOIN Match_Details me ON me.match_id = r.match_id AND me.user_id = ?
JOIN Match_Details opp ON opp.match_id = r.match_id AND opp.user_id <> me.user_id
JOIN Users u ON u.user_id = opp.user_id
LEFT JOIN power mp ON mp.match_id = r.match_id AND mp.user_id = me.user_id
LEFT JOIN power op ON op.match_id = r.match_id AND op.user_id = opp.user_id
ORDER BY r.match_date DESC
