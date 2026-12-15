-- 발표 시연용: 핵심 프로시저의 정상 실행과 예외 처리를 MySQL 클라이언트(Workbench 등)에서 순서대로 보여 준다.
-- 본 DB(fconline)에서 실행하고, 마지막 블록이 시연 계획을 지운다. 오류가 나도 다음 줄로 넘어가려면 mysql --force로 실행한다.
USE fconline;

-- 'sample_user'를 DB에 있는 구단주 닉네임으로 바꾼 뒤 실행한다.
-- 시연할 유저와 최근 공식경기 선발의 ST 자리 하나를 고른다.
SET @uid = (SELECT user_id FROM Users WHERE nickname = 'sample_user' LIMIT 1);
SET @base = (SELECT d.match_id FROM Match_Details d JOIN Matches m ON m.match_id = d.match_id
             WHERE d.user_id = @uid AND m.match_type = 50 AND d.formation IS NOT NULL ORDER BY m.match_date DESC LIMIT 1);
SET @pos = (SELECT position FROM Match_Squad WHERE match_id = @base AND user_id = @uid AND position <> 28 AND position_family(position) = 9 ORDER BY position LIMIT 1);
SET @out = (SELECT spid FROM Match_Squad WHERE match_id = @base AND user_id = @uid AND position = @pos);
-- 한도 안의 후보: 같은 역할군, 급여가 지금 선수 이하, 같은 이름이 명단에 없는 카드 중 OVR이 가장 높은 선수
SET @cheap = (SELECT p.spid FROM Players p
              WHERE position_family(p.main_position) = 9 AND p.salary <= (SELECT salary FROM Players WHERE spid = @out) AND p.spid <> @out
                AND p.name NOT IN (SELECT x.name FROM Match_Squad s JOIN Players x ON x.spid = s.spid WHERE s.match_id = @base AND s.user_id = @uid AND s.position <> 28 AND x.name IS NOT NULL)
              ORDER BY p.main_ovr DESC LIMIT 1);
-- 한도를 넘는 후보: 같은 역할군에서 급여가 가장 높은 선수
SET @pricey = (SELECT spid FROM Players WHERE position_family(main_position) = 9 AND salary IS NOT NULL ORDER BY salary DESC LIMIT 1);
SELECT @uid, @base, @pos, @out, @cheap, @pricey;

-- 1) create_squad_plan: 최근 선발 명단으로 계획을 만든다. OUT으로 새 번호를 돌려준다.
CALL create_squad_plan(@uid, 50, '시연 계획', 315, @plan);
SELECT @plan;

-- 2) set_plan_change: 한도 안의 교체는 저장되고 바꾼 뒤 급여 합계를 돌려준다.
CALL set_plan_change(@uid, @plan, @pos, @cheap, @total);
SELECT @total;

-- 3) plan_report: 결과 집합 2개(자리별 현재·계획 선수 / 급여·전력 요약)
CALL plan_report(@uid, @plan);

-- 3-1) set_plan_formation: 포메이션을 바꾸고 선발마다 새 자리를 정한다.
-- 위에서 바꾼 ST 자리의 선수를 같은 역할군(공격수)의 빈자리로 옮긴다. 나머지 선수는 자리를 그대로 둔다.
SET @form = (SELECT formation FROM Match_Details WHERE match_id = @base AND user_id = @uid);
SET @newpos = (SELECT n.p FROM JSON_TABLE('[20,21,22,24,25,26]', '$[*]' COLUMNS (p INT PATH '$')) AS n
               WHERE n.p NOT IN (SELECT position FROM Match_Squad WHERE match_id = @base AND user_id = @uid)
               ORDER BY n.p LIMIT 1);
SET @layout = (SELECT JSON_ARRAYAGG(JSON_ARRAY(position, IF(position = @pos, @newpos, position)))
               FROM Match_Squad WHERE match_id = @base AND user_id = @uid AND position <> 28);
SELECT @form, @pos AS from_position, @newpos AS to_position;
CALL set_plan_formation(@uid, @plan, @form, @layout);
-- 저장되는 것은 자리가 바뀐 선발뿐이다(1행). plan_report는 새 자리 기준으로 OVR을 다시 계산한다.
SELECT slot, position FROM Squad_Plan_Positions WHERE plan_id = @plan;
CALL plan_report(@uid, @plan);

-- 4) 예외 처리: 모두 SQLSTATE 45000과 이유를 돌려주고, 트랜잭션이 롤백되어 계획은 바뀌지 않는다.
CALL set_plan_change(@uid, @plan, @pos, @pricey, @total);       -- 급여 한도 초과
CALL set_plan_change(@uid, @plan, 0, @cheap, @total);           -- GK 자리에 공격수
CALL set_plan_change(@uid, @plan, @pos, 1, @total);             -- 없는 카드
CALL set_plan_change('다른유저', @plan, @pos, @cheap, @total);   -- 남의 계획
CALL update_squad_plan(@uid, @plan, '시연 계획', 200);           -- 한도를 낮춰 지금 계획이 넘음
CALL create_squad_plan(@uid, 50, '시연 계획', 315, @dup);        -- 같은 이름
CALL create_squad_plan(@uid, 50, '', 315, @dup);                -- 빈 이름
CALL set_plan_formation(@uid, @plan, '4-4-2', '[[0,0]]');       -- 포메이션 변경: 선발 11자리를 모두 정하지 않음
CALL set_plan_formation(@uid, @plan, '4442', '[]');            -- 포메이션 이름 형식
SELECT name, salary_cap, plan_salary_total(plan_id) AS salary_total FROM Squad_Plans WHERE plan_id = @plan;

-- 5) 제약 조건: 프로시저를 거치지 않아도 CHECK가 막는다.
UPDATE Squad_Plans SET salary_cap = 0 WHERE plan_id = @plan;
INSERT INTO Squad_Plan_Changes VALUES (@plan, @pos, @out, @out, UTC_TIMESTAMP());

-- 6) remove_plan_change, delete_squad_plan(교체 내역은 ON DELETE CASCADE)
CALL remove_plan_change(@uid, @plan, @pos);
CALL remove_plan_change(@uid, @plan, @pos);                     -- 바꾼 적 없는 자리
CALL set_plan_change(@uid, @plan, @pos, @cheap, @total);
CALL delete_squad_plan(@uid, @plan);
SELECT COUNT(*) AS remaining_changes FROM Squad_Plan_Changes WHERE plan_id = @plan;

-- 7) resync_user_records: 누적 전적을 일부러 틀리게 만든 뒤 복구
UPDATE Users SET wins = wins + 100 WHERE user_id = @uid;
CALL resync_user_records(@fixed);
SELECT @fixed;

-- 8) refresh_leaderboards: 리더보드 재집계(이벤트가 1시간마다 같은 호출을 한다)
CALL refresh_leaderboards(10, 30);
SELECT match_type, rank_no, games, win_rate FROM Leaderboard_Users ORDER BY match_type, rank_no LIMIT 5;
