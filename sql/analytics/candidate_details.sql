-- 추천 후보 2단계: 1단계(slot_candidates.sql)에서 남은 후보의 전체 포지션 OVR, 능력치, 강화 단계별 최근 시세.
-- 시세는 2026-08-20 BP 단위 변경(1억 BP → 1 BP) 이후 값만 쓴다. 같은 날짜면 거래 가격을 먼저 쓴다.
SELECT p.spid,
       (SELECT JSON_OBJECTAGG(o.position, o.ovr) FROM Player_Position_Ovr o WHERE o.spid = p.spid) AS position_ovr,
       (SELECT JSON_OBJECTAGG(a.ability, a.value) FROM Player_Abilities a WHERE a.spid = p.spid) AS abilities,
       (SELECT JSON_OBJECTAGG(g.grade, g.price) FROM (
          SELECT grade, price, ROW_NUMBER() OVER (PARTITION BY grade ORDER BY price_date DESC, source = 'trade' DESC) AS latest
          FROM Player_Prices pp WHERE pp.spid = p.spid AND pp.price_date >= GREATEST(CURDATE() - INTERVAL 90 DAY, DATE '2026-08-20')
        ) g WHERE g.latest = 1) AS prices
FROM Players p
WHERE p.spid IN (?)
