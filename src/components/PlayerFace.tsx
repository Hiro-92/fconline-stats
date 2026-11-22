"use client";
// 선수 얼굴 이미지. 넥슨 Open API 가이드의 선수 이미지 주소를 쓴다.
// 시즌 카드 이미지(playersAction, spid)가 없으면 기본 얼굴(players, pid = spid의 뒤 6자리)로, 그것도 없으면 실루엣으로 바꾼다.
import { useState } from "react";

const CDN = "https://fco.dn.nexoncdn.co.kr/live/externalAssets/common";

function sources(spid: number): string[] {
  return [`${CDN}/playersAction/p${spid}.png`, `${CDN}/players/p${spid % 1_000_000}.png`];
}

export function PlayerFace({ spid, name, size = 40, className = "" }: { spid: number; name?: string | null; size?: number; className?: string }) {
  const [step, setStep] = useState(0);
  const list = sources(spid);
  const style = { width: size, height: size };

  if (step >= list.length) {
    return (
      <span aria-hidden="true" style={style} className={`inline-flex shrink-0 items-end justify-center overflow-hidden rounded-full bg-raised text-faint ${className}`}>
        <svg viewBox="0 0 24 24" className="h-[78%] w-[78%]" fill="currentColor">
          <circle cx="12" cy="9" r="4.5" />
          <path d="M3.5 24c.6-5 4.1-8 8.5-8s7.9 3 8.5 8Z" />
        </svg>
      </span>
    );
  }

  return (
    // 외부 CDN 이미지라 next/image 최적화 대신 그대로 불러온다.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={list[step]}
      alt={name ? `${name} 선수 이미지` : ""}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setStep(step + 1)}
      style={style}
      className={`shrink-0 rounded-full bg-raised object-cover object-top ${className}`}
    />
  );
}
