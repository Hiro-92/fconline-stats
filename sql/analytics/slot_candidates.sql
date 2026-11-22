-- 추천 후보 1단계: 인벤 정보가 있는 카드 중 주 포지션이 주어진 자리군인 선수. 해당 모드 출전 기록을 함께 낸다.
-- 가볍게 거르기 위해 포지션 OVR은 바꿀 자리들 것만 싣고, 능력치·시세는 2단계(candidate_details.sql)에서 남은 후보만 불러온다.
-- (카드 9만 장 전체에 능력치 34개·포지션 OVR 28개를 JSON으로 묶으면 4~5초가 걸렸다.)
-- 내가 뛴 경기는 평점에서 양 팀 모두 뺀다. 표본이 없는 후보도 능력치로 평가할 수 있도록 남긴다.
WITH stats AS (
  SELECT ms.spid, COUNT(*) AS appearances, AVG(ms.rating) AS avg_rating
  FROM Match_Squad ms
  JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
  JOIN Matches m ON m.match_id = ms.match_id
  WHERE m.match_type = ? AND d.match_end_type = 0 AND ms.rating IS NOT NULL AND ms.position <> 28
    AND NOT EXISTS (SELECT 1 FROM Match_Details x WHERE x.match_id = ms.match_id AND x.user_id = ?)
  GROUP BY ms.spid
)
SELECT p.spid, p.name, s.name AS season, p.salary, p.main_position, p.main_ovr, p.nation,
       p.traits, LEAST(p.left_foot, p.right_foot) AS weak_foot, p.skill_moves, p.height_cm,
       COALESCE(st.appearances, 0) AS appearances, st.avg_rating,
       (SELECT JSON_OBJECTAGG(o.position, o.ovr) FROM Player_Position_Ovr o WHERE o.spid = p.spid AND o.position IN (?)) AS position_ovr,
       (SELECT JSON_ARRAYAGG(c.club) FROM Player_Clubs c WHERE c.spid = p.spid) AS clubs
FROM Players p
LEFT JOIN Seasons s ON s.season_id = p.spid DIV 1000000
LEFT JOIN stats st ON st.spid = p.spid
WHERE p.info_updated_at IS NOT NULL AND p.salary IS NOT NULL AND p.main_position IN (?)
