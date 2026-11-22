-- 포지션별로 많이 출전한 선수. 선수 × 경기 포지션 단위로 세므로 여러 포지션을 뛴 선수는 포지션마다 따로 나온다.
-- 교체 출전(28)은 실제 위치를 알 수 없어 제외하고, 미출전(평점 없음)과 몰수 경기도 제외한다.
WITH appearances AS (
  SELECT ms.spid,
         ms.rating,
         CASE
           WHEN ms.position = 0 THEN 'GK'
           WHEN ms.position <= 8 THEN 'DF'
           WHEN ms.position <= 19 THEN 'MF'
           ELSE 'FW'
         END AS line
  FROM Match_Squad ms
  JOIN Match_Details d ON d.match_id = ms.match_id AND d.user_id = ms.user_id
  JOIN Matches m ON m.match_id = ms.match_id
  WHERE m.match_type = ? AND d.match_end_type = 0 AND ms.rating IS NOT NULL AND ms.position <> 28
    AND (? IS NULL OR d.division BETWEEN ? AND ?)
),
counted AS (
  SELECT a.line,
         a.spid,
         p.name,
         s.name AS season,
         p.salary,
         COUNT(*) AS appearances,
         AVG(a.rating) AS avg_rating
  FROM appearances a
  JOIN Players p ON p.spid = a.spid
  LEFT JOIN Seasons s ON s.season_id = a.spid DIV 1000000
  GROUP BY a.line, a.spid, p.name, s.name, p.salary
),
ranked AS (
  SELECT counted.*,
         ROW_NUMBER() OVER (PARTITION BY line ORDER BY appearances DESC, spid) AS rank_no
  FROM counted
)
SELECT * FROM ranked
WHERE rank_no <= ?
ORDER BY FIELD(line, 'FW', 'MF', 'DF', 'GK'), rank_no
