// 강화 단계 색. 게임 안의 등급 색 관례(동 2~4 · 은 5~7 · 금 8~10 · 백금 11~13)를 따른다. 색만으로 구분하지 않도록 화면에는 항상 +숫자를 함께 쓴다.
export type Tier = "base" | "bronze" | "silver" | "gold" | "platinum";

function tierOf(grade: number): Tier {
  if (grade >= 11) return "platinum";
  if (grade >= 8) return "gold";
  if (grade >= 5) return "silver";
  if (grade >= 2) return "bronze";
  return "base";
}

/** 선택된 칸: 등급 색으로 채운다. */
const FILL: Record<Tier, string> = {
  base: "bg-draw-fill text-white",
  bronze: "bg-bronze text-on-brand",
  silver: "bg-silver text-on-brand",
  gold: "bg-gold text-on-brand",
  platinum: "bg-platinum text-on-brand",
};

/** 선택되지 않은 칸: 글자만 등급 색이다. */
const TEXT: Record<Tier, string> = {
  base: "text-faint",
  bronze: "text-bronze",
  silver: "text-silver",
  gold: "text-gold",
  platinum: "text-platinum",
};

const RING: Record<Tier, string> = {
  base: "ring-draw",
  bronze: "ring-bronze",
  silver: "ring-silver",
  gold: "ring-gold",
  platinum: "ring-platinum",
};

export const gradeFill = (grade: number) => FILL[tierOf(grade)];
export const gradeText = (grade: number) => TEXT[tierOf(grade)];
export const gradeRing = (grade: number) => RING[tierOf(grade)];

/** 등급 단계(티어)를 강화 색과 같은 이름으로 칠할 때 쓴다. */
export const toneFill = (tier: Tier) => FILL[tier];
export const toneText = (tier: Tier) => TEXT[tier];
