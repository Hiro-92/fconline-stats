"use client";
// 레이아웃까지 그리지 못하는 오류. 이때는 전역 스타일이 없을 수 있어 최소한의 인라인 스타일만 쓴다.
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="ko">
      <body style={{ background: "#0b1019", color: "#e7ecf3", fontFamily: "\"Malgun Gothic\", sans-serif", textAlign: "center", paddingTop: 96 }}>
        <h1 style={{ fontSize: 20, fontWeight: 700 }}>오류가 발생했습니다.</h1>
        <button onClick={reset} style={{ marginTop: 16, padding: "8px 16px", borderRadius: 8, background: "#f5d34b", color: "#1a1505", fontWeight: 600, border: 0 }}>
          다시 시도
        </button>
      </body>
    </html>
  );
}