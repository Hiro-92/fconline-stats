// 넥슨 API의 유저 거래 기록을 모아 카드·강화 단계별 시세의 근거로 쓴다.
// 사용법: npm run collect:trades -- [--users 50] [--reserve 300]
// 공식경기를 많이 치른 유저부터 구매와 판매를 각 1회 호출한다.
import "./load-env";
import { parseArgs } from "node:util";
import type { RowDataPacket } from "mysql2/promise";
import { getPool } from "../src/lib/db";
import { recordApiCall } from "../src/lib/ingest";
import { DailyLimitError, NexonClient } from "../src/lib/nexon";

const { values } = parseArgs({ options: { users: { type: "string" }, reserve: { type: "string" } } });
const DAILY_LIMIT = 1000;

async function main() {
  const pool = getPool();
  const nexon = new NexonClient({
    apiKey: process.env.NEXON_API_KEY ?? "",
    recordCall: () => recordApiCall(pool),
    dailyLimit: DAILY_LIMIT - Number(values.reserve ?? 300),
  });
  const [users] = await pool.query<RowDataPacket[]>(
    // 7일 안에 거래 기록을 받은 유저는 건너뛴다. 같은 거래를 다시 받는 낭비를 막기 위해서다.
    `SELECT d.user_id, COUNT(*) AS games
     FROM Match_Details d JOIN Matches m ON m.match_id = d.match_id
     JOIN Users u ON u.user_id = d.user_id
     WHERE m.match_type = 50 AND (u.trades_checked_at IS NULL OR u.trades_checked_at < UTC_TIMESTAMP() - INTERVAL 7 DAY)
     GROUP BY d.user_id
     ORDER BY games DESC
     LIMIT ?`,
    [Number(values.users ?? 50)],
  );

  let saved = 0;
  try {
    for (const user of users) {
      for (const type of ["buy", "sell"] as const) {
        for (const trade of await nexon.getTrades(user.user_id, type)) {
          // 카드 메타를 아직 몰라도 저장할 수 있도록 Players에 먼저 넣는다.
          await pool.execute("INSERT IGNORE INTO Players (spid) VALUES (?)", [trade.spid]);
          const [result] = await pool.execute(
            `INSERT IGNORE INTO Trades (sale_sn, trade_type, spid, grade, value, traded_at) VALUES (?, ?, ?, ?, ?, ?)`,
            [trade.saleSn, type, trade.spid, trade.grade, trade.value, trade.tradeDate.slice(0, 19).replace("T", " ")],
          );
          saved += (result as { affectedRows: number }).affectedRows;
        }
      }
      await pool.execute("UPDATE Users SET trades_checked_at = UTC_TIMESTAMP() WHERE user_id = ?", [user.user_id]);
    }
  } catch (error) {
    if (!(error instanceof DailyLimitError)) throw error;
    console.log("오늘 사용할 호출 수에 도달했습니다.");
  }

  // 카드·강화 단계별 최근 7건 평균을 trade 시세로 갱신한다. 한 건의 이상 거래에 흔들리지 않게 하기 위해서다.
  await pool.query(
    `INSERT INTO Player_Prices (spid, grade, source, price, price_date)
     SELECT spid, grade, 'trade', ROUND(AVG(value)), DATE(MAX(traded_at))
     FROM (
       SELECT spid, grade, value, traded_at,
              ROW_NUMBER() OVER (PARTITION BY spid, grade ORDER BY traded_at DESC) AS recent
       FROM Trades
     ) ranked
     WHERE recent <= 7
     GROUP BY spid, grade
     ON DUPLICATE KEY UPDATE price = VALUES(price), price_date = VALUES(price_date)`,
  );
  console.log(`새 거래 ${saved}건 저장`);
  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
