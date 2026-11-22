import { getPool } from "./db";
import { recordApiCall } from "./ingest";
import { NexonClient } from "./nexon";

// 호출 간격 제한이 인스턴스 단위이므로 서버 전체에서 하나만 쓴다.
const holder = globalThis as unknown as { __nexon?: NexonClient };

export function getNexon(): NexonClient {
  holder.__nexon ??= new NexonClient({
    apiKey: process.env.NEXON_API_KEY ?? "",
    dailyLimit: Number(process.env.NEXON_DAILY_LIMIT ?? 1000),
    recordCall: () => recordApiCall(getPool()),
  });
  return holder.__nexon;
}
