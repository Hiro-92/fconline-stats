-- 유저가 해당 모드 최근 경기에 쓴 선발 카드와 추천 계산에 필요한 정보.
WITH latest AS (
  SELECT d.match_id
  FROM Match_Details d
  JOIN Matches m ON m.match_id = d.match_id
  WHERE d.user_id = ? AND m.match_type = ? AND d.formation IS NOT NULL
  ORDER BY m.match_date DESC
  LIMIT 1
)
SELECT ms.position, ms.spid, ms.grade, p.name, s.name AS season, p.salary, p.main_position, p.main_ovr, p.nation, p.info_updated_at,
       p.traits, LEAST(p.left_foot, p.right_foot) AS weak_foot, p.skill_moves, p.height_cm,
       (SELECT JSON_OBJECTAGG(o.position, o.ovr) FROM Player_Position_Ovr o WHERE o.spid = ms.spid) AS position_ovr,
       (SELECT JSON_OBJECTAGG(a.ability, a.value) FROM Player_Abilities a WHERE a.spid = ms.spid) AS abilities,
       (SELECT JSON_ARRAYAGG(c.club) FROM Player_Clubs c WHERE c.spid = ms.spid) AS clubs
FROM Match_Squad ms
JOIN latest ON latest.match_id = ms.match_id
JOIN Players p ON p.spid = ms.spid
LEFT JOIN Seasons s ON s.season_id = ms.spid DIV 1000000
WHERE ms.user_id = ? AND ms.position <> 28
ORDER BY ms.position
