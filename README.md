# FC Online 전적 분석

[![CI](https://github.com/Hiro-92/fconline-stats/actions/workflows/ci.yml/badge.svg)](https://github.com/Hiro-92/fconline-stats/actions/workflows/ci.yml)

넥슨 Open API로 FC 온라인 경기 데이터를 모아 MySQL에 쌓고, **구단주가 왜 지는지 진단하고 무엇을 바꿀지 권유하는** 웹 서비스입니다.
전적 조회에서 끝나지 않고, 같은 등급 구간의 다른 팀과 비교해 약점을 찾고, 급여 한도 안에서 영입 후보를 추천합니다.

데이터베이스 과목 프로젝트로 시작했고, 스키마 설계부터 프로시저·트리거·권한 분리·인덱스 벤치마크까지 MySQL 쪽 구현에 무게를 뒀습니다.

![구단주 진단 화면](docs/images/diagnosis.png)

## 주요 기능

| 화면 | 내용 |
|---|---|
| **메타** (`/`) | 모드·등급 구간별 팀컬러, 포메이션 사용률과 승률, 평균 팀 OVR·선발 가치 |
| **구단주** (`/users/[닉네임]`) | 최근 경기, 경기 상세(슈팅 좌표·선수별 기록), **진단**(실점 위치·시간, 패인, 미스가 많은 자리), **분석**(영입·전술 권유) |
| **스쿼드 플래너** (`/users/[닉네임]/plans`) | 최근 선발 명단으로 계획을 만들고 선수를 교체. 급여 한도·포지션 역할군·중복 선수를 DB 프로시저가 검사 |
| **베스트 11** (`/best11`) | 포메이션·등급별 자리마다 평점이 가장 높은 카드 |
| **선수** (`/players`) | 선수 랭킹과 상세(포지션별 OVR, 능력치, 강화 단계별 시세, 실전 기록) |
| **DB 탐색기** (`/db`) | `information_schema`로 테이블·컬럼·키·루틴을 보여 주고, 조회 전용 계정으로 SQL을 실행 |

| 메타 | 베스트 11 | DB 탐색기 |
|---|---|---|
| ![메타](docs/images/home.png) | ![베스트 11](docs/images/best11.png) | ![DB 탐색기](docs/images/db.png) |

## 기술 스택

- **웹**: Next.js 16 (App Router, Server Actions), React 19, TypeScript, Tailwind CSS 4, Recharts
- **DB**: MySQL 8.4, `mysql2` (ORM 없이 SQL 직접 작성, 분석 쿼리 38개는 `sql/analytics/`에 파일로 분리)
- **테스트**: Vitest (단위 테스트 + 실제 MySQL에 붙는 `*.db.test.ts`)
- **데이터**: 넥슨 Open API (경기), FC 온라인 인벤 (카드 OVR·능력치·시세, 데이터는 저장소에 포함하지 않음)

## 데이터베이스 설계

테이블 25개, 외래 키 19개. 전체 정의는 [`sql/schema.sql`](sql/schema.sql)에 있습니다.

- **경기**: `Users` → `Matches` / `Match_Details`(경기 × 구단주) → `Match_Squad`(출전 선수), `Match_Shots`(슈팅 좌표)
- **카드**: `Players`, `Seasons`, `Player_Position_Ovr`(28개 포지션), `Player_Abilities`(34개 능력치), `Player_Clubs`, `Player_Prices`, `Team_Colors`
- **플래너**: `Squad_Plans`, `Squad_Plan_Changes`, `Squad_Plan_Positions`
- **운영**: `User_Mode_Sync`(API 호출 제한), `Api_Usage`, `Data_Version` / `Query_Cache`(분석 캐시)

| 객체 | 파일 | 역할 |
|---|---|---|
| 프로시저 10개 | [`procedures.sql`](sql/procedures.sql) | 플래너 CRUD(`create_squad_plan`, `set_plan_change`, `plan_report` 등)에서 급여 한도·역할군·소유자 검사를 DB가 맡고, 위반 시 `SIGNAL`로 거부 |
| 함수 3개 | 〃 | `grade_bonus`(강화 보너스), `position_family`(역할군), `plan_salary_total` |
| 트리거 3개 | [`triggers.sql`](sql/triggers.sql) | `Match_Details`가 바뀌면 `Data_Version`을 올려 분석 캐시를 무효화 |
| 이벤트 1개 | `procedures.sql` | 리더보드 주기 갱신 |
| 권한 분리 | [`privileges.sql`](sql/privileges.sql) | `fc_read`(조회 전용, DB 탐색기) / `fc_write`(웹 앱, DML·프로시저만, 구조 변경 불가) / 스키마 변경은 root만 |

프로시저의 정상 실행과 예외 처리는 [`sql/demo_procedures.sql`](sql/demo_procedures.sql)로 재현할 수 있습니다.

## 인덱스 성능 비교

같은 쿼리 29개를 "PK만 / 현재 / 후보 추가 / 일부 제거" 시나리오로 실행해 시간과 읽은 행(`Handler_read*`)을 비교했습니다. 데이터를 4배로 복제한 규모(경기 18,456, 선수 기록 652,680행)의 결과 일부입니다.

| 쿼리 | 인덱스 없음 | 현재 스키마 |
|---|--:|--:|
| 닉네임 검색 | 24.2ms · 18,019행 | 1.8ms · 2행 |
| 최근 경기 목록 | 101.7ms · 23,819행 | 6.2ms · 489행 |
| 시간대별 승률 | 77.5ms · 25,143행 | 3.7ms · 261행 |

- 유저 화면 쿼리는 `idx_details_user` 하나로 읽는 행이 1/20~1/50로 줄고, 데이터가 늘어도 그대로입니다.
- 후보 인덱스 2개는 일부 전체 집계에서 옵티마이저가 더 나쁜 계획을 골라 읽는 행이 17~78% 늘어 **추가하지 않았습니다**.
- 인덱스로 줄지 않는 전체 집계는 트리거 기반 분석 캐시로 해결했습니다(약 0.9초 → 약 3ms).

자세한 분석은 [`docs/index-analysis.md`](docs/index-analysis.md), 원자료는 [`docs/index-benchmark.md`](docs/index-benchmark.md)에 있고 `npm run bench:index -- --nickname <닉네임>`으로 다시 만들 수 있습니다(생략하면 `MY_NICKNAME`).

## 실행 방법

### 준비물

- Node.js 22 이상
- MySQL 8.4 (로컬)
- [넥슨 Open API](https://openapi.nexon.com/) 키

### 설치

```bash
npm install
cp .env.example .env.local   # NEXON_API_KEY, DB_PASSWORD 등을 채운다
```

### DB 초기화

```bash
npm run db:init      # DB·테이블·뷰·트리거·프로시저·권한 생성 (여러 번 실행해도 안전)
npm run db:users     # 조회 전용(fc_reader)·앱(fc_app) 계정 생성. .env.local의 비밀번호 사용
npm run meta:load    # 넥슨 공개 메타데이터로 선수 이름·시즌 채우기 (API 한도 사용 안 함)
```

### 데이터 수집과 실행

```bash
npm run collect -- --mode manager --seed <닉네임>   # 시드 구단주부터 상대를 따라가며 경기 수집
npm run dev                                          # http://localhost:3000
```

웹에서 닉네임을 검색해도 그 구단주의 경기를 받아 옵니다. 같은 구단주·모드는 3분에 한 번만 API를 호출합니다.
카드 OVR·능력치·시세는 `npm run inven:players`로 별도 수집하며, 없으면 전력 계산과 영입 추천이 비어 있습니다. 수집 방식은 [`docs/data-collection.md`](docs/data-collection.md)에 정리했습니다.

> `npm run db:start`는 개발 PC의 Windows 사용자 인스턴스를 켜는 스크립트입니다. 다른 환경에서는 MySQL을 직접 실행하면 됩니다.

### 테스트

```bash
npm run typecheck
npm test          # 단위 테스트
npm run test:db   # MySQL이 필요한 통합 테스트
```

GitHub Actions([`ci.yml`](.github/workflows/ci.yml))가 push와 PR마다 MySQL 8.4 컨테이너를 띄워 위 세 가지와 `npm run build`를 실행합니다.

## 문서

| 문서 | 내용 |
|---|---|
| [`DESIGN.md`](DESIGN.md) | 화면 디자인 시스템(색, 서체, 컴포넌트 규칙) |
| [`docs/data-collection.md`](docs/data-collection.md) | 수집 출처, 중복 처리, API 한도 관리 |
| [`docs/index-analysis.md`](docs/index-analysis.md) | 인덱스 전후 성능 비교 분석 |
| [`docs/diagnosis-stability.md`](docs/diagnosis-stability.md) | 진단 결과가 우연이 아닌지 경기를 둘로 나눠 검증 |

## 데이터 출처와 이용 조건

- 경기 데이터와 선수 이미지: **Data based on NEXON Open API**. 넥슨 Open API 이용약관에 따라 출처를 표기하고, 수집한 데이터는 30일 안에 갱신합니다.
- 카드 정보: [FC 온라인 인벤](https://fifaonline4.inven.co.kr/). 수집 스크립트는 시작할 때 robots.txt를 확인하고, 2초에 1건만 요청하며, 차단 응답을 받으면 멈춥니다. **수집한 데이터와 DB 덤프는 이 저장소에 포함하지 않고 재배포하지 않습니다.**
- 이 프로젝트는 학습 목적의 비공식 프로젝트이며 넥슨 및 인벤과 관련이 없습니다.

## 라이선스

코드는 [MIT License](LICENSE)를 따릅니다. 넥슨과 인벤의 데이터·이미지는 이 라이선스에 포함되지 않으며 각 제공자의 약관을 따릅니다.
