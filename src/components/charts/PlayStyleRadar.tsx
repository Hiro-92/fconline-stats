"use client";

import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from "recharts";
import type { PlayStyle, StyleAxis } from "@/lib/analytics";

const AXES: { key: StyleAxis; label: string; source: string }[] = [
  { key: "dominance", label: "지배력", source: "점유율" },
  { key: "attack", label: "득점력", source: "슈팅 수, 유효 슈팅 비율" },
  { key: "buildUp", label: "빌드업", source: "패스 성공률" },
  { key: "pressing", label: "압박", source: "태클 시도 수" },
  { key: "defense", label: "수비 안정성", source: "파울 수 (적을수록 높음)" },
  { key: "tempo", label: "경기 템포", source: "패스 시도 수" },
];

export function PlayStyleRadar({ style, nickname }: { style: PlayStyle; nickname: string }) {
  const data = AXES.map((axis) => ({ label: axis.label, score: style.axes[axis.key], average: 50 }));

  return (
    <figure>
      <figcaption className="panel-title">플레이 스타일</figcaption>
      <p className="mt-1 flex flex-wrap gap-3 text-xs text-fg-2">
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: "var(--chart-series)" }} />{nickname}</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: "var(--chart-muted)" }} />수집 경기 평균 (50)</span>
      </p>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={data} outerRadius="72%">
            <PolarGrid stroke="var(--chart-axis)" />
            <PolarAngleAxis dataKey="label" tick={{ fill: "var(--chart-label)", fontSize: 12 }} />
            <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
            <Radar dataKey="average" stroke="var(--chart-muted)" strokeWidth={1} fill="none" isAnimationActive={false} />
            <Radar dataKey="score" stroke="var(--chart-series)" strokeWidth={2} fill="var(--chart-series)" fillOpacity={0.25} isAnimationActive={false} />
            <Tooltip content={<RadarTooltip />} />
          </RadarChart>
        </ResponsiveContainer>
      </div>
      <details className="text-xs text-muted">
        <summary className="cursor-pointer">표로 보기</summary>
        <table className="mt-1 w-full text-left">
          <thead>
            <tr>
              <th scope="col" className="py-1 font-normal">축</th>
              <th scope="col" className="py-1 font-normal">입력 스탯</th>
              <th scope="col" className="py-1 text-right font-normal">점수</th>
            </tr>
          </thead>
          <tbody>
            {AXES.map((axis) => (
              <tr key={axis.key} className="border-t border-line text-fg">
                <td className="py-1">{axis.label}</td>
                <td className="py-1 text-muted">{axis.source}</td>
                <td className="py-1 text-right">{style.axes[axis.key].toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function RadarTooltip({ active, payload }: { active?: boolean; payload?: readonly { payload?: { label: string; score: number } }[] }) {
  const datum = payload?.[0]?.payload;
  if (!active || !datum) return null;
  return (
    <div className="rounded border border-line-strong bg-ink px-2 py-1 text-xs text-fg">
      {datum.label}: {datum.score.toFixed(1)}점
    </div>
  );
}
