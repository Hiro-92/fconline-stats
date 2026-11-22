import { describe, expect, it } from "vitest";
import type { PeerSide } from "./analytics";
import { buildPeerRows, finishingNote, lowestRatedStarters, trailingFactors } from "./diagnosis";
import type { MatchSide } from "./queries";

describe("buildPeerRows", () => {
  const peerSide = (overrides: Partial<PeerSide> = {}): PeerSide => ({
    games: 100,
    wins: 40,
    draws: 30,
    losses: 30,
    normalGames: 100,
    metrics: {},
    finishing: { goals: 0, shots: 0 },
    opponentFinishing: { goals: 0, shots: 0 },
    ...overrides,
  });
  const find = (rows: ReturnType<typeof buildPeerRows>, key: string) => rows.find((row) => row.key === key);

  it("비교 대상이 없으면 빈 목록이다", () => {
    expect(buildPeerRows({ me: peerSide(), peer: null })).toEqual([]);
  });

  it("표준오차의 2.5배 이상일 때만 뚜렷한 차이로 본다", () => {
    // 표준오차 = sqrt(1/100 + 1/100) = 0.1414. 0.35 차이는 2.47배, 0.36 차이는 2.55배다.
    const metric = (avg: number) => ({ scored: { avg, sd: 1 } });
    const below = buildPeerRows({ me: peerSide({ metrics: metric(1.35) }), peer: peerSide({ metrics: metric(1) }) });
    const above = buildPeerRows({ me: peerSide({ metrics: metric(1.36) }), peer: peerSide({ metrics: metric(1) }) });
    expect(find(below, "scored")).toMatchObject({ clear: false, direction: null });
    expect(find(above, "scored")).toMatchObject({ clear: true, direction: "better" });
  });

  it("낮을수록 좋은 지표는 방향을 뒤집고, 좋고 나쁨이 없는 지표는 방향이 없다", () => {
    const me = peerSide({ metrics: { conceded: { avg: 2, sd: 0.1 }, fouls: { avg: 0.1, sd: 0.1 }, possession: { avg: 60, sd: 1 } } });
    const peer = peerSide({ metrics: { conceded: { avg: 1, sd: 0.1 }, fouls: { avg: 1, sd: 0.1 }, possession: { avg: 50, sd: 1 } } });
    const rows = buildPeerRows({ me, peer });
    expect(find(rows, "conceded")?.direction).toBe("worse");
    expect(find(rows, "fouls")?.direction).toBe("better");
    expect(find(rows, "possession")).toMatchObject({ clear: true, direction: null });
  });

  it("승률은 몰수를 포함한 전체 경기로 계산한다", () => {
    const rows = buildPeerRows({ me: peerSide({ games: 10, wins: 5, normalGames: 2 }), peer: peerSide() });
    expect(find(rows, "win_rate")).toMatchObject({ me: 50, peer: 40, clear: false });
  });

  it("결정력은 유효 슈팅당 득점이고 슈팅이 없으면 뺀다", () => {
    const rows = buildPeerRows({
      me: peerSide({ finishing: { goals: 1, shots: 4 }, opponentFinishing: { goals: 0, shots: 0 } }),
      peer: peerSide({ finishing: { goals: 1, shots: 2 }, opponentFinishing: { goals: 1, shots: 2 } }),
    });
    expect(find(rows, "finishing")).toMatchObject({ me: 25, peer: 50 });
    expect(find(rows, "opp_finishing")).toBeUndefined();
  });

  it("골이 유효 슈팅보다 많아도 계산이 깨지지 않는다", () => {
    const rows = buildPeerRows({
      me: peerSide({ finishing: { goals: 3, shots: 2 } }),
      peer: peerSide({ finishing: { goals: 1, shots: 2 } }),
    });
    expect(find(rows, "finishing")?.me).toBe(100);
  });

  it("표본이 모두 같은 값이면 표준오차가 0이어도 판정하지 않는다", () => {
    const metric = { scored: { avg: 1, sd: 0 } };
    expect(find(buildPeerRows({ me: peerSide({ metrics: metric }), peer: peerSide({ metrics: metric }) }), "scored")).toMatchObject({ clear: false });
  });
});

function side(overrides: Partial<Omit<MatchSide, "stats">> & { stats?: Partial<MatchSide["stats"]> } = {}): MatchSide {
  const { stats, ...rest } = overrides;
  return {
    userId: "a",
    nickname: "닉",
    result: "LOSE",
    matchEndType: 0,
    formation: "4-2-3-1",
    possession: 50,
    goals: 0,
    ownGoals: 0,
    shootoutScore: 0,
    goalTimes: [],
    squad: [],
    ...rest,
    stats: { shots: 10, effectiveShots: 5, passTry: 100, passSuccess: 80, tackleTry: 10, tackleSuccess: 5, fouls: 1, ...stats },
  };
}

describe("trailingFactors", () => {
  it("상대보다 뒤진 지표만 차이가 큰 순으로 준다", () => {
    const factors = trailingFactors(side({ stats: { shots: 5, effectiveShots: 1 } }), side());
    expect(factors.map((factor) => [factor.label, factor.mine, factor.theirs])).toEqual([
      ["유효 슈팅", "1", "5"],
      ["슈팅 정확도", "20%", "50%"],
      ["슈팅", "5", "10"],
    ]);
  });

  it("같거나 앞선 지표는 넣지 않는다", () => {
    expect(trailingFactors(side(), side())).toEqual([]);
    expect(trailingFactors(side({ possession: 60 }), side({ possession: 40 }))).toEqual([]);
  });

  it("파울은 많은 쪽이 뒤진 것이다", () => {
    expect(trailingFactors(side({ stats: { fouls: 3 } }), side()).map((factor) => factor.label)).toEqual(["파울"]);
    expect(trailingFactors(side(), side({ stats: { fouls: 3 } }))).toEqual([]);
  });

  it("시도가 0이면 비율을 비교하지 않는다", () => {
    const labels = trailingFactors(side({ stats: { shots: 0, effectiveShots: 0, passTry: 0, passSuccess: 0 } }), side()).map((factor) => factor.label);
    expect(labels).not.toContain("슈팅 정확도");
    expect(labels).not.toContain("패스 성공률");
    expect(labels).toContain("슈팅");
  });
});

describe("lowestRatedStarters", () => {
  it("선발 중 평점이 낮은 순이고 교체와 미출전은 뺀다", () => {
    const squad = [
      { spid: 1, position: 25, rating: 7, name: null, season: null },
      { spid: 2, position: 0, rating: 4, name: null, season: null },
      { spid: 3, position: 3, rating: null, name: null, season: null },
      { spid: 4, position: 28, rating: 1, name: null, season: null },
      { spid: 5, position: 10, rating: 6, name: null, season: null },
    ];
    const withPasses = squad.map((player) => ({ ...player, passTry: null, passSuccess: null }));
    expect(lowestRatedStarters(side({ squad: withPasses }), 2).map((player) => player.spid)).toEqual([2, 5]);
  });
});

describe("finishingNote", () => {
  it("유효 슈팅이 밀리지 않았는데 졌으면 결정력을 짚는다", () => {
    const note = finishingNote(side({ goals: 1, stats: { effectiveShots: 6 } }), side({ goals: 2, stats: { effectiveShots: 3 } }));
    expect(note).toContain("6:3");
    expect(note).toContain("1:2");
  });

  it("상대 유효 슈팅이 거의 실점이면 골키퍼를 짚는다", () => {
    expect(finishingNote(side({ stats: { effectiveShots: 1 } }), side({ goals: 3, stats: { effectiveShots: 3 } }))).toContain("골키퍼");
  });

  it("해당 없으면 null이다", () => {
    expect(finishingNote(side({ stats: { effectiveShots: 1 } }), side({ goals: 1, stats: { effectiveShots: 6 } }))).toBeNull();
  });
});
