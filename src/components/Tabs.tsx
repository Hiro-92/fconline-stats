"use client";

import { useState, type ReactNode } from "react";

export function Tabs({ tabs, initial = 0 }: { tabs: { label: string; content: ReactNode }[]; initial?: number }) {
  const [active, setActive] = useState(initial);

  return (
    <div>
      <div role="tablist" className="scroll-row mb-3 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
        {tabs.map((tab, index) => (
          <button
            key={tab.label}
            type="button"
            role="tab"
            aria-selected={active === index}
            onClick={() => setActive(index)}
            className={`-mb-px shrink-0 border-b-2 px-3.5 py-2 text-sm font-semibold transition-colors ${
              active === index ? "border-brand-ink text-fg" : "border-transparent text-muted hover:text-fg"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">{tabs[active].content}</div>
    </div>
  );
}
