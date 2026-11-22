-- FC Online 전적 서비스 스키마 (MySQL 8.0.19 이상)
-- 여러 번 실행해도 안전하다. 기존 테이블과 데이터는 건드리지 않는다.

CREATE TABLE IF NOT EXISTS Users (
  user_id        VARCHAR(64) NOT NULL COMMENT 'Nexon ouid',
  nickname       VARCHAR(32) NOT NULL COMMENT '변경될 수 있어 UNIQUE를 걸지 않는다',
  wins           INT NOT NULL DEFAULT 0,
  draws          INT NOT NULL DEFAULT 0,
  losses         INT NOT NULL DEFAULT 0,
  last_synced_at DATETIME NULL COMMENT 'NULL이면 아직 수집하지 않은 유저',
  ouid_checked_at     DATETIME NULL COMMENT '닉네임 → ouid를 API로 마지막 확인한 시각. 24시간 안이면 다시 묻지 않는다',
  division_checked_at DATETIME NULL COMMENT '최고 등급을 API로 마지막 확인한 시각',
  trades_checked_at   DATETIME NULL COMMENT '거래 기록을 마지막으로 받은 시각. 7일 안이면 다시 받지 않는다',
  PRIMARY KEY (user_id),
  INDEX idx_users_nickname (nickname),
  INDEX idx_users_synced (last_synced_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 검색 시 모드별 경기 동기화 시각. 같은 유저·모드는 일정 간격 안에 한 번만 API를 부르도록 갱신권으로 쓴다.
CREATE TABLE IF NOT EXISTS User_Mode_Sync (
  user_id    VARCHAR(64) NOT NULL,
  match_type INT NOT NULL,
  synced_at  DATETIME NULL COMMENT '마지막으로 갱신권을 얻은 시각. NULL이면 아직 없음',
  PRIMARY KEY (user_id, match_type),
  CONSTRAINT fk_mode_sync_user FOREIGN KEY (user_id) REFERENCES Users (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS User_Tiers (
  user_id          VARCHAR(64) NOT NULL,
  match_type       INT NOT NULL,
  highest_division INT NOT NULL COMMENT '모드별 역대 최고 등급 코드. 작을수록 높다',
  PRIMARY KEY (user_id, match_type),
  CONSTRAINT fk_tier_user FOREIGN KEY (user_id) REFERENCES Users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Matches (
  match_id   VARCHAR(64) NOT NULL,
  match_type INT NOT NULL,
  match_date DATETIME NOT NULL COMMENT 'UTC',
  unavailable_at DATETIME NULL COMMENT '재수집 때 API에서 사라진 것을 확인한 시각',
  PRIMARY KEY (match_id),
  INDEX idx_matches_date (match_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Match_Details (
  match_id        VARCHAR(64) NOT NULL,
  user_id         VARCHAR(64) NOT NULL,
  result          ENUM('WIN','DRAW','LOSE') NOT NULL,
  division        INT NULL COMMENT '경기 시점의 등급 코드. 작을수록 높다. 이 컬럼 추가 전 경기는 NULL',
  match_end_type  INT NOT NULL DEFAULT 0,
  formation       VARCHAR(16) NULL COMMENT 'spPosition에서 계산한 파생값. 집계 성능을 위해 저장',
  possession      INT NOT NULL,
  goals           INT NOT NULL DEFAULT 0,
  own_goals       INT NOT NULL DEFAULT 0,
  shootout_score  INT NOT NULL DEFAULT 0,
  goal_times      JSON NOT NULL COMMENT '득점 시각(초) 배열. 승부차기 제외',
  shots           INT NOT NULL DEFAULT 0,
  effective_shots INT NOT NULL DEFAULT 0,
  pass_try        INT NOT NULL DEFAULT 0,
  pass_success    INT NOT NULL DEFAULT 0,
  tackle_try      INT NOT NULL DEFAULT 0,
  tackle_success  INT NOT NULL DEFAULT 0,
  fouls           INT NOT NULL DEFAULT 0,
  detail_level    TINYINT NOT NULL DEFAULT 0 COMMENT '0: 기본 수집, 1: 선수별 기록까지 수집, -1: 재수집 불가',
  short_pass_try INT NULL, short_pass_success INT NULL,
  long_pass_try INT NULL, long_pass_success INT NULL,
  through_pass_try INT NULL, through_pass_success INT NULL,
  lobbed_through_pass_try INT NULL, lobbed_through_pass_success INT NULL,
  driven_pass_try INT NULL, driven_pass_success INT NULL,
  bouncing_pass_try INT NULL, bouncing_pass_success INT NULL,
  shots_in_box INT NULL, goals_in_box INT NULL,
  shots_out_box INT NULL, goals_out_box INT NULL,
  shots_heading INT NULL, goals_heading INT NULL,
  block_try INT NULL, block_success INT NULL,
  yellow_cards INT NULL, red_cards INT NULL,
  corner_kicks INT NULL, offsides INT NULL, dribble_distance INT NULL,
  average_rating DECIMAL(5,3) NULL, controller VARCHAR(16) NULL,
  -- 반정규화: 이 팀 출전 선수(교체 미출전 28 제외, 평점 있는 선수) 평점 합과 인원. Match_Squad에서 계산할 수 있지만
  -- 영입 권유가 "팀 동료 대비 평점"을 구할 때마다 경기 전체를 다시 집계하면 1~2초가 걸려 적재 때 함께 저장한다.
  squad_rating_sum DECIMAL(6,2) NULL, squad_rated TINYINT NULL,
  PRIMARY KEY (match_id, user_id),
  INDEX idx_details_user (user_id),
  INDEX idx_details_formation (formation),
  INDEX idx_details_division (division),
  CONSTRAINT fk_details_match FOREIGN KEY (match_id) REFERENCES Matches (match_id),
  CONSTRAINT fk_details_user FOREIGN KEY (user_id) REFERENCES Users (user_id),
  CONSTRAINT chk_possession CHECK (possession BETWEEN 0 AND 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Seasons (
  season_id INT NOT NULL COMMENT 'spid DIV 1000000과 같다',
  name      VARCHAR(100) NOT NULL,
  PRIMARY KEY (season_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Players (
  spid              BIGINT NOT NULL,
  name              VARCHAR(100) NULL COMMENT '메타데이터 적재 전에는 NULL',
  salary            INT NULL COMMENT 'API에 없음. 수집 시점의 스냅샷',
  salary_updated_at DATETIME NULL,
  nation            VARCHAR(40) NULL,
  main_position     INT NULL COMMENT 'spPosition 코드. 인벤 포지션 코드 - 1',
  main_ovr          INT NULL COMMENT '주 포지션 OVR. 강화 전',
  skill_moves       TINYINT NULL,
  left_foot         TINYINT NULL,
  right_foot        TINYINT NULL,
  height_cm         SMALLINT NULL,
  weight_kg         SMALLINT NULL,
  traits            JSON NULL,
  info_updated_at   DATETIME NULL COMMENT 'NULL이면 인벤 정보 미수집',
  info_checked_at   DATETIME NULL COMMENT '인벤에 페이지가 없음을 확인한 시각. 30일 동안 다시 묻지 않는다',
  PRIMARY KEY (spid),
  INDEX idx_players_position (main_position)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 선수 특성 사전. 설명은 인벤 선수 페이지의 툴팁(게임 안 설명)을 그대로 저장한다.
-- 설명이 '(AI)'로 시작하는 특성은 AI가 조종할 때의 움직임을 바꾼다(예: 라인 브레이커 = 침투).
CREATE TABLE IF NOT EXISTS Traits (
  name        VARCHAR(40) NOT NULL,
  description VARCHAR(255) NOT NULL,
  is_ai       BOOLEAN NOT NULL COMMENT '설명이 (AI)로 시작하면 참',
  updated_at  DATETIME NOT NULL,
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Player_Position_Ovr (
  spid     BIGINT NOT NULL,
  position INT NOT NULL COMMENT 'spPosition 코드',
  ovr      INT NOT NULL COMMENT '강화 전 해당 자리 OVR',
  PRIMARY KEY (spid, position),
  CONSTRAINT fk_position_player FOREIGN KEY (spid) REFERENCES Players (spid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Player_Abilities (
  spid    BIGINT NOT NULL,
  ability VARCHAR(32) NOT NULL COMMENT '인벤 능력치 키. 예: sprintspeed',
  value   INT NOT NULL,
  PRIMARY KEY (spid, ability),
  CONSTRAINT fk_ability_player FOREIGN KEY (spid) REFERENCES Players (spid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Player_Clubs (
  spid      BIGINT NOT NULL,
  club      VARCHAR(80) NOT NULL,
  from_year SMALLINT NOT NULL DEFAULT 0,
  to_year   SMALLINT NULL COMMENT 'NULL이면 현재 소속',
  is_loan   BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (spid, club, from_year),
  INDEX idx_clubs_club (club),
  CONSTRAINT fk_club_player FOREIGN KEY (spid) REFERENCES Players (spid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Player_Prices (
  spid       BIGINT NOT NULL,
  grade      TINYINT NOT NULL COMMENT '강화 단계',
  source     ENUM('inven','trade') NOT NULL,
  price      BIGINT NOT NULL COMMENT 'BP',
  price_date DATE NOT NULL,
  PRIMARY KEY (spid, grade, source),
  CONSTRAINT fk_price_player FOREIGN KEY (spid) REFERENCES Players (spid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Team_Colors (
  team_color_id INT NOT NULL COMMENT '인벤 코드에서 단계를 뺀 값',
  name          VARCHAR(80) NOT NULL,
  color_type    TINYINT NOT NULL COMMENT '11: 클럽·특수, 12: 국가, 13: 특수',
  PRIMARY KEY (team_color_id),
  INDEX idx_team_colors_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Team_Color_Levels (
  team_color_id  INT NOT NULL,
  level          TINYINT NOT NULL,
  required_count TINYINT NULL COMMENT 'NULL이면 필요 인원 미수집',
  effects        JSON NOT NULL,
  PRIMARY KEY (team_color_id, level),
  CONSTRAINT fk_level_color FOREIGN KEY (team_color_id) REFERENCES Team_Colors (team_color_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Match_Squad (
  match_id VARCHAR(64) NOT NULL,
  user_id  VARCHAR(64) NOT NULL,
  spid     BIGINT NOT NULL,
  position INT NOT NULL,
  rating   DECIMAL(3,1) NULL COMMENT 'NULL이면 미출전',
  grade TINYINT NULL COMMENT '강화 단계',
  goals INT NULL, assists INT NULL, shots INT NULL, effective_shots INT NULL,
  pass_try INT NULL, pass_success INT NULL,
  dribble_try INT NULL, dribble_success INT NULL,
  possession_try INT NULL, possession_success INT NULL,
  aerial_try INT NULL, aerial_success INT NULL,
  block_try INT NULL, blocks INT NULL,
  tackle_try INT NULL, tackles INT NULL,
  intercepts INT NULL, yellow_cards INT NULL, red_cards INT NULL,
  PRIMARY KEY (match_id, user_id, spid),
  INDEX idx_squad_spid (spid),
  CONSTRAINT fk_squad_detail FOREIGN KEY (match_id, user_id) REFERENCES Match_Details (match_id, user_id),
  CONSTRAINT fk_squad_player FOREIGN KEY (spid) REFERENCES Players (spid),
  CONSTRAINT chk_rating CHECK (rating BETWEEN 0.0 AND 10.0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Match_Shots (
  match_id    VARCHAR(64) NOT NULL,
  user_id     VARCHAR(64) NOT NULL,
  shot_no     SMALLINT NOT NULL,
  seconds     INT NULL COMMENT '경기 경과 초. 승부차기는 저장하지 않는다',
  spid        BIGINT NULL,
  shot_type   TINYINT NULL COMMENT 'API type 코드. 의미 미확정',
  result      TINYINT NULL COMMENT 'API result 코드. 3이 득점',
  x           DECIMAL(6,5) NULL COMMENT '0~1. 1이 상대 골대 쪽',
  y           DECIMAL(6,5) NULL,
  in_box      BOOLEAN NULL,
  hit_post    BOOLEAN NULL,
  assist_spid BIGINT NULL,
  PRIMARY KEY (match_id, user_id, shot_no),
  CONSTRAINT fk_shot_detail FOREIGN KEY (match_id, user_id) REFERENCES Match_Details (match_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Trades (
  sale_sn    VARCHAR(64) NOT NULL,
  trade_type ENUM('buy','sell') NOT NULL,
  spid       BIGINT NOT NULL,
  grade      TINYINT NOT NULL,
  value      BIGINT NOT NULL COMMENT 'BP',
  traded_at  DATETIME NOT NULL,
  PRIMARY KEY (sale_sn, trade_type),
  INDEX idx_trades_card (spid, grade, traded_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Leaderboard_Users (
  user_id     VARCHAR(64) NOT NULL,
  match_type  INT NOT NULL,
  rank_no     INT NOT NULL,
  games       INT NOT NULL,
  wins        INT NOT NULL,
  win_rate    DECIMAL(5,2) NOT NULL,
  computed_at DATETIME NOT NULL,
  PRIMARY KEY (user_id, match_type),
  INDEX idx_lb_users_rank (match_type, rank_no),
  CONSTRAINT fk_lb_user FOREIGN KEY (user_id) REFERENCES Users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Leaderboard_Formations (
  formation   VARCHAR(16) NOT NULL,
  match_type  INT NOT NULL,
  rank_no     INT NOT NULL,
  games       INT NOT NULL,
  wins        INT NOT NULL,
  win_rate    DECIMAL(5,2) NOT NULL,
  computed_at DATETIME NOT NULL,
  PRIMARY KEY (formation, match_type),
  INDEX idx_lb_formations_rank (match_type, rank_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS Api_Usage (
  usage_date DATE NOT NULL,
  calls      INT NOT NULL DEFAULT 0,
  PRIMARY KEY (usage_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 스쿼드 플래너: 최근 선발 명단을 바탕으로 자리를 바꿔 보는 보강 계획. 저장·수정·삭제는 프로시저로만 한다.
CREATE TABLE IF NOT EXISTS Squad_Plans (
  plan_id       INT NOT NULL AUTO_INCREMENT,
  user_id       VARCHAR(64) NOT NULL,
  match_type    INT NOT NULL,
  base_match_id VARCHAR(64) NOT NULL COMMENT '계획의 출발점인 선발 명단 경기',
  name          VARCHAR(40) NOT NULL,
  salary_cap    SMALLINT NOT NULL,
  formation     VARCHAR(16) NULL COMMENT 'NULL이면 출발 경기의 포메이션 그대로',
  created_at    DATETIME NOT NULL,
  updated_at    DATETIME NOT NULL,
  PRIMARY KEY (plan_id),
  UNIQUE KEY uq_plan_name (user_id, match_type, name),
  CONSTRAINT fk_plan_user FOREIGN KEY (user_id) REFERENCES Users (user_id) ON DELETE CASCADE,
  CONSTRAINT fk_plan_base FOREIGN KEY (base_match_id, user_id) REFERENCES Match_Details (match_id, user_id),
  CONSTRAINT chk_plan_cap CHECK (salary_cap BETWEEN 1 AND 999),
  CONSTRAINT chk_plan_name CHECK (CHAR_LENGTH(TRIM(name)) > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 계획의 자리별 교체. 자리 하나에 교체 하나다.
CREATE TABLE IF NOT EXISTS Squad_Plan_Changes (
  plan_id    INT NOT NULL,
  position   TINYINT NOT NULL,
  out_spid   BIGINT NOT NULL,
  in_spid    BIGINT NOT NULL,
  changed_at DATETIME NOT NULL,
  PRIMARY KEY (plan_id, position),
  CONSTRAINT fk_change_plan FOREIGN KEY (plan_id) REFERENCES Squad_Plans (plan_id) ON DELETE CASCADE,
  CONSTRAINT fk_change_out FOREIGN KEY (out_spid) REFERENCES Players (spid),
  CONSTRAINT fk_change_in FOREIGN KEY (in_spid) REFERENCES Players (spid),
  CONSTRAINT chk_change_position CHECK (position BETWEEN 0 AND 27),
  CONSTRAINT chk_change_differs CHECK (out_spid <> in_spid)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 계획의 포메이션 변경. 출발 경기의 자리(slot)마다 새 포메이션에서 뛸 자리(position)다. 행이 없으면 원래 자리 그대로다.
CREATE TABLE IF NOT EXISTS Squad_Plan_Positions (
  plan_id  INT NOT NULL,
  slot     TINYINT NOT NULL COMMENT '출발 경기 Match_Squad.position',
  position TINYINT NOT NULL COMMENT '새 포메이션에서의 자리',
  PRIMARY KEY (plan_id, slot),
  UNIQUE KEY uq_plan_position (plan_id, position),
  CONSTRAINT fk_position_plan FOREIGN KEY (plan_id) REFERENCES Squad_Plans (plan_id) ON DELETE CASCADE,
  CONSTRAINT chk_position_slot CHECK (slot BETWEEN 0 AND 27),
  CONSTRAINT chk_position_range CHECK (position BETWEEN 0 AND 27)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 분석 결과 캐시(2026-11-22). 기준값(전체·구간 평균)처럼 무거운 집계 결과를 저장해 두고, 경기 데이터가 바뀌지 않았으면 다시 계산하지 않는다.
-- Data_Version은 Match_Details가 바뀔 때마다 트리거가 1씩 올린다(sql/triggers.sql). 캐시 행의 data_version이 현재 값과 같을 때만 쓴다.
-- 그래서 캐시 결과는 다시 계산한 결과와 항상 같다. 오래된 버전의 행은 새로 저장할 때 지운다.
CREATE TABLE IF NOT EXISTS Data_Version (
  id         TINYINT NOT NULL,
  version    BIGINT NOT NULL,
  changed_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  CONSTRAINT chk_data_version_single CHECK (id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

INSERT IGNORE INTO Data_Version (id, version, changed_at) VALUES (1, 0, UTC_TIMESTAMP());

CREATE TABLE IF NOT EXISTS Query_Cache (
  cache_key    CHAR(64) NOT NULL COMMENT 'SHA-256(쿼리 이름 + 매개변수)',
  name         VARCHAR(64) NOT NULL,
  data_version BIGINT NOT NULL,
  payload      LONGTEXT NOT NULL COMMENT '결과 행 배열(JSON)',
  computed_at  DATETIME NOT NULL,
  PRIMARY KEY (cache_key),
  INDEX idx_cache_version (data_version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
