// 포메이션 도식. "4-2-3-1" 같은 문자열을 수비부터 공격까지 줄로 나눠 점으로 그린다(위쪽이 공격 방향).
// 자리 이름까지는 알 수 없어 줄별 인원만 보여 준다.
export function FormationMap({ formation, width = 44, className = "" }: { formation: string; width?: number; className?: string }) {
  const lines = formation.split("-").map(Number).filter((count) => Number.isInteger(count) && count > 0);
  if (lines.length === 0) return null;
  const height = Math.round(width * 1.3);
  // 수비 줄은 아래(y=92), 최전방은 위(y=24)에 둔다. 골키퍼는 y=112.
  const defense = 92;
  const attack = 24;
  const step = lines.length > 1 ? (defense - attack) / (lines.length - 1) : 0;

  return (
    <svg viewBox="0 0 100 130" width={width} height={height} role="img" aria-label={`${formation} 포메이션 도식`} className={`shrink-0 ${className}`}>
      <rect x="2" y="2" width="96" height="126" rx="8" className="fill-turf" />
      <g className="stroke-white/25" fill="none" strokeWidth="2">
        <rect x="8" y="8" width="84" height="114" rx="3" />
        <line x1="8" y1="65" x2="92" y2="65" />
        <circle cx="50" cy="65" r="11" />
        <rect x="30" y="8" width="40" height="15" />
        <rect x="30" y="107" width="40" height="15" />
      </g>
      <circle cx="50" cy="112" r="5.5" className="fill-white/60" />
      {lines.map((count, lineIndex) => {
        const y = defense - step * lineIndex;
        return Array.from({ length: count }, (_, i) => (
          <circle key={`${lineIndex}-${i}`} cx={(100 / (count + 1)) * (i + 1)} cy={y} r="6" className="fill-brand" />
        ));
      })}
    </svg>
  );
}
