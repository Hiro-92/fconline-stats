-- 구간 메타의 기본 단위: 경기의 한 팀(선발 11명). 정상 종료 경기만, 등급 구간을 주면 그 팀의 등급이 구간 안인 팀만 센다.
-- 팀 OVR = 선발 11명(골키퍼 포함)의 '뛴 자리 OVR + 강화 보너스 + 적응도 Lv.5(+4)' 평균. 인게임처럼 골키퍼도 같은 방식으로 센다.
--   강화 단계는 상세 기록을 받은 경기에만 있다. 강화를 모르는 선수는 0강으로 치면 OVR이 15~19 낮게 나오므로 평균에서 뺀다.
--   ovr_known은 자리 OVR과 강화 단계를 모두 아는 선수 수다. 팀컬러(소속 선수의 '전체 능력치')는 코드에서 더하고, 집중훈련은 넣지 않는다.
-- 선발 가치 = 선발 11명의 같은 강화 단계 시세 합계. 인게임 '구단가치'(등록 선수 50명)와 다르다.
--   90일이 지난 시세와 2026-08-20 BP 단위 변경 이전 시세는 쓰지 않고, 같은 날이면 실제 거래가를 먼저 쓴다.
--   인벤 시세는 +10까지만 있다. +11 이상 선수는 그 단계 시세가 없으면 같은 카드의 +10 시세로 친다(value_floored).
--   강화 단계가 오르면 시세도 오르므로(실제 거래 +11 ÷ 인벤 +10 = 1.1~80배) 이 합계는 그 팀 선발 가치의 하한이다.
-- 팀컬러는 소속·국적 규칙이 있어 코드(src/lib/meta.ts)에서 계산하고, 여기서는 선발 카드 목록을 함께 넘긴다.
WITH sides AS (
  SELECT d.match_id, d.user_id, d.result
  FROM Match_Details d
  JOIN Matches m ON m.match_id = d.match_id
  WHERE m.match_type = ? AND d.match_end_type = 0 AND d.formation IS NOT NULL
    AND (? IS NULL OR d.division BETWEEN ? AND ?)
),
prices AS (
  SELECT spid, grade, price,
         ROW_NUMBER() OVER (PARTITION BY spid, grade ORDER BY price_date DESC, source = 'trade' DESC) AS latest
  FROM Player_Prices
  -- 2026-08-20 BP 단위 변경(1억 BP → 1 BP) 이전 시세는 단위가 1억 배라 쓰지 않는다.
  WHERE price_date >= GREATEST(CURDATE() - INTERVAL 90 DAY, DATE '2026-08-20')
)
SELECT s.match_id, s.user_id, s.result,
       COUNT(*) AS starters,
       SUM(ms.grade IS NOT NULL AND COALESCE(pp.ovr, p.main_ovr) IS NOT NULL) AS ovr_known,
       AVG(CASE WHEN ms.grade IS NOT NULL THEN COALESCE(pp.ovr, p.main_ovr) + grade_bonus(ms.grade) + 4 END) AS power,
       SUM(COALESCE(pr.price, p10.price)) AS squad_value,
       SUM(COALESCE(pr.price, p10.price) IS NOT NULL) AS value_known,
       SUM(pr.price IS NULL AND p10.price IS NOT NULL) AS value_floored,
       JSON_ARRAYAGG(ms.spid) AS spids,
       -- 선수별 [카드, 최종 OVR]. 강화나 자리 OVR을 모르면 OVR은 null이다. 팀컬러 보너스는 코드에서 소속 선수에게 더한다.
       JSON_ARRAYAGG(JSON_ARRAY(ms.spid, CASE WHEN ms.grade IS NOT NULL THEN COALESCE(pp.ovr, p.main_ovr) + grade_bonus(ms.grade) + 4 END)) AS players
FROM sides s
JOIN Match_Squad ms ON ms.match_id = s.match_id AND ms.user_id = s.user_id AND ms.position <> 28
JOIN Players p ON p.spid = ms.spid
LEFT JOIN Player_Position_Ovr pp ON pp.spid = ms.spid AND pp.position = ms.position
LEFT JOIN prices pr ON pr.spid = ms.spid AND pr.grade = ms.grade AND pr.latest = 1
LEFT JOIN prices p10 ON p10.spid = ms.spid AND p10.grade = 10 AND p10.latest = 1 AND ms.grade > 10
GROUP BY s.match_id, s.user_id, s.result
