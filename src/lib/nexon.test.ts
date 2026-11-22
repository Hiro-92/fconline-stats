import { describe, expect, it, vi } from "vitest";
import { DailyLimitError, NexonApiError, NexonClient } from "./nexon";

function setup(responses: Response[], { used = 0, dailyLimit = 1000 } = {}) {
  let calls = used;
  const fetchFn = vi.fn(async () => responses.shift()!);
  const sleep = vi.fn(async () => {});
  const client = new NexonClient({
    apiKey: "test-key",
    dailyLimit,
    recordCall: async () => ++calls,
    fetchFn: fetchFn as unknown as typeof fetch,
    sleep,
  });
  return { client, fetchFn, sleep, callCount: () => calls };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("NexonClient", () => {
  it("키를 헤더로 보내고 URL에는 넣지 않는다", async () => {
    const { client, fetchFn } = setup([json({ ouid: "abc" })]);
    await expect(client.getOuid("한글 닉네임")).resolves.toBe("abc");
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("nickname=%ED%95%9C%EA%B8%80");
    expect(url).not.toContain("test-key");
    expect(init.headers).toEqual({ "x-nxopen-api-key": "test-key" });
  });

  it("없는 닉네임은 null이다", async () => {
    const { client } = setup([json({ error: {} }, 400)]);
    await expect(client.getOuid("없음")).resolves.toBeNull();
  });

  it("서버 오류는 null로 숨기지 않는다", async () => {
    const { client } = setup([json({}, 500)]);
    await expect(client.getOuid("x")).rejects.toBeInstanceOf(NexonApiError);
  });

  it("429는 백오프 후 재시도하고 시도마다 호출 수를 기록한다", async () => {
    const { client, sleep, callCount } = setup([json({}, 429), json({}, 429), json(["m1"])]);
    await expect(client.getMatchIds("o", 50, 10)).resolves.toEqual(["m1"]);
    expect(callCount()).toBe(3);
    expect(sleep).toHaveBeenCalledWith(1000);
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it("429가 계속되면 재시도 횟수 후 실패한다", async () => {
    const { client, fetchFn } = setup([json({}, 429), json({}, 429), json({}, 429), json({}, 429)]);
    await expect(client.getMatchDetail("m")).rejects.toBeInstanceOf(NexonApiError);
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it("일일 한도를 넘으면 네트워크 호출 없이 중단한다", async () => {
    const { client, fetchFn } = setup([], { used: 1000, dailyLimit: 1000 });
    await expect(client.getMatchDetail("m")).rejects.toBeInstanceOf(DailyLimitError);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
