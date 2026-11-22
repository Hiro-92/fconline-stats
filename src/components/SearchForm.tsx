"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function SearchForm() {
  const router = useRouter();
  const [nickname, setNickname] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = nickname.trim();
    if (value) router.push(`/users/${encodeURIComponent(value)}`);
  }

  return (
    <form onSubmit={submit} role="search" className="flex gap-2">
      <div className="relative flex-1 md:w-56 md:flex-none">
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint">
          <circle cx="9" cy="9" r="5.5" stroke="currentColor" strokeWidth="1.75" />
          <path d="m13 13 3.5 3.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
        </svg>
        <input
          value={nickname}
          onChange={(event) => setNickname(event.target.value)}
          maxLength={32}
          placeholder="구단주 닉네임"
          aria-label="구단주 닉네임"
          className="input w-full pl-8"
        />
      </div>
      <button type="submit" className="btn btn-secondary">
        검색
      </button>
    </form>
  );
}
