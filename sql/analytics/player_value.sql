-- 포지션별 가성비: 급여 1당 평균 평점. 포지션마다 평점 기준이 달라 같은 포지션 안에서만 순위를 매긴다.
-- 선수 × 경기 포지션 단위로 집계한다. 교체 출전(28)은 실제 위치를 알 수 없어 제외한다.
-- 급여를 입력한 선수만 나오며, 미출전과 몰수 경기는 제외한다.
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
scored AS (
  SELECT a.line,
         a.spid,
         p.name,
         s.name AS season,
         p.salary,
         COUNT(*) AS appearances,
         AVG(a.rating) AS avg_rating,
         AVG(a.rating) / p.salary AS value_index
  FROM appearances a
  JOIN Players p ON p.spid = a.spid
  LEFT JOIN Seasons s ON s.season_id = a.spid DIV 1000000
  WHERE p.salary > 0
  GROUP BY a.line, a.spid, p.name, s.name, p.salary
  HAVING COUNT(*) >= ?
),
ranked AS (
  SELECT scored.*,
         ROW_NUMBER() OVER (PARTITION BY line ORDER BY value_index DESC, appearances DESC, spid) AS rank_no
  FROM scored
)
SELECT * FROM ranked
WHERE rank_no <= ?
ORDER BY FIELD(line, 'FW', 'MF', 'DF', 'GK'), rank_no
