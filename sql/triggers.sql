-- 경기 상세가 적재되면 같은 트랜잭션 안에서 누적 전적을 갱신한다.
-- 경기 상세가 추가·수정·삭제되면 데이터 버전을 올려 분석 캐시(Query_Cache)를 무효화한다.
DROP TRIGGER IF EXISTS trg_details_after_insert;

DELIMITER //
CREATE TRIGGER trg_details_after_insert
AFTER INSERT ON Match_Details
FOR EACH ROW
BEGIN
  UPDATE Users
  SET wins   = wins   + (NEW.result = 'WIN'),
      draws  = draws  + (NEW.result = 'DRAW'),
      losses = losses + (NEW.result = 'LOSE')
  WHERE user_id = NEW.user_id;
  UPDATE Data_Version SET version = version + 1, changed_at = UTC_TIMESTAMP() WHERE id = 1;
END//
DELIMITER ;

DROP TRIGGER IF EXISTS trg_details_after_update;

DELIMITER //
CREATE TRIGGER trg_details_after_update
AFTER UPDATE ON Match_Details
FOR EACH ROW
BEGIN
  UPDATE Data_Version SET version = version + 1, changed_at = UTC_TIMESTAMP() WHERE id = 1;
END//
DELIMITER ;

DROP TRIGGER IF EXISTS trg_details_after_delete;

DELIMITER //
CREATE TRIGGER trg_details_after_delete
AFTER DELETE ON Match_Details
FOR EACH ROW
BEGIN
  UPDATE Data_Version SET version = version + 1, changed_at = UTC_TIMESTAMP() WHERE id = 1;
END//
DELIMITER ;