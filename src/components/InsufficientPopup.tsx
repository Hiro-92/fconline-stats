"use client";
// 분석에 필요한 경기 수가 모자랄 때 한 번 띄우는 팝업. 닫으면 화면에 남은 안내(무엇이 몇 경기 모자란지)를 그대로 볼 수 있다.
import { useEffect, useRef, useState } from "react";

export const INSUFFICIENT_MESSAGE = "분석을 위한 필요 경기 수를 만족하지 못했습니다.";

interface Props {
  show: boolean;
  /** 무엇이 얼마나 모자란지. 예: "승패 비교: 승 2 · 패 4 (각 5경기 필요)" */
  details?: string[];
}

export function InsufficientPopup({ show, details = [] }: Props) {
  const [open, setOpen] = useState(show);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    button.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 p-4" onClick={() => setOpen(false)}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="insufficient-title"
        className="w-full max-w-sm rounded-xl border border-line-strong bg-surface p-5 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <p id="insufficient-title" className="text-[15px] font-semibold leading-6 text-fg">{INSUFFICIENT_MESSAGE}</p>
        {details.length > 0 && (
          <ul className="well mt-3 space-y-1 px-3 py-2.5 text-sm text-fg-2">
            {details.map((detail) => <li key={detail}>· {detail}</li>)}
          </ul>
        )}
        <p className="mt-3 text-xs text-faint">경기가 더 쌓이면 자동으로 분석이 나타납니다. 나머지 항목은 그대로 볼 수 있습니다.</p>
        <div className="mt-4 text-right">
          <button ref={button} type="button" onClick={() => setOpen(false)} className="btn btn-primary px-5">
            확인
          </button>
        </div>
      </div>
    </div>
  );
}
