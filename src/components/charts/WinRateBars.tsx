"use client";

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface WinRateDatum {
  label: string;
  games: number;
  wins: number;
  winRate: number;
}

/** 승률 막대. 축은 항상 0~100%이다. highlight가 있으면 그 막대만, 없으면 표본이 충분한 막대를 색으로 칠한다. */
export function WinRateBars({ title, data, highlight, minGames }: { title: string; data: WinRateDatum[]; highlight?: string | null; minGames: number }) {
  const isEmphasized = (datum: WinRateDatum) => (highlight ? datum.label === highlight : datum.games >= minGames);
  return (
    <figure>
      <figcaption className="mb-2 text-sm font-semibold">{title}</figcaption>
      <div className="h-48">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis dataKey="label" tick={{ fill: "var(--chart-muted)", fontSize: 12 }} axisLine={{ stroke: "var(--chart-axis)" }} tickLine={false} />
            <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tickFormatter={(value) => `${value}%`} tick={{ fill: "var(--chart-muted)", fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: "rgb(148 163 184 / 0.1)" }} content={<BarTooltip />} />
            <Bar dataKey="winRate" radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false}>
              {data.map((datum) => (
                <Cell key={datum.label} fill={isEmphasized(datum) ? "var(--chart-series)" : "var(--chart-muted)"} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-2 text-xs text-muted">
        <summary className="cursor-pointer">표로 보기</summary>
        <table className="mt-1 w-full text-left">
          <thead>
            <tr>
              <th scope="col" className="py-1 font-normal">구분</th>
              <th scope="col" className="py-1 text-right font-normal">경기</th>
              <th scope="col" className="py-1 text-right font-normal">승</th>
              <th scope="col" className="py-1 text-right font-normal">승률</th>
            </tr>
          </thead>
          <tbody>
            {data.map((datum) => (
              <tr key={datum.label} className="border-t border-line text-fg">
                <td className="py-1">{datum.label}</td>
                <td className="py-1 text-right">{datum.games}</td>
                <td className="py-1 text-right">{datum.wins}</td>
                <td className="py-1 text-right">{datum.games ? `${datum.winRate.toFixed(1)}%` : "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function BarTooltip({ active, payload }: { active?: boolean; payload?: readonly { payload?: WinRateDatum }[] }) {
  const datum = payload?.[0]?.payload;
  if (!active || !datum) return null;
  return (
    <div className="rounded border border-line-strong bg-ink px-2 py-1 text-xs text-fg">
      <p className="font-semibold">{datum.label}</p>
      <p>{datum.games ? `승률 ${datum.winRate.toFixed(1)}% (${datum.games}전 ${datum.wins}승)` : "경기 없음"}</p>
    </div>
  );
}
