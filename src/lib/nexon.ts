import type { RawMatch } from "./transform";

const BASE_URL = "https://open.api.nexon.com";
const MIN_INTERVAL_MS = 220; // 개발 키 한도인 초당 5건보다 약간 느리게 호출한다.
const MAX_RETRIES = 3;

export class DailyLimitError extends Error {
  constructor() {
    super("오늘의 넥슨 API 호출 한도에 도달했습니다.");
    this.name = "DailyLimitError";
  }
}

export class NexonApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    readonly body: string,
  ) {
    super(`넥슨 API 오류 ${status}: ${path} ${body.slice(0, 200)}`);
    this.name = "NexonApiError";
  }
}

export interface NexonDeps {
  apiKey: string;
  /** 호출 1건을 기록하고, 기록 후의 오늘 누적 호출 수를 반환한다. */
  recordCall: () => Promise<number>;
  dailyLimit: number;
  fetchFn?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export interface MaxDivision {
  matchType: number;
  division: number;
  achievementDate: string;
}

export interface Trade {
  tradeDate: string;
  saleSn: string;
  spid: number;
  grade: number;
  value: number;
}

export class NexonClient {
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private nextSlot = 0;

  constructor(private readonly deps: NexonDeps) {
    if (!deps.apiKey) throw new Error("NEXON_API_KEY가 설정되지 않았습니다.");
    this.fetchFn = deps.fetchFn ?? fetch;
    this.sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  private async throttle(): Promise<void> {
    const now = Date.now();
    const wait = this.nextSlot - now;
    this.nextSlot = Math.max(now, this.nextSlot) + MIN_INTERVAL_MS;
    if (wait > 0) await this.sleep(wait);
  }

  private async request<T>(path: string, params: Record<string, string | number>): Promise<T> {
    const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    const url = `${BASE_URL}${path}?${query}`;

    for (let attempt = 0; ; attempt++) {
      // 실패한 호출도 서버 한도에 포함될 수 있으므로 시도마다 기록한다.
      if ((await this.deps.recordCall()) > this.deps.dailyLimit) throw new DailyLimitError();
      await this.throttle();

      const response = await this.fetchFn(url, {
        headers: { "x-nxopen-api-key": this.deps.apiKey },
      });
      if (response.ok) return (await response.json()) as T;

      if (response.status === 429 && attempt < MAX_RETRIES) {
        await this.sleep(1000 * 2 ** attempt);
        continue;
      }
      throw new NexonApiError(response.status, path, await response.text());
    }
  }

  /** 없는 닉네임이면 null을 반환한다. */
  async getOuid(nickname: string): Promise<string | null> {
    try {
      const { ouid } = await this.request<{ ouid: string }>("/fconline/v1/id", { nickname });
      return ouid;
    } catch (error) {
      if (error instanceof NexonApiError && (error.status === 400 || error.status === 404)) return null;
      throw error;
    }
  }

  getBasic(ouid: string) {
    return this.request<{ ouid: string; nickname: string; level: number }>("/fconline/v1/user/basic", { ouid });
  }

  getMaxDivision(ouid: string) {
    return this.request<MaxDivision[]>("/fconline/v1/user/maxdivision", { ouid });
  }

  getMatchIds(ouid: string, matchType: number, limit: number, offset = 0) {
    return this.request<string[]>("/fconline/v1/user/match", { ouid, matchtype: matchType, offset, limit });
  }

  getMatchDetail(matchId: string) {
    return this.request<RawMatch>("/fconline/v1/match-detail", { matchid: matchId });
  }

  /** 유저의 이적시장 거래 기록. 카드, 강화 단계, 체결가를 준다. limit 최대 100. */
  getTrades(ouid: string, tradeType: "buy" | "sell", limit = 100, offset = 0) {
    return this.request<Trade[]>("/fconline/v1/user/trade", { ouid, tradetype: tradeType, offset, limit });
  }
}
