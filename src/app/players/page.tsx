import { PlayerFace } from "@/components/PlayerFace";
import { MoreRows } from "@/components/Disclosure";
import { Explain } from "@/components/Explain";
import Link from "next/link";
import { ModeTabs } from "@/components/ModeTabs";
import { TierTabs } from "@/components/TierTabs";
import { getPlayerUsageByLine, getPlayerValue, type PlayerLine, type PlayerStat, type PlayerUsageByLine, type PlayerValue } from "@/lib/analytics";
import { getPool } from "@/lib/db";
import { positionName } from "@/lib/format";
import { searchPlayers } from "@/lib/player-detail";
import { parseMode } from "@/lib/modes";
import { parseTier, tierRangeLabel } from "@/lib/tiers";

export const dynamic = "force-dynamic";

const MIN_APPEARANCES = 10;
const LINES: { line: PlayerLine; label: string }[] = [
  { line: "FW", label: "공격수" },
  { line: "MF", label: "미드필더" },
  { line: "DF", label: "수비수" },
  { line: "GK", label: "골키퍼" },
];

export default async function PlayersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const mode = parseMode(params.mode);
  const tier = parseTier(params.tier);
  const pool = getPool();
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 40) : "";
  const [value, usage, found] = await Promise.all([
    getPlayerValue(pool, MIN_APPEARANCES, 10, mode.matchType, tier),
    getPlayerUsageByLine(pool, 10, mode.matchType, tier),
    searchPlayers(pool, search),
  ]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold leading-7 tracking-tight md:text-2xl">선수 지표</h1>
        <div className="flex flex-wrap items-center gap-2">
          {/* 선수 검색을 머리 줄에 두어 따로 빈 패널을 만들지 않는다. */}
          <form method="get" role="search" aria-label="선수 검색" className="flex gap-2">
            <input type="hidden" name="mode" value={mode.key} />
            <input name="q" defaultValue={search} maxLength={40} placeholder="선수 이름 (예: 손흥민)" aria-label="선수 이름" className="input h-9 w-48 md:w-60" />
            <button type="submit" className="btn btn-primary h-9">선수 검색</button>
          </form>
          <ModeTabs basePath="/players" current={mode.key} extra={tier ? { tier: tier.key } : undefined} />
        </div>
      </div>
      <TierTabs basePath="/players" mode={mode.key} current={tier?.key ?? null} />

      {search && (
      <section className="panel" aria-label="선수 검색 결과">
        <h2 className="panel-title mb-3">“{search}” 검색 결과</h2>
        {(
          found.length === 0 ? (
            <p className="mt-3 text-sm text-muted">“{search}”에 해당하는 선수가 없습니다.</p>
          ) : (
            <ul className="mt-3 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {found.map((player) => (
                <li key={player.spid}>
                  <Link href={`/players/${player.spid}`} className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-1.5 text-sm hover:bg-raised">
                    <span className="truncate">
                      {player.name}
                      {player.season && <span className="ml-1 text-xs text-warn">{player.season}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-muted">
                      {player.mainPosition === null ? "" : `${positionName(player.mainPosition)} `}OVR {player.mainOvr ?? "-"} · 출전 {player.appearances}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )
        )}
      </section>
      )}

      <section>
        <div className="mb-3 flex items-center gap-2">
          <h2 className="panel-title">포지션별 가성비 랭킹</h2>
          <Explain className="explain-inline">
            <p>평균 평점 ÷ 급여가 높은 순. 포지션마다 평점 기준이 달라 같은 포지션 안에서만 비교합니다. 해당 포지션 선발 {MIN_APPEARANCES}회 이상, 교체 출전과 몰수 경기 제외.</p>
            <p>급여 출처: FC 온라인 인벤(수집 시점 기준, 많이 출전한 선수 100명).</p>
          </Explain>
        </div>
        {value.length === 0 ? (
          <p className="panel py-6 text-center text-sm text-muted">
            조건을 만족하는 선수가 없습니다. 이 모드의 경기가 더 쌓이고 해당 선수의 급여가 입력되면 표시됩니다.
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {LINES.map(({ line, label }) => (
              <LineRanking key={line} label={label} players={value.filter((player) => player.line === line)} />
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="panel-title mb-3">포지션별 많이 출전한 선수</h2>
        {usage.length === 0 ? (
          <p className="panel py-6 text-center text-sm text-muted">아직 집계할 경기가 없습니다.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {LINES.map(({ line, label }) => (
              <UsageRanking key={line} label={label} players={usage.filter((player) => player.line === line)} tierText={tier ? tierRangeLabel(tier) : "전 등급"} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function UsageRanking({ label, players, tierText }: { label: string; players: PlayerUsageByLine[]; tierText: string }) {
  return (
    <div className="panel">
      <h3 className="mb-2 text-sm font-semibold text-fg">{label}</h3>
      {players.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">아직 출전 기록이 없습니다.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col" className="w-10">순위</th>
              <th scope="col">선수</th>
              <th scope="col" className="text-right">출전</th>
              <th scope="col" className="text-right">평점</th>
            </tr>
          </thead>
          <tbody>
            <MoreRows colSpan={4} initial={3} unit="명" rows={players.map((player) => (
              <tr key={player.spid}>
                <td className="num text-base text-faint">{player.rankNo}</td>
                <td><PlayerName player={player} /></td>
                <td className="text-right text-fg-2">{player.appearances.toLocaleString()}</td>
                <td className="text-right font-semibold">{player.avgRating.toFixed(2)}</td>
              </tr>
            ))} />
          </tbody>
        </table>
      )}
      <Explain>
        <p>수집된 경기 기준, {tierText}. 그 포지션에 선발로 뛴 경기만 셉니다. 교체 출전과 몰수 경기는 세지 않고, 여러 포지션을 뛴 선수는 포지션마다 따로 나옵니다.</p>
      </Explain>
    </div>
  );
}

function LineRanking({ label, players }: { label: string; players: PlayerValue[] }) {
  return (
    <div className="panel">
      <h3 className="mb-2 text-sm font-semibold text-fg">{label}</h3>
      {players.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted">조건을 만족하는 선수가 없습니다.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col" className="w-10">순위</th>
              <th scope="col">선수</th>
              <th scope="col" className="text-right">급여</th>
              <th scope="col" className="text-right">평점</th>
              <th scope="col" className="text-right">출전</th>
              <th scope="col" className="text-right">가성비</th>
            </tr>
          </thead>
          <tbody>
            <MoreRows colSpan={6} initial={3} unit="명" rows={players.map((player) => (
              <tr key={player.spid}>
                <td className="num text-base text-faint">{player.rankNo}</td>
                <td><PlayerName player={player} /></td>
                <td className="text-right">{player.salary}</td>
                <td className="text-right">{player.avgRating.toFixed(2)}</td>
                <td className="text-right">{player.appearances}</td>
                <td className="text-right font-semibold">{player.valueIndex.toFixed(3)}</td>
              </tr>
            ))} />
          </tbody>
        </table>
      )}
    </div>
  );
}

function PlayerName({ player }: { player: PlayerStat }) {
  return (
    <Link href={`/players/${player.spid}`} className="group flex items-center gap-2.5">
      <PlayerFace spid={player.spid} name={player.name} size={30} />
      <span className="min-w-0 group-hover:text-brand-ink group-hover:underline">
        {player.name ?? `#${player.spid}`}
        {player.season && <span className="ml-1 text-xs text-muted">{player.season}</span>}
      </span>
    </Link>
  );
}
