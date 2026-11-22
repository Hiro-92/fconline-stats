-- 유저의 모드별 선제 득점·실점 시 결과.
SELECT first_goal, COUNT(*) AS games, SUM(result = 'WIN') AS wins
FROM v_first_goal
WHERE user_id = ? AND match_type = ? AND first_goal IS NOT NULL
GROUP BY first_goal
