-- 권한 분리. 계정은 역할(role)로 묶고, 계정 자체에는 역할만 준다.
-- fc_read : 조회 전용. DB 탐색기와 Workbench로 구조·데이터를 볼 때 쓴다. 쓰기와 프로시저 실행은 거부된다.
-- fc_write: 웹 앱과 수집 스크립트용. 데이터 읽기·쓰기와 프로시저 실행만 하고, 테이블 구조는 바꿀 수 없다.
-- 스키마 변경(db:init, db:migrate)과 계정 관리는 root만 한다.
-- 계정 생성과 비밀번호는 scripts/db-users.ts가 .env.local 값으로 처리한다. 이 파일에는 비밀번호를 두지 않는다.
CREATE ROLE IF NOT EXISTS 'fc_read', 'fc_write';

GRANT SELECT, SHOW VIEW ON fconline.* TO 'fc_read';
-- 조회 계정도 읽기 전용 함수는 쓸 수 있게 함수별로만 실행 권한을 준다(쓰기 프로시저는 주지 않는다).
GRANT EXECUTE ON FUNCTION fconline.grade_bonus TO 'fc_read';
GRANT EXECUTE ON FUNCTION fconline.position_family TO 'fc_read';
GRANT EXECUTE ON FUNCTION fconline.plan_salary_total TO 'fc_read';

GRANT SELECT, SHOW VIEW, INSERT, UPDATE, DELETE, EXECUTE, CREATE TEMPORARY TABLES ON fconline.* TO 'fc_write';
