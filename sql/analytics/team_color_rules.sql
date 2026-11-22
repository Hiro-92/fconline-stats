-- 팀컬러별 단계와 필요 인원. 필요 인원을 모르는 단계는 판정에 쓰지 않는다.
SELECT c.team_color_id, c.name, c.color_type, l.level, l.required_count, l.effects
FROM Team_Colors c
JOIN Team_Color_Levels l ON l.team_color_id = c.team_color_id
WHERE l.required_count IS NOT NULL
ORDER BY c.team_color_id, l.level
