// 인벤 능력치 키와 한국어 이름. DB 코드에 의존하지 않아 화면과 순수 로직 양쪽에서 쓴다.

export interface AbilityGroup {
  key: string;
  label: string;
  items: { key: string; label: string }[];
}

/** 인게임 표기 순서를 따른 능력치 묶음 */
export const ABILITY_GROUPS: AbilityGroup[] = [
  { key: "pace", label: "속력", items: [{ key: "sprintspeed", label: "속력" }, { key: "acceleration", label: "가속력" }] },
  {
    key: "shooting", label: "슛", items: [
      { key: "finishing", label: "골 결정력" }, { key: "shotpower", label: "슛 파워" }, { key: "longshots", label: "중거리 슛" },
      { key: "positioning", label: "위치 선정" }, { key: "volleys", label: "발리슛" }, { key: "penalties", label: "페널티 킥" },
    ],
  },
  {
    key: "passing", label: "패스", items: [
      { key: "shortpassing", label: "짧은 패스" }, { key: "vision", label: "시야" }, { key: "crossing", label: "크로스" },
      { key: "longpassing", label: "긴 패스" }, { key: "freekickaccuracy", label: "프리킥" }, { key: "curve", label: "커브" },
    ],
  },
  {
    key: "dribbling", label: "드리블", items: [
      { key: "dribbling", label: "드리블" }, { key: "ballcontrol", label: "볼 컨트롤" }, { key: "agility", label: "민첩성" },
      { key: "balance", label: "밸런스" }, { key: "reactions", label: "반응 속도" },
    ],
  },
  {
    key: "defending", label: "수비", items: [
      { key: "marking", label: "대인 수비" }, { key: "standingtackle", label: "태클" }, { key: "interceptions", label: "가로채기" },
      { key: "headingaccuracy", label: "헤더" }, { key: "slidingtackle", label: "슬라이딩 태클" },
    ],
  },
  {
    key: "physical", label: "피지컬", items: [
      { key: "strength", label: "몸싸움" }, { key: "stamina", label: "스태미너" }, { key: "aggression", label: "적극성" },
      { key: "jumping", label: "점프" }, { key: "composure", label: "침착성" },
    ],
  },
  {
    key: "goalkeeping", label: "골키퍼", items: [
      { key: "gkdiving", label: "GK 다이빙" }, { key: "gkhandling", label: "GK 핸들링" }, { key: "gkkicking", label: "GK 킥" },
      { key: "gkreflexes", label: "GK 반응속도" }, { key: "gkpositioning", label: "GK 위치 선정" },
    ],
  },
];
