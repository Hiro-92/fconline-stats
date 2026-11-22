// 넥슨 API 응답을 DB 행으로 바꾸는 순수 함수. DB와 네트워크에 의존하지 않는다.
// 응답 필드는 개인 프로젝트 메모 기준이며, 실제 응답 fixture로 확정해야 한다.

const PERIOD = 2 ** 24;

export type GamePeriod = "FIRST_HALF" | "SECOND_HALF" | "EXTRA_FIRST" | "EXTRA_SECOND" | "SHOOTOUT";

const PERIODS: { period: GamePeriod; offset: number }[] = [
  { period: "FIRST_HALF", offset: 0 },
  { period: "SECOND_HALF", offset: 2700 },
  { period: "EXTRA_FIRST", offset: 5400 },
  { period: "EXTRA_SECOND", offset: 6300 },
  { period: "SHOOTOUT", offset: 7200 },
];

/** 넥슨 공지(2023-12-04)의 변환식으로 goalTime을 경기 경과 초로 바꾼다. */
export function decodeGoalTime(raw: number): { seconds: number; period: GamePeriod } | null {
  if (!Number.isInteger(raw) || raw < 0) return null;
  const entry = PERIODS[Math.floor(raw / PERIOD)];
  if (!entry) return null;
  return { seconds: raw - Math.floor(raw / PERIOD) * PERIOD + entry.offset, period: entry.period };
}

const GK = 0;
const SUB = 28;
// 수비(1-8), 수미(9-11), 미드(12-16), 공미(17-19), 공격(20-27)
const LINE_ENDS = [8, 11, 16, 19, 27];

/** spPosition 목록에서 포메이션을 계산한다. 필드 플레이어가 10명이 아니면 null. */
export function deriveFormation(positions: number[]): string | null {
  const counts = LINE_ENDS.map(() => 0);
  let outfield = 0;
  for (const position of positions) {
    if (position === GK || position === SUB) continue;
    const line = LINE_ENDS.findIndex((end) => position <= end);
    if (position < 0 || line === -1) return null;
    counts[line] += 1;
    outfield += 1;
  }
  if (outfield !== 10) return null;
  return counts.filter((count) => count > 0).join("-");
}

export interface RawSide {
  ouid: string;
  nickname: string;
  division?: number | null;
  matchDetail?: {
    matchResult?: string | null;
    matchEndType?: number | null;
    foul?: number | null;
    possession?: number | null;
    yellowCards?: number | null;
    redCards?: number | null;
    cornerKick?: number | null;
    offsideCount?: number | null;
    dribble?: number | null;
    averageRating?: number | null;
    controller?: string | null;
  } | null;
  shoot?: {
    shootTotal?: number | null;
    effectiveShootTotal?: number | null;
    goalTotal?: number | null;
    ownGoal?: number | null;
    shootOutScore?: number | null;
    shootInPenalty?: number | null;
    goalInPenalty?: number | null;
    shootOutPenalty?: number | null;
    goalOutPenalty?: number | null;
    shootHeading?: number | null;
    goalHeading?: number | null;
  } | null;
  shootDetail?: {
    goalTime?: number | null;
    result?: number | null;
    type?: number | null;
    x?: number | null;
    y?: number | null;
    spId?: number | null;
    inPenalty?: boolean | null;
    hitPost?: boolean | null;
    assist?: boolean | null;
    assistSpId?: number | null;
  }[] | null;
  pass?: {
    passTry?: number | null;
    passSuccess?: number | null;
    shortPassTry?: number | null;
    shortPassSuccess?: number | null;
    longPassTry?: number | null;
    longPassSuccess?: number | null;
    throughPassTry?: number | null;
    throughPassSuccess?: number | null;
    lobbedThroughPassTry?: number | null;
    lobbedThroughPassSuccess?: number | null;
    drivenGroundPassTry?: number | null;
    drivenGroundPassSuccess?: number | null;
    bouncingLobPassTry?: number | null;
    bouncingLobPassSuccess?: number | null;
  } | null;
  defence?: {
    tackleTry?: number | null;
    tackleSuccess?: number | null;
    blockTry?: number | null;
    blockSuccess?: number | null;
  } | null;
  player?: {
    spId: number;
    spPosition: number;
    spGrade?: number | null;
    status?: {
      spRating?: number | null;
      goal?: number | null;
      assist?: number | null;
      shoot?: number | null;
      effectiveShoot?: number | null;
      passTry?: number | null;
      passSuccess?: number | null;
      dribbleTry?: number | null;
      dribbleSuccess?: number | null;
      ballPossesionTry?: number | null;
      ballPossesionSuccess?: number | null;
      aerialTry?: number | null;
      aerialSuccess?: number | null;
      blockTry?: number | null;
      block?: number | null;
      tackleTry?: number | null;
      tackle?: number | null;
      intercept?: number | null;
      yellowCards?: number | null;
      redCards?: number | null;
    } | null;
  }[] | null;
}

export interface RawMatch {
  matchId: string;
  matchType: number;
  matchDate: string;
  matchInfo?: RawSide[] | null;
}

export type MatchResult = "WIN" | "DRAW" | "LOSE";

/** 선수 한 명의 경기 기록. API가 주는 값을 그대로 담는다. */
export interface PlayerRecord {
  grade: number | null;
  goals: number;
  assists: number;
  shots: number;
  effectiveShots: number;
  passTry: number;
  passSuccess: number;
  dribbleTry: number;
  dribbleSuccess: number;
  possessionTry: number;
  possessionSuccess: number;
  aerialTry: number;
  aerialSuccess: number;
  blockTry: number;
  blocks: number;
  tackleTry: number;
  tackles: number;
  intercepts: number;
  yellowCards: number;
  redCards: number;
}

export interface SquadRow {
  spid: number;
  position: number;
  rating: number | null;
  /** 테스트와 예전 입력에는 없을 수 있다. */
  record?: PlayerRecord;
}

export interface ShotRow {
  shotNo: number;
  seconds: number | null;
  spid: number | null;
  shotType: number | null;
  result: number | null;
  x: number | null;
  y: number | null;
  inBox: boolean | null;
  hitPost: boolean | null;
  assistSpid: number | null;
}

/** 팀 단위 상세 기록. API 응답에서 만든 경우에만 있다. */
export interface SideExtras {
  shortPassTry: number;
  shortPassSuccess: number;
  longPassTry: number;
  longPassSuccess: number;
  throughPassTry: number;
  throughPassSuccess: number;
  lobbedThroughPassTry: number;
  lobbedThroughPassSuccess: number;
  drivenPassTry: number;
  drivenPassSuccess: number;
  bouncingPassTry: number;
  bouncingPassSuccess: number;
  shotsInBox: number;
  goalsInBox: number;
  shotsOutBox: number;
  goalsOutBox: number;
  shotsHeading: number;
  goalsHeading: number;
  blockTry: number;
  blockSuccess: number;
  yellowCards: number;
  redCards: number;
  cornerKicks: number;
  offsides: number;
  dribbleDistance: number;
  averageRating: number | null;
  controller: string | null;
  shots: ShotRow[];
}

export interface SideRow {
  userId: string;
  nickname: string;
  result: MatchResult;
  division: number | null;
  matchEndType: number;
  formation: string | null;
  possession: number;
  goals: number;
  ownGoals: number;
  shootoutScore: number;
  goalTimes: number[];
  stats: {
    shots: number;
    effectiveShots: number;
    passTry: number;
    passSuccess: number;
    tackleTry: number;
    tackleSuccess: number;
    fouls: number;
  };
  squad: SquadRow[];
  /** 테스트와 예전 입력에는 없을 수 있다. */
  extras?: SideExtras;
}

export interface NormalizedMatch {
  match: { matchId: string; matchType: number; matchDate: string };
  sides: [SideRow, SideRow];
}

const RESULTS: Record<string, MatchResult> = { 승: "WIN", 무: "DRAW", 패: "LOSE" };
const GOAL = 3;

function normalizeSide(raw: RawSide): SideRow | null {
  const result = RESULTS[raw.matchDetail?.matchResult ?? ""];
  if (!result) return null;

  const players = raw.player ?? [];
  const goalTimes = (raw.shootDetail ?? [])
    .filter((shot) => shot.result === GOAL)
    .map((shot) => decodeGoalTime(shot.goalTime ?? -1))
    .filter((goal) => goal !== null && goal.period !== "SHOOTOUT")
    .map((goal) => goal!.seconds)
    .sort((a, b) => a - b);

  return {
    userId: raw.ouid,
    nickname: raw.nickname,
    result,
    division: raw.division ?? null,
    matchEndType: raw.matchDetail?.matchEndType ?? 0,
    formation: deriveFormation(players.map((player) => player.spPosition)),
    possession: raw.matchDetail?.possession ?? 0,
    goals: raw.shoot?.goalTotal ?? 0,
    ownGoals: raw.shoot?.ownGoal ?? 0,
    shootoutScore: raw.shoot?.shootOutScore ?? 0,
    goalTimes,
    stats: {
      shots: raw.shoot?.shootTotal ?? 0,
      effectiveShots: raw.shoot?.effectiveShootTotal ?? 0,
      passTry: raw.pass?.passTry ?? 0,
      passSuccess: raw.pass?.passSuccess ?? 0,
      tackleTry: raw.defence?.tackleTry ?? 0,
      tackleSuccess: raw.defence?.tackleSuccess ?? 0,
      fouls: raw.matchDetail?.foul ?? 0,
    },
    squad: players.map((player) => {
      const status = player.status;
      return {
        spid: player.spId,
        position: player.spPosition,
        // 평점 0은 미출전 표시이므로 평균에서 빠지도록 NULL로 저장한다.
        rating: status?.spRating ? status.spRating : null,
        record: {
          grade: player.spGrade ?? null,
          goals: status?.goal ?? 0,
          assists: status?.assist ?? 0,
          shots: status?.shoot ?? 0,
          effectiveShots: status?.effectiveShoot ?? 0,
          passTry: status?.passTry ?? 0,
          passSuccess: status?.passSuccess ?? 0,
          dribbleTry: status?.dribbleTry ?? 0,
          dribbleSuccess: status?.dribbleSuccess ?? 0,
          possessionTry: status?.ballPossesionTry ?? 0,
          possessionSuccess: status?.ballPossesionSuccess ?? 0,
          aerialTry: status?.aerialTry ?? 0,
          aerialSuccess: status?.aerialSuccess ?? 0,
          blockTry: status?.blockTry ?? 0,
          blocks: status?.block ?? 0,
          tackleTry: status?.tackleTry ?? 0,
          tackles: status?.tackle ?? 0,
          intercepts: status?.intercept ?? 0,
          yellowCards: status?.yellowCards ?? 0,
          redCards: status?.redCards ?? 0,
        },
      };
    }),
    extras: {
      shortPassTry: raw.pass?.shortPassTry ?? 0,
      shortPassSuccess: raw.pass?.shortPassSuccess ?? 0,
      longPassTry: raw.pass?.longPassTry ?? 0,
      longPassSuccess: raw.pass?.longPassSuccess ?? 0,
      throughPassTry: raw.pass?.throughPassTry ?? 0,
      throughPassSuccess: raw.pass?.throughPassSuccess ?? 0,
      lobbedThroughPassTry: raw.pass?.lobbedThroughPassTry ?? 0,
      lobbedThroughPassSuccess: raw.pass?.lobbedThroughPassSuccess ?? 0,
      drivenPassTry: raw.pass?.drivenGroundPassTry ?? 0,
      drivenPassSuccess: raw.pass?.drivenGroundPassSuccess ?? 0,
      bouncingPassTry: raw.pass?.bouncingLobPassTry ?? 0,
      bouncingPassSuccess: raw.pass?.bouncingLobPassSuccess ?? 0,
      shotsInBox: raw.shoot?.shootInPenalty ?? 0,
      goalsInBox: raw.shoot?.goalInPenalty ?? 0,
      shotsOutBox: raw.shoot?.shootOutPenalty ?? 0,
      goalsOutBox: raw.shoot?.goalOutPenalty ?? 0,
      shotsHeading: raw.shoot?.shootHeading ?? 0,
      goalsHeading: raw.shoot?.goalHeading ?? 0,
      blockTry: raw.defence?.blockTry ?? 0,
      blockSuccess: raw.defence?.blockSuccess ?? 0,
      yellowCards: raw.matchDetail?.yellowCards ?? 0,
      redCards: raw.matchDetail?.redCards ?? 0,
      cornerKicks: raw.matchDetail?.cornerKick ?? 0,
      offsides: raw.matchDetail?.offsideCount ?? 0,
      dribbleDistance: raw.matchDetail?.dribble ?? 0,
      averageRating: raw.matchDetail?.averageRating ?? null,
      controller: raw.matchDetail?.controller ?? null,
      shots: toShots(raw.shootDetail ?? []),
    },
  };
}

/** 슈팅 기록. 승부차기 구간은 경기 내용이 아니므로 뺀다. 시각을 해석할 수 없는 슈팅은 시각만 비워 둔다. */
function toShots(shots: NonNullable<RawSide["shootDetail"]>): ShotRow[] {
  return shots.flatMap((shot, index) => {
    const decoded = decodeGoalTime(shot.goalTime ?? -1);
    if (decoded?.period === "SHOOTOUT") return [];
    return [{
      shotNo: index + 1,
      seconds: decoded?.seconds ?? null,
      spid: shot.spId ?? null,
      shotType: shot.type ?? null,
      result: shot.result ?? null,
      x: shot.x ?? null,
      y: shot.y ?? null,
      inBox: shot.inPenalty ?? null,
      hitPost: shot.hitPost ?? null,
      assistSpid: shot.assist ? shot.assistSpId ?? null : null,
    }];
  });
}

/** 적재할 수 없는 매치(참가자 2명 아님, 승패 불명)는 null을 반환한다. */
export function normalizeMatch(raw: RawMatch): NormalizedMatch | null {
  const info = raw.matchInfo ?? [];
  if (info.length !== 2) return null;
  const first = normalizeSide(info[0]);
  const second = normalizeSide(info[1]);
  if (!first || !second) return null;

  return {
    match: {
      matchId: raw.matchId,
      matchType: raw.matchType,
      // UTC 문자열을 시간대 변환 없이 DATETIME 형식으로 바꾼다.
      matchDate: raw.matchDate.slice(0, 19).replace("T", " "),
    },
    sides: [first, second],
  };
}
