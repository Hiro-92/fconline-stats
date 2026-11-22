-- 두 팀 모두 등급 구간 안인 경기 수. 등급 필터 화면의 표본 수로 보여 준다.
SELECT COUNT(*) AS games
FROM Match_Details a
JOIN Match_Details b ON b.match_id = a.match_id AND a.user_id < b.user_id
JOIN Matches m ON m.match_id = a.match_id
WHERE m.match_type = ? AND a.division BETWEEN ? AND ? AND b.division BETWEEN ? AND ?
