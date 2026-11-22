-- 이전 버전의 카드 설정 프로시저 정리(적응도 Lv.5 고정으로 바뀌어 쓰지 않는다)
DROP PROCEDURE IF EXISTS save_card_setting;
DROP PROCEDURE IF EXISTS delete_card_setting;
DROP PROCEDURE IF EXISTS squad_power_report;

-- 모드별 리더보드 재집계. 실패하면 롤백되어 이전 결과가 유지된다.
DROP PROCEDURE IF EXISTS refresh_leaderboards;

DELIMITER //
CREATE PROCEDURE refresh_leaderboards(IN min_user_games INT, IN min_formation_games INT)
BEGIN
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  DELETE FROM Leaderboard_Users;
  INSERT INTO Leaderboard_Users (user_id, match_type, rank_no, games, wins, win_rate, computed_at)
  SELECT d.user_id,
         m.match_type,
         RANK() OVER (PARTITION BY m.match_type ORDER BY SUM(d.result = 'WIN') / COUNT(*) DESC, COUNT(*) DESC),
         COUNT(*),
         SUM(d.result = 'WIN'),
         ROUND(100 * SUM(d.result = 'WIN') / COUNT(*), 2),
         UTC_TIMESTAMP()
  FROM Match_Details d
  JOIN Matches m ON m.match_id = d.match_id
  GROUP BY d.user_id, m.match_type
  HAVING COUNT(*) >= min_user_games;

  DELETE FROM Leaderboard_Formations;
  INSERT INTO Leaderboard_Formations (formation, match_type, rank_no, games, wins, win_rate, computed_at)
  SELECT d.formation,
         m.match_type,
         RANK() OVER (PARTITION BY m.match_type ORDER BY COUNT(*) DESC),
         COUNT(*),
         SUM(d.result = 'WIN'),
         ROUND(100 * SUM(d.result = 'WIN') / COUNT(*), 2),
         UTC_TIMESTAMP()
  FROM Match_Details d
  JOIN Matches m ON m.match_id = d.match_id
  WHERE d.formation IS NOT NULL
  GROUP BY d.formation, m.match_type
  HAVING COUNT(*) >= min_formation_games;

  COMMIT;
END//
DELIMITER ;

-- 강화 단계(1~13)의 능력치 보너스. 인벤 선수 상세 페이지의 표와 같다.
DROP FUNCTION IF EXISTS grade_bonus;

DELIMITER //
CREATE FUNCTION grade_bonus(p_grade INT) RETURNS INT
DETERMINISTIC NO SQL
BEGIN
  RETURN CASE p_grade
    WHEN 2 THEN 1 WHEN 3 THEN 2 WHEN 4 THEN 4 WHEN 5 THEN 6 WHEN 6 THEN 8 WHEN 7 THEN 11
    WHEN 8 THEN 15 WHEN 9 THEN 17 WHEN 10 THEN 19 WHEN 11 THEN 21 WHEN 12 THEN 24 WHEN 13 THEN 27
    ELSE 0 END;
END//
DELIMITER ;

-- 같은 역할로 보는 자리 묶음 번호. src/lib/recommendation.ts의 FAMILIES와 같은 순서다. 모르는 자리는 NULL.
DROP FUNCTION IF EXISTS position_family;

DELIMITER //
CREATE FUNCTION position_family(p_position INT) RETURNS INT
DETERMINISTIC NO SQL
BEGIN
  RETURN CASE
    WHEN p_position = 0 THEN 0
    WHEN p_position IN (1, 4, 5, 6) THEN 1
    WHEN p_position IN (2, 3) THEN 2
    WHEN p_position IN (7, 8) THEN 3
    WHEN p_position IN (9, 10, 11) THEN 4
    WHEN p_position IN (13, 14, 15) THEN 5
    WHEN p_position IN (12, 23) THEN 6
    WHEN p_position IN (16, 27) THEN 7
    WHEN p_position IN (17, 18, 19) THEN 8
    WHEN p_position IN (20, 21, 22, 24, 25, 26) THEN 9
    ELSE NULL END;
END//
DELIMITER ;

-- 계획을 적용한 선발 11명의 급여 합계. 급여를 모르는 선수가 하나라도 있으면 NULL이다.
DROP FUNCTION IF EXISTS plan_salary_total;

DELIMITER //
CREATE FUNCTION plan_salary_total(p_plan_id INT) RETURNS INT
READS SQL DATA
BEGIN
  DECLARE v_total INT;
  SELECT IF(SUM(p.salary IS NULL) > 0 OR COUNT(*) = 0, NULL, SUM(p.salary)) INTO v_total
  FROM Squad_Plans sp
  JOIN Match_Squad ms ON ms.match_id = sp.base_match_id AND ms.user_id = sp.user_id AND ms.position <> 28
  LEFT JOIN Squad_Plan_Changes c ON c.plan_id = sp.plan_id AND c.position = ms.position
  JOIN Players p ON p.spid = COALESCE(c.in_spid, ms.spid)
  WHERE sp.plan_id = p_plan_id;
  RETURN v_total;
END//
DELIMITER ;

-- 보강 계획 만들기. 출발점은 그 모드의 가장 최근 선발 명단이다.
-- 입력: 유저 ouid, 모드, 이름(1~40자), 선발 급여 한도(1~999)  출력: 새 plan_id
-- 거절(SQLSTATE 45000): 범위 밖 값, 없는 유저, 선발 명단 없음, 같은 이름, 계획 10개 초과, 현재 명단이 이미 한도 초과
DROP PROCEDURE IF EXISTS create_squad_plan;

DELIMITER //
CREATE PROCEDURE create_squad_plan(
  IN p_user_id VARCHAR(64), IN p_match_type INT, IN p_name TEXT, IN p_cap INT, OUT p_plan_id INT)
BEGIN
  DECLARE v_name VARCHAR(40);
  DECLARE v_base VARCHAR(64);
  DECLARE v_total INT;
  DECLARE v_msg VARCHAR(128);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF p_name IS NULL OR CHAR_LENGTH(TRIM(p_name)) NOT BETWEEN 1 AND 40 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '계획 이름은 1~40자로 입력하세요.';
  END IF;
  IF p_cap IS NULL OR p_cap NOT BETWEEN 1 AND 999 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '급여 한도는 1~999 사이여야 합니다.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM Users WHERE user_id = p_user_id) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '저장된 유저가 아닙니다.';
  END IF;
  SET v_name = TRIM(p_name);

  SELECT d.match_id INTO v_base
  FROM Match_Details d JOIN Matches m ON m.match_id = d.match_id
  WHERE d.user_id = p_user_id AND m.match_type = p_match_type AND d.formation IS NOT NULL
  -- 강화 단계는 상세 기록을 받은 경기(detail_level = 1)에만 있으므로, 그런 경기 중 가장 최근 것을 먼저 고른다.
  ORDER BY d.detail_level = 1 DESC, m.match_date DESC LIMIT 1;
  IF v_base IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '이 모드에서 선발 명단이 있는 경기가 없습니다.';
  END IF;

  START TRANSACTION;
  -- 유저 행을 잠가 같은 유저의 계획 생성이 동시에 일어나도 개수와 이름 검사가 어긋나지 않게 한다.
  SELECT user_id INTO @plan_lock FROM Users WHERE user_id = p_user_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM Squad_Plans WHERE user_id = p_user_id AND match_type = p_match_type AND name = v_name) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '같은 이름의 계획이 이미 있습니다.';
  END IF;
  IF (SELECT COUNT(*) FROM Squad_Plans WHERE user_id = p_user_id AND match_type = p_match_type) >= 10 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '계획은 모드마다 10개까지 저장할 수 있습니다.';
  END IF;

  INSERT INTO Squad_Plans (user_id, match_type, base_match_id, name, salary_cap, created_at, updated_at)
  VALUES (p_user_id, p_match_type, v_base, v_name, p_cap, UTC_TIMESTAMP(), UTC_TIMESTAMP());
  SET p_plan_id = LAST_INSERT_ID();

  SET v_total = plan_salary_total(p_plan_id);
  IF v_total > p_cap THEN
    SET v_msg = CONCAT('현재 선발 급여 합계 ', v_total, '가 한도 ', p_cap, '를 넘습니다.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;
  COMMIT;
END//
DELIMITER ;

-- 계획 소유 확인. 다른 유저의 plan_id를 넣으면 거절한다. 호출한 쪽의 트랜잭션 안에서 계획 행을 잠근다.
DROP PROCEDURE IF EXISTS lock_own_plan;

DELIMITER //
CREATE PROCEDURE lock_own_plan(IN p_user_id VARCHAR(64), IN p_plan_id INT)
BEGIN
  DECLARE v_owner VARCHAR(64);
  SELECT user_id INTO v_owner FROM Squad_Plans WHERE plan_id = p_plan_id FOR UPDATE;
  IF v_owner IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '없는 계획입니다.';
  END IF;
  IF v_owner <> p_user_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '이 유저의 계획이 아닙니다.';
  END IF;
END//
DELIMITER ;

-- 자리 하나를 다른 선수로 바꾼다(이미 바꾼 자리면 덮어쓴다).
-- 출력: 바꾼 뒤 선발 급여 합계
-- 거절: 남의 계획, 선발에 없는 자리, 없는 선수, 같은 선수, 포지션 불일치, 같은 선수 중복, 급여 미상, 급여 한도 초과
-- 교체를 먼저 쓰고 합계를 검사한다. 한도를 넘으면 트랜잭션 전체가 롤백되어 이전 계획이 그대로 남는다.
DROP PROCEDURE IF EXISTS set_plan_change;

DELIMITER //
CREATE PROCEDURE set_plan_change(
  IN p_user_id VARCHAR(64), IN p_plan_id INT, IN p_position INT, IN p_in_spid BIGINT, OUT p_salary_total INT)
BEGIN
  DECLARE v_out BIGINT;
  DECLARE v_pos INT;
  DECLARE v_in_position INT;
  DECLARE v_in_name VARCHAR(100);
  DECLARE v_cap INT;
  DECLARE v_msg VARCHAR(128);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;
  CALL lock_own_plan(p_user_id, p_plan_id);

  SELECT ms.spid INTO v_out
  FROM Squad_Plans sp
  JOIN Match_Squad ms ON ms.match_id = sp.base_match_id AND ms.user_id = sp.user_id
  WHERE sp.plan_id = p_plan_id AND ms.position = p_position AND ms.position <> 28;
  IF v_out IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '선발 명단에 없는 자리입니다.';
  END IF;
  -- 포메이션을 바꾼 계획이면 그 선수가 새 포메이션에서 뛰는 자리로 역할군을 본다.
  SET v_pos = COALESCE((SELECT position FROM Squad_Plan_Positions WHERE plan_id = p_plan_id AND slot = p_position), p_position);

  IF NOT EXISTS (SELECT 1 FROM Players WHERE spid = p_in_spid) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '선수 정보가 없는 카드입니다.';
  END IF;
  SELECT main_position, name INTO v_in_position, v_in_name FROM Players WHERE spid = p_in_spid;
  IF p_in_spid = v_out THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '지금 뛰는 선수와 같은 카드입니다.';
  END IF;
  IF v_in_position IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '포지션 정보가 없는 선수입니다.';
  END IF;
  IF NOT position_family(v_in_position) <=> position_family(v_pos) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '이 자리에 맞지 않는 포지션의 선수입니다.';
  END IF;
  -- 같은 선수(시즌만 다른 카드 포함)는 명단에 한 번만 들어간다.
  IF EXISTS (
    SELECT 1
    FROM Squad_Plans sp
    JOIN Match_Squad ms ON ms.match_id = sp.base_match_id AND ms.user_id = sp.user_id AND ms.position <> 28
    LEFT JOIN Squad_Plan_Changes c ON c.plan_id = sp.plan_id AND c.position = ms.position
    JOIN Players p ON p.spid = COALESCE(c.in_spid, ms.spid)
    WHERE sp.plan_id = p_plan_id AND ms.position <> p_position AND p.name = v_in_name
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '같은 선수가 이미 명단에 있습니다.';
  END IF;

  INSERT INTO Squad_Plan_Changes (plan_id, position, out_spid, in_spid, changed_at)
  VALUES (p_plan_id, p_position, v_out, p_in_spid, UTC_TIMESTAMP()) AS new
  ON DUPLICATE KEY UPDATE in_spid = new.in_spid, changed_at = new.changed_at;

  SET p_salary_total = plan_salary_total(p_plan_id);
  SELECT salary_cap INTO v_cap FROM Squad_Plans WHERE plan_id = p_plan_id;
  IF p_salary_total IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '급여를 모르는 선수가 있어 한도를 검사할 수 없습니다.';
  END IF;
  IF p_salary_total > v_cap THEN
    SET v_msg = CONCAT('바꾸면 선발 급여 합계가 ', p_salary_total, '로 한도 ', v_cap, '를 넘습니다.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  UPDATE Squad_Plans SET updated_at = UTC_TIMESTAMP() WHERE plan_id = p_plan_id;
  COMMIT;
END//
DELIMITER ;

-- 바꾼 자리를 원래 선수로 되돌린다. 바꾼 적 없는 자리면 거절한다.
DROP PROCEDURE IF EXISTS remove_plan_change;

DELIMITER //
CREATE PROCEDURE remove_plan_change(IN p_user_id VARCHAR(64), IN p_plan_id INT, IN p_position INT)
BEGIN
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;
  CALL lock_own_plan(p_user_id, p_plan_id);
  DELETE FROM Squad_Plan_Changes WHERE plan_id = p_plan_id AND position = p_position;
  IF ROW_COUNT() = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '바꾼 적 없는 자리입니다.';
  END IF;
  UPDATE Squad_Plans SET updated_at = UTC_TIMESTAMP() WHERE plan_id = p_plan_id;
  COMMIT;
END//
DELIMITER ;

-- 계획 이름과 급여 한도 수정. 한도를 낮춰 지금 계획이 넘게 되면 거절하고 이전 값을 유지한다.
DROP PROCEDURE IF EXISTS update_squad_plan;

DELIMITER //
CREATE PROCEDURE update_squad_plan(IN p_user_id VARCHAR(64), IN p_plan_id INT, IN p_name TEXT, IN p_cap INT)
BEGIN
  DECLARE v_total INT;
  DECLARE v_msg VARCHAR(128);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF p_name IS NULL OR CHAR_LENGTH(TRIM(p_name)) NOT BETWEEN 1 AND 40 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '계획 이름은 1~40자로 입력하세요.';
  END IF;
  IF p_cap IS NULL OR p_cap NOT BETWEEN 1 AND 999 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '급여 한도는 1~999 사이여야 합니다.';
  END IF;

  START TRANSACTION;
  CALL lock_own_plan(p_user_id, p_plan_id);
  IF EXISTS (
    SELECT 1 FROM Squad_Plans a JOIN Squad_Plans b ON b.user_id = a.user_id AND b.match_type = a.match_type
    WHERE a.plan_id = p_plan_id AND b.plan_id <> p_plan_id AND b.name = TRIM(p_name)
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '같은 이름의 계획이 이미 있습니다.';
  END IF;

  UPDATE Squad_Plans SET name = TRIM(p_name), salary_cap = p_cap, updated_at = UTC_TIMESTAMP() WHERE plan_id = p_plan_id;
  SET v_total = plan_salary_total(p_plan_id);
  IF v_total > p_cap THEN
    SET v_msg = CONCAT('지금 계획의 선발 급여 합계 ', v_total, '가 새 한도 ', p_cap, '를 넘습니다.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;
  COMMIT;
END//
DELIMITER ;

-- 계획 삭제. 교체 내역은 FK의 ON DELETE CASCADE로 함께 지워진다.
DROP PROCEDURE IF EXISTS delete_squad_plan;

DELIMITER //
CREATE PROCEDURE delete_squad_plan(IN p_user_id VARCHAR(64), IN p_plan_id INT)
BEGIN
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;
  CALL lock_own_plan(p_user_id, p_plan_id);
  DELETE FROM Squad_Plans WHERE plan_id = p_plan_id;
  COMMIT;
END//
DELIMITER ;

-- 포메이션 변경. p_positions는 [[slot, position], ...] JSON 배열로, 선발 자리(slot)마다 새 포메이션에서 뛸 자리를 하나씩 담는다.
-- p_formation이 NULL이면 출발 경기의 자리로 되돌린다. 누가 어느 자리로 가는지는 웹이 자리별 OVR로 정해 넘긴다.
-- 거절(SQLSTATE 45000): 남의 계획, 포메이션 이름 형식, 선발 수와 맞지 않는 배치, 선발에 없는 자리, 범위 밖·중복 자리,
--   골키퍼 자리 위반, 바꿔 넣은 선수가 새 자리의 역할군과 맞지 않음
DROP PROCEDURE IF EXISTS set_plan_formation;

DELIMITER //
CREATE PROCEDURE set_plan_formation(IN p_user_id VARCHAR(64), IN p_plan_id INT, IN p_formation VARCHAR(16), IN p_positions JSON)
BEGIN
  DECLARE v_starters INT;
  DECLARE v_rows INT;
  DECLARE v_slots INT;
  DECLARE v_positions INT;
  DECLARE v_bad VARCHAR(100);
  DECLARE v_msg VARCHAR(160);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    DROP TEMPORARY TABLE IF EXISTS tmp_formation;
    RESIGNAL;
  END;

  START TRANSACTION;
  CALL lock_own_plan(p_user_id, p_plan_id);

  IF p_formation IS NULL THEN
    DELETE FROM Squad_Plan_Positions WHERE plan_id = p_plan_id;
  ELSE
    IF p_formation NOT REGEXP '^[1-5](-[1-5]){2,4}$' THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '포메이션 이름 형식이 올바르지 않습니다. 예: 4-2-3-1';
    END IF;
    IF p_positions IS NULL OR JSON_TYPE(p_positions) <> 'ARRAY' THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '자리 배치가 비어 있습니다.';
    END IF;

    DROP TEMPORARY TABLE IF EXISTS tmp_formation;
    CREATE TEMPORARY TABLE tmp_formation AS
    SELECT jt.slot, jt.position
    FROM JSON_TABLE(p_positions, '$[*]' COLUMNS (slot INT PATH '$[0]', position INT PATH '$[1]')) AS jt;

    SELECT COUNT(*) INTO v_starters
    FROM Squad_Plans sp JOIN Match_Squad ms ON ms.match_id = sp.base_match_id AND ms.user_id = sp.user_id AND ms.position <> 28
    WHERE sp.plan_id = p_plan_id;

    -- 임시 테이블은 한 문장에서 두 번 읽을 수 없어 개수를 한 번에 센다.
    SELECT COUNT(*), COUNT(DISTINCT slot), COUNT(DISTINCT position) INTO v_rows, v_slots, v_positions FROM tmp_formation;
    IF v_rows <> v_starters OR v_slots <> v_starters THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '선발 자리마다 새 자리를 하나씩 정해야 합니다.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM tmp_formation t
      WHERE NOT EXISTS (
        SELECT 1 FROM Squad_Plans sp JOIN Match_Squad ms ON ms.match_id = sp.base_match_id AND ms.user_id = sp.user_id
        WHERE sp.plan_id = p_plan_id AND ms.position = t.slot AND ms.position <> 28)
    ) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '선발 명단에 없는 자리가 있습니다.';
    END IF;
    IF EXISTS (SELECT 1 FROM tmp_formation WHERE position IS NULL OR position NOT BETWEEN 0 AND 27) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '자리 번호는 0~27이어야 합니다.';
    END IF;
    IF v_positions <> v_starters THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '두 선수를 같은 자리에 둘 수 없습니다.';
    END IF;
    IF EXISTS (SELECT 1 FROM tmp_formation WHERE (slot = 0) <> (position = 0)) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '골키퍼는 골키퍼 자리에만 둘 수 있습니다.';
    END IF;

    DELETE FROM Squad_Plan_Positions WHERE plan_id = p_plan_id;
    INSERT INTO Squad_Plan_Positions (plan_id, slot, position)
    SELECT p_plan_id, slot, position FROM tmp_formation WHERE slot <> position;
    DROP TEMPORARY TABLE tmp_formation;
  END IF;

  -- 바꿔 넣은 선수는 새 자리의 역할군과 맞아야 한다. 원래 선수는 어느 자리에 둬도 되고 OVR만 달라진다.
  SELECT p.name INTO v_bad
  FROM Squad_Plan_Changes c
  JOIN Players p ON p.spid = c.in_spid
  LEFT JOIN Squad_Plan_Positions pp ON pp.plan_id = c.plan_id AND pp.slot = c.position
  WHERE c.plan_id = p_plan_id AND NOT position_family(p.main_position) <=> position_family(COALESCE(pp.position, c.position))
  LIMIT 1;
  IF v_bad IS NOT NULL THEN
    SET v_msg = CONCAT('바꿔 넣은 ', v_bad, ' 선수가 새 자리의 역할군과 맞지 않습니다. 그 교체를 먼저 되돌리세요.');
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = v_msg;
  END IF;

  UPDATE Squad_Plans SET formation = p_formation, updated_at = UTC_TIMESTAMP() WHERE plan_id = p_plan_id;
  COMMIT;
END//
DELIMITER ;

-- 계획 리포트. 새 선수는 바꾸기 전 선수와 같은 강화 단계로 산다고 가정하고, 적응도는 양쪽 모두 Lv.5(+4)다.
-- 결과 1: 자리별 현재 선수와 계획 선수(급여, 뛸 자리 OVR, 강화 반영 OVR). slot은 출발 경기의 자리, position은 포메이션 변경을 반영한 자리다.
-- 결과 2: 요약(한도, 현재·계획 급여 합계, 남은 급여, 현재·계획 전력, OVR을 아는 선수 수)
DROP PROCEDURE IF EXISTS plan_report;

DELIMITER //
CREATE PROCEDURE plan_report(IN p_user_id VARCHAR(64), IN p_plan_id INT)
BEGIN
  DECLARE v_owner VARCHAR(64);
  SELECT user_id INTO v_owner FROM Squad_Plans WHERE plan_id = p_plan_id;
  IF v_owner IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '없는 계획입니다.';
  END IF;
  IF v_owner <> p_user_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = '이 유저의 계획이 아닙니다.';
  END IF;

  DROP TEMPORARY TABLE IF EXISTS tmp_plan_slots;
  CREATE TEMPORARY TABLE tmp_plan_slots AS
  SELECT ms.position AS slot, COALESCE(pp.position, ms.position) AS position, COALESCE(ms.grade, 1) AS grade,
         ms.spid AS cur_spid, cp.name AS cur_name, cp.salary AS cur_salary, COALESCE(cpo.ovr, cp.main_ovr) AS cur_ovr,
         COALESCE(c.in_spid, ms.spid) AS new_spid, np.name AS new_name, np.salary AS new_salary, COALESCE(npo.ovr, np.main_ovr) AS new_ovr,
         c.in_spid IS NOT NULL AS changed
  FROM Squad_Plans sp
  JOIN Match_Squad ms ON ms.match_id = sp.base_match_id AND ms.user_id = sp.user_id AND ms.position <> 28
  LEFT JOIN Squad_Plan_Changes c ON c.plan_id = sp.plan_id AND c.position = ms.position
  LEFT JOIN Squad_Plan_Positions pp ON pp.plan_id = sp.plan_id AND pp.slot = ms.position
  JOIN Players cp ON cp.spid = ms.spid
  JOIN Players np ON np.spid = COALESCE(c.in_spid, ms.spid)
  LEFT JOIN Player_Position_Ovr cpo ON cpo.spid = ms.spid AND cpo.position = ms.position
  LEFT JOIN Player_Position_Ovr npo ON npo.spid = COALESCE(c.in_spid, ms.spid) AND npo.position = COALESCE(pp.position, ms.position)
  WHERE sp.plan_id = p_plan_id;

  SELECT slot, position, grade, cur_spid, cur_name, cur_salary, cur_ovr, cur_ovr + grade_bonus(grade) + 4 AS cur_final,
         new_spid, new_name, new_salary, new_ovr, new_ovr + grade_bonus(grade) + 4 AS new_final, changed
  FROM tmp_plan_slots ORDER BY slot;

  SELECT sp.plan_id, sp.name, sp.match_type, sp.salary_cap, sp.base_match_id, sp.updated_at, sp.formation,
         (SELECT d.formation FROM Match_Details d WHERE d.match_id = sp.base_match_id AND d.user_id = sp.user_id) AS base_formation,
         IF(SUM(t.cur_salary IS NULL) > 0, NULL, SUM(t.cur_salary)) AS cur_salary_total,
         plan_salary_total(sp.plan_id) AS new_salary_total,
         sp.salary_cap - plan_salary_total(sp.plan_id) AS salary_left,
         ROUND(AVG(t.cur_ovr + grade_bonus(t.grade) + 4), 2) AS cur_power,
         ROUND(AVG(t.new_ovr + grade_bonus(t.grade) + 4), 2) AS new_power,
         SUM(t.cur_ovr IS NOT NULL) AS cur_known, SUM(t.new_ovr IS NOT NULL) AS new_known,
         SUM(t.changed) AS changes, COUNT(*) AS starters
  FROM Squad_Plans sp JOIN tmp_plan_slots t
  WHERE sp.plan_id = p_plan_id
  GROUP BY sp.plan_id, sp.name, sp.match_type, sp.salary_cap, sp.base_match_id, sp.updated_at, sp.formation;

  DROP TEMPORARY TABLE tmp_plan_slots;
END//
DELIMITER ;

-- 누적 전적(Users.wins/draws/losses)을 Match_Details에서 다시 세어 맞춘다. 트리거가 놓친 경우를 고치는 용도다.
-- 출력: p_fixed = 값이 달라 고친 유저 수. 결과: 고친 유저의 이전·이후 값.
DROP PROCEDURE IF EXISTS resync_user_records;

DELIMITER //
CREATE PROCEDURE resync_user_records(OUT p_fixed INT)
BEGIN
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;
  DROP TEMPORARY TABLE IF EXISTS tmp_record_fix;
  CREATE TEMPORARY TABLE tmp_record_fix AS
  SELECT u.user_id, u.nickname, u.wins AS old_wins, u.draws AS old_draws, u.losses AS old_losses,
         CAST(COALESCE(c.wins, 0) AS SIGNED) AS new_wins, CAST(COALESCE(c.draws, 0) AS SIGNED) AS new_draws,
         CAST(COALESCE(c.losses, 0) AS SIGNED) AS new_losses
  FROM Users u
  LEFT JOIN (
    SELECT user_id, SUM(result = 'WIN') AS wins, SUM(result = 'DRAW') AS draws, SUM(result = 'LOSE') AS losses
    FROM Match_Details GROUP BY user_id
  ) c ON c.user_id = u.user_id
  WHERE (u.wins, u.draws, u.losses) <> (COALESCE(c.wins, 0), COALESCE(c.draws, 0), COALESCE(c.losses, 0));

  UPDATE Users u JOIN tmp_record_fix f ON f.user_id = u.user_id
  SET u.wins = f.new_wins, u.draws = f.new_draws, u.losses = f.new_losses;
  SET p_fixed = ROW_COUNT();
  COMMIT;

  SELECT * FROM tmp_record_fix ORDER BY nickname;
  DROP TEMPORARY TABLE tmp_record_fix;
END//
DELIMITER ;

DROP EVENT IF EXISTS ev_refresh_leaderboards;

CREATE EVENT ev_refresh_leaderboards
ON SCHEDULE EVERY 1 HOUR
DO CALL refresh_leaderboards(10, 30);
