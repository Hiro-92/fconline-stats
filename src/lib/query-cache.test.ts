import type { Pool } from "mysql2/promise";
import { describe, expect, it } from "vitest";
import { sameVersion } from "./query-cache";

/** Data_Version 조회마다 versions를 차례로 돌려주는 가짜 풀 */
function fakePool(versions: (number | Error)[]): Pool {
  let i = 0;
  return {
    query: async () => {
      const next = versions[Math.min(i++, versions.length - 1)];
      if (next instanceof Error) throw next;
      return [[{ version: next }]];
    },
  } as unknown as Pool;
}

describe("같은 데이터 버전으로 계산", () => {
  it("앞뒤 버전이 같으면 한 번만 계산한다", async () => {
    let runs = 0;
    await expect(sameVersion(fakePool([5, 5]), async () => ++runs)).resolves.toBe(1);
    expect(runs).toBe(1);
  });

  it("계산 중 버전이 바뀌면(경기 수집) 다시 계산한다", async () => {
    let runs = 0;
    await expect(sameVersion(fakePool([5, 6, 6, 6]), async () => ++runs)).resolves.toBe(2);
  });

  it("계속 바뀌면 정해진 횟수 뒤 마지막 결과를 쓰고, 버전 테이블이 없으면 그대로 쓴다", async () => {
    let runs = 0;
    await expect(sameVersion(fakePool([1, 2, 3, 4, 5, 6, 7]), async () => ++runs)).resolves.toBe(3);
    runs = 0;
    await expect(sameVersion(fakePool([new Error("no table")]), async () => ++runs)).resolves.toBe(1);
  });
});
