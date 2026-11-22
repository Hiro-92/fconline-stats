-- 영입 권유 설명에 쓰는 실전 기록. 같은 역할(자리군)에서 뛴 기록만 센다.
--   card: 후보 선수(선수 코드 기준이라 다른 시즌 카드도 함께 나온다)를 다른 구단주들이 쓴 기록. 내가 뛴 경기는 양 팀 모두 뺀다.
--   mine: 지금 그 자리에 쓰는 내 카드의 내 기록.
--   base: 같은 역할 전체 평균(다른 구단주 기록).
-- 몰수 경기, 미출전, 선수별 기록이 없는 경기는 뺀다.
-- users: 그 기록을 만든 구단주 수. 한두 명의 기록이면 카드보다 그 사람의 실력이 많이 섞인다.
-- team_gap: 같은 경기 같은 팀 동료(본인 제외) 평균 평점과의 차이. 구단주 실력이 팀 전체 평점을 함께 올리고 내리므로,
--           이 차이로 비교하면 카드 자체의 기여에 더 가깝다. 팀 평점 합·인원은 Match_Details에 반정규화해 둔 값을 쓴다.
-- card와 mine은 카드 몇 장만 보면 되므로 spid 인덱스(idx_squad_spid)로 찾는다. 선수 코드로 다른 시즌 카드를 먼저 Players에서 고른다.
WITH picked AS (
  SELECT spid FROM Players WHERE spid % 1000000 IN (?)
),
card AS (
  SELECT 'card' AS who, ms.spid, COUNT(*) AS apps, COUNT(DISTINCT ms.user_id) AS users,
         AVG(CASE WHEN d.squad_rated > 1 THEN ms.rating - (d.squad_rating_sum - ms.rating) / (d.squad_rated - 1) END) AS team_gap,
         AVG(ms.rating) AS rating, AVG(ms.goals) AS goals, AVG(ms.assists) AS assists,
         AVG(ms.shots) AS shots, AVG(ms.effective_shots) AS effective_shots,
         100 * SUM(ms.pass_success) / NULLIF(SUM(ms.pass_try), 0) AS pass_rate,
         AVG((ms.pass_try - ms.pass_success) + (ms.possession_try - ms.possession_success) + (ms.dribble_try - ms.dribble_success)) AS mistakes,
         100 * SUM(ms.dribble_success) / NULLIF(SUM(ms.dribble_try), 0) AS dribble_rate, AVG(ms.dribble_try) AS dribbles,
         AVG(ms.tackles + ms.intercepts) AS def_actions,
         100 * SUM(ms.aerial_success) / NULLIF(SUM(ms.aerial_try), 0) AS aerial_rate, AVG(ms.aerial_try) AS aerials
  FROM Match_Squad ms
  JOIN picked pk ON pk.spid = ms.spid
  JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
  JOIN Matches m ON m.match_id = ms.match_id
  WHERE m.match_type = ? AND d.match_end_type = 0 AND d.detail_level = 1 AND ms.rating IS NOT NULL AND ms.position IN (?)
    AND NOT EXISTS (SELECT 1 FROM Match_Details x WHERE x.match_id = ms.match_id AND x.user_id = ?)
  GROUP BY ms.spid
),
mine AS (
  SELECT 'mine' AS who, ms.spid, COUNT(*), COUNT(DISTINCT ms.user_id),
         AVG(CASE WHEN d.squad_rated > 1 THEN ms.rating - (d.squad_rating_sum - ms.rating) / (d.squad_rated - 1) END),
         AVG(ms.rating), AVG(ms.goals), AVG(ms.assists), AVG(ms.shots), AVG(ms.effective_shots),
         100 * SUM(ms.pass_success) / NULLIF(SUM(ms.pass_try), 0),
         AVG((ms.pass_try - ms.pass_success) + (ms.possession_try - ms.possession_success) + (ms.dribble_try - ms.dribble_success)),
         100 * SUM(ms.dribble_success) / NULLIF(SUM(ms.dribble_try), 0), AVG(ms.dribble_try),
         AVG(ms.tackles + ms.intercepts),
         100 * SUM(ms.aerial_success) / NULLIF(SUM(ms.aerial_try), 0), AVG(ms.aerial_try)
  FROM Match_Squad ms
  JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
  JOIN Matches m ON m.match_id = ms.match_id
  WHERE ms.spid = ? AND ms.user_id = ? AND m.match_type = ? AND d.match_end_type = 0 AND d.detail_level = 1 AND ms.rating IS NOT NULL AND ms.position IN (?)
  GROUP BY ms.spid
),
base AS (
  SELECT 'base' AS who, 0 AS spid, COUNT(*), COUNT(DISTINCT ms.user_id),
         AVG(CASE WHEN d.squad_rated > 1 THEN ms.rating - (d.squad_rating_sum - ms.rating) / (d.squad_rated - 1) END),
         AVG(ms.rating), AVG(ms.goals), AVG(ms.assists), AVG(ms.shots), AVG(ms.effective_shots),
         100 * SUM(ms.pass_success) / NULLIF(SUM(ms.pass_try), 0),
         AVG((ms.pass_try - ms.pass_success) + (ms.possession_try - ms.possession_success) + (ms.dribble_try - ms.dribble_success)),
         100 * SUM(ms.dribble_success) / NULLIF(SUM(ms.dribble_try), 0), AVG(ms.dribble_try),
         AVG(ms.tackles + ms.intercepts),
         100 * SUM(ms.aerial_success) / NULLIF(SUM(ms.aerial_try), 0), AVG(ms.aerial_try)
  FROM Match_Squad ms
  JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
  JOIN Matches m ON m.match_id = ms.match_id
  WHERE m.match_type = ? AND d.match_end_type = 0 AND d.detail_level = 1 AND ms.rating IS NOT NULL AND ms.position IN (?)
    AND NOT EXISTS (SELECT 1 FROM Match_Details x WHERE x.match_id = ms.match_id AND x.user_id = ?)
),
summary AS (
  SELECT * FROM card
  UNION ALL SELECT * FROM mine
  UNION ALL SELECT * FROM base
)
SELECT s.*, se.name AS season
FROM summary s
LEFT JOIN Seasons se ON se.season_id = s.spid DIV 1000000
