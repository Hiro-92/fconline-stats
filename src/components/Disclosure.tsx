"use client";
// 핵심만 먼저 보여 주고 나머지는 사용자가 원할 때 펼치는 부품들.
// 데이터는 이미 서버에서 받아 둔 것을 숨겼다 보여 줄 뿐이라, 펼쳐도 DB나 넥슨 API를 다시 부르지 않는다.
import { useState, type ReactNode } from "react";

function MoreButton({ hidden, open, onClick, unit }: { hidden: number; open: boolean; onClick: () => void; unit: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold text-muted transition-colors hover:bg-raised hover:text-fg"
    >
      {open ? "접기" : `더보기 (${hidden}${unit} 더)`}
      <svg aria-hidden="true" viewBox="0 0 16 16" className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} fill="none">
        <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** 표의 행. tbody 안에 두고, 처음에는 initial행만 보여 준다. */
export function MoreRows({ rows, initial = 5, colSpan, unit = "개" }: { rows: ReactNode[]; initial?: number; colSpan: number; unit?: string }) {
  const [open, setOpen] = useState(false);
  const hidden = rows.length - initial;
  return (
    <>
      {open || hidden <= 0 ? rows : rows.slice(0, initial)}
      {hidden > 0 && (
        <tr>
          <td colSpan={colSpan} className="!border-t-0 !px-0 pt-1">
            <MoreButton hidden={hidden} open={open} onClick={() => setOpen(!open)} unit={unit} />
          </td>
        </tr>
      )}
    </>
  );
}

/** 목록(ul)의 항목. 처음에는 initial개만 보여 준다. */
export function MoreList({ items, initial = 3, className = "", unit = "개" }: { items: ReactNode[]; initial?: number; className?: string; unit?: string }) {
  const [open, setOpen] = useState(false);
  const hidden = items.length - initial;
  return (
    <div>
      <ul className={className}>{open || hidden <= 0 ? items : items.slice(0, initial)}</ul>
      {hidden > 0 && (
        <div className="mt-1.5">
          <MoreButton hidden={hidden} open={open} onClick={() => setOpen(!open)} unit={unit} />
        </div>
      )}
    </div>
  );
}

/** 덜 중요한 패널 묶음. 처음에는 버튼 하나만 보이고, 누르면 아래에 패널들이 그대로 펼쳐진다. */
export function Reveal({ label, count, children }: { label: string; count?: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong text-sm font-semibold text-muted transition-colors hover:border-solid hover:bg-surface hover:text-fg"
      >
        {open ? "접기" : count ? `${label} (${count}개)` : label}
        <svg aria-hidden="true" viewBox="0 0 16 16" className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} fill="none">
          <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && children}
    </div>
  );
}
