-- 같은 구간 비교의 유저 몫. 'me'는 이 유저의 경기, 'touched'는 이 유저가 뛴 경기의 양 팀 기록 중 등급 구간 안인 것이다.
-- 구간 평균은 구간 전체 합계(peer_totals.sql, 캐시)에서 'touched'를 빼서 만든다. 그래서 이 쿼리는 내 경기만 읽는다.
-- 행 정의는 peer_totals.sql과 같아야 한다. 승패는 몰수를 포함하고, 경기당 지표(값이 몰수 경기에서 NULL)는 몰수 경기를 뺀다.
-- 득점과 실점은 자책골을 더한 실제 스코어다. 결정력(유효 슈팅당 득점)은 시각 기록이 있는 goals로 계산해 자책골을 넣지 않는다.
WITH my_matches AS (
  SELECT x.match_id
  FROM Match_Details x
  JOIN Matches m ON m.match_id = x.match_id
  WHERE x.user_id = ? AND m.match_type = ?
),
base AS (
  SELECT d.user_id, d.division, d.result,
         d.match_end_type = 0 AS normal,
         IF(d.match_end_type = 0, d.goals + o.own_goals, NULL) AS scored,
         IF(d.match_end_type = 0, o.goals + d.own_goals, NULL) AS conceded,
         IF(d.match_end_type = 0, d.goals, NULL) AS plain_goals,
         IF(d.match_end_type = 0, o.goals, NULL) AS opp_plain_goals,
         IF(d.match_end_type = 0, d.shots, NULL) AS shots,
         IF(d.match_end_type = 0, d.effective_shots, NULL) AS effective,
         IF(d.match_end_type = 0, o.effective_shots, NULL) AS opp_effective,
         IF(d.match_end_type = 0, d.possession, NULL) AS possession,
         IF(d.match_end_type = 0, 100 * d.pass_success / NULLIF(d.pass_try, 0), NULL) AS pass_rate,
         IF(d.match_end_type = 0, d.tackle_try, NULL) AS tackle,
         IF(d.match_end_type = 0, d.fouls, NULL) AS fouls
  FROM my_matches mm
  JOIN Match_Details d ON d.match_id = mm.match_id
  JOIN Match_Details o ON o.match_id = d.match_id AND o.user_id <> d.user_id
),
tagged AS (
  SELECT 'me' AS who, b.* FROM base b WHERE b.user_id = ?
  UNION ALL
  SELECT 'touched' AS who, b.* FROM base b WHERE b.division BETWEEN ? AND ?
)
SELECT who,
       COUNT(*) AS games, SUM(result = 'WIN') AS wins, SUM(result = 'DRAW') AS draws, SUM(result = 'LOSE') AS losses,
       SUM(normal) AS normal_games,
       SUM(plain_goals) AS plain_goals, SUM(opp_plain_goals) AS opp_plain_goals,
       COUNT(scored) AS scored_n, SUM(scored) AS scored_s, SUM(scored * scored) AS scored_q,
       COUNT(conceded) AS conceded_n, SUM(conceded) AS conceded_s, SUM(conceded * conceded) AS conceded_q,
       COUNT(shots) AS shots_n, SUM(shots) AS shots_s, SUM(shots * shots) AS shots_q,
       COUNT(effective) AS effective_n, SUM(effective) AS effective_s, SUM(effective * effective) AS effective_q,
       COUNT(opp_effective) AS opp_effective_n, SUM(opp_effective) AS opp_effective_s, SUM(opp_effective * opp_effective) AS opp_effective_q,
       COUNT(possession) AS possession_n, SUM(possession) AS possession_s, SUM(possession * possession) AS possession_q,
       COUNT(pass_rate) AS pass_rate_n, SUM(pass_rate) AS pass_rate_s, SUM(pass_rate * pass_rate) AS pass_rate_q,
       COUNT(tackle) AS tackle_n, SUM(tackle) AS tackle_s, SUM(tackle * tackle) AS tackle_q,
       COUNT(fouls) AS fouls_n, SUM(fouls) AS fouls_s, SUM(fouls * fouls) AS fouls_q
FROM tagged
GROUP BY who
