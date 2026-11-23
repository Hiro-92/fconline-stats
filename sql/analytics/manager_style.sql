-- 감독모드 플레이 스타일. 구단주마다 경기별 값을 평균한다(상세 기록이 있는 정상 종료 경기만, 양 팀 모두 상세 기록이 있어야 한다).
-- 감독모드는 AI가 선수를 움직이므로 이 값들은 구단주의 스쿼드·전술 설정이 만든 경기 방식이다.
-- 지표 선정 근거는 docs/diagnosis-stability.md(감독모드 플레이 스타일): 경기를 둘로 나눠도 같은 경향이 나오고(안정),
-- 앞 절반의 값이 뒤 절반의 승률과 관계가 있는 지표만 골랐다.
SELECT d.user_id,
       COUNT(*) AS games,
       AVG(d.possession) AS possession,
       AVG(100 * d.short_pass_try / NULLIF(d.pass_try, 0)) AS short_share,
       AVG(100 * (d.through_pass_try + d.lobbed_through_pass_try) / NULLIF(d.pass_try, 0)) AS through_share,
       AVG(d.pass_try) AS pass_try,
       AVG(d.dribble_distance) AS dribble_distance
FROM Match_Details d
JOIN Matches m ON m.match_id = d.match_id
JOIN Match_Details o ON o.match_id = d.match_id AND o.user_id <> d.user_id
WHERE m.match_type = ? AND d.match_end_type = 0 AND d.detail_level = 1 AND o.detail_level = 1
GROUP BY d.user_id
HAVING COUNT(*) >= ?
