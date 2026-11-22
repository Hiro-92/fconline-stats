// 인벤 선수·팀컬러 페이지를 읽는 순수 함수. 페이지 구조가 달라져 불확실하면 값을 내지 않는다.

export interface PlayerPage {
  spid: number;
  salary: number;
  /** spPosition 코드 */
  mainPosition: number;
  mainOvr: number;
  nation: string | null;
  skillMoves: number | null;
  leftFoot: number | null;
  rightFoot: number | null;
  heightCm: number | null;
  weightKg: number | null;
  /** 특성 이름. 앞뒤의 쉼표와 공백을 뗀 값이다. */
  traits: string[];
  /** 특성 이름 → 게임 안 설명(툴팁). '(AI)'로 시작하면 AI 움직임 특성이다. */
  traitDescriptions: Record<string, string>;
  /** spPosition → 강화 전 그 자리의 OVR */
  positionOvr: Record<number, number>;
  /** 인벤 능력치 키 → 값 */
  abilities: Record<string, number>;
  clubs: { club: string; fromYear: number; toYear: number | null; isLoan: boolean }[];
  prices: { grade: number; price: number; date: string }[];
}

export type PlayerPageResult = { page: PlayerPage } | { error: string };

function stripScripts(html: string): string {
  return html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "");
}

/** 특성 이름의 앞뒤 쉼표와 공백을 뗀다. */
export function cleanTraitName(raw: string): string {
  return raw.replace(/^[\s,]+|[\s,]+$/g, "");
}

/**
 * 예전에 저장한 특성 목록을 정리한다. 쉼표를 떼고, 잘린 이름(예: "플레이 메")은 아는 이름 중
 * 그 글자로 시작하는 것이 하나뿐일 때만 그 이름으로 고친다. 고칠 수 없거나 빈 값은 버린다.
 */
export function normalizeTraits(list: unknown[], known: Set<string>): string[] {
  const out: string[] = [];
  for (const item of list) {
    const name = cleanTraitName(String(item));
    if (!name) continue;
    let fixed: string | null = known.has(name) ? name : null;
    if (!fixed) {
      const matches = [...known].filter((candidate) => candidate.startsWith(name));
      if (matches.length === 1) fixed = matches[0];
    }
    if (fixed && !out.includes(fixed)) out.push(fixed);
  }
  return out;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function toInt(value: string | undefined): number | null {
  if (value === undefined || value === "") return null;
  const parsed = Number(value.replace(/,/g, ""));
  return Number.isInteger(parsed) ? parsed : null;
}

/** "4억 4,100만", "162만", "1조 2억" 같은 시세 표기를 BP로 바꾼다. 해석할 수 없으면 null이다. */
export function parsePrice(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const units: Record<string, number> = { 조: 1e12, 억: 1e8, 만: 1e4 };
  let total = 0;
  let consumed = "";
  for (const match of trimmed.matchAll(/([\d,]+(?:\.\d+)?)\s*(조|억|만)/g)) {
    total += Number(match[1].replace(/,/g, "")) * units[match[2]];
    consumed += match[0];
  }
  if (consumed.replace(/\s/g, "") !== trimmed.replace(/\s/g, "") || total <= 0) return null;
  return Math.round(total);
}

/**
 * 인벤 그라운드 표기의 자리별 OVR을 spPosition별로 펼친다. 인벤은 비슷한 자리를 한 값으로 보여 준다.
 * 왼쪽 윙 칸은 표기 LW, 제목 LF이고 오른쪽도 마찬가지라 두 자리에 같은 값을 쓴다.
 */
const POSITION_GROUPS: Record<string, number[]> = {
  gk: [0], sw: [1], rwb: [2], rb: [3], cb: [4, 5, 6], lb: [7], lwb: [8],
  cdm: [9, 10, 11], rm: [12], cm: [13, 14, 15], lm: [16], cam: [17, 18, 19],
  rw: [20, 23], cf: [21], lw: [22, 27], st: [24, 25, 26],
};

function parsePositionOvr(body: string): Record<number, number> {
  const field = body.match(/class="fifa4 field">([\s\S]*?)<\/div>/)?.[1] ?? "";
  const ovr: Record<number, number> = {};
  for (const match of field.matchAll(/data-position="([a-z]+)" data-ori="(\d+)"/g)) {
    for (const position of POSITION_GROUPS[match[1]] ?? []) ovr[position] = Number(match[2]);
  }
  return ovr;
}

/** 인벤 포지션 코드는 API의 spPosition보다 1 크다. */
function invenPositionToSp(code: number): number {
  return code - 1;
}

export function parsePlayerPage(html: string, spid: number): PlayerPageResult {
  const body = stripScripts(html);

  // 찜 버튼이 페이지 주인의 코드를 들고 있다. 같은 페이지에 다른 카드의 코드도 있어 이 버튼으로 확인한다.
  const owner = body.match(/name="addFav" data-playercode="(\d+)"/);
  if (!owner || Number(owner[1]) !== spid) return { error: "선수 코드 불일치" };

  const salaries = [...body.matchAll(/급여\s*<b class="pay" data-ori="(\d+)">\[(\d+)\]<\/b>/g)];
  if (salaries.length !== 1 || salaries[0][1] !== salaries[0][2]) return { error: "급여 표기를 확정하지 못함" };
  const salary = Number(salaries[0][1]);

  const main = body.match(/tooltip_position[\s\S]{0,200}?<span data-ori="(\d+)">\s*<span class="pos pos(\d+)"><\/span>/);
  if (!main) return { error: "주 포지션을 찾지 못함" };

  const abilities: Record<string, number> = {};
  for (const match of body.matchAll(/data-rel="([a-z]+)">\s*<p class="name">[^<]*<\/p>\s*<p class="value"[^>]*data-ori="(\d+)"/g)) {
    abilities[match[1]] = Number(match[2]);
  }
  if (Object.keys(abilities).length < 20) return { error: "능력치를 찾지 못함" };

  const positionOvr = parsePositionOvr(body);
  if (Object.keys(positionOvr).length < 20) return { error: "자리별 OVR을 찾지 못함" };

  const clubBlock = body.match(/class="fifa4 player_club clearfix">([\s\S]*?)<\/ul>/);
  const clubs: PlayerPage["clubs"] = [];
  for (const match of (clubBlock?.[1] ?? "").matchAll(/<li[^>]*>\s*<span>(\d{4})?~(\d{4})?<\/span>\s*([^<]+?)\s*<\/li>/g)) {
    const rawName = match[3];
    clubs.push({
      club: rawName.replace(/\(임대\)$/, "").trim(),
      fromYear: Number(match[1] ?? 0),
      toYear: match[2] ? Number(match[2]) : null,
      isLoan: rawName.endsWith("(임대)"),
    });
  }

  const priceTag = body.match(/<div class="price">\s*<p class="left"([^>]*)>/);
  const dateTag = body.match(/<p class="right"([^>]*data-date-1[^>]*)>/);
  const prices: PlayerPage["prices"] = [];
  if (priceTag && dateTag) {
    for (const match of priceTag[1].matchAll(/data-price-(\d+)='([^']*)'/g)) {
      const price = parsePrice(match[2]);
      const date = dateTag[1].match(new RegExp(`data-date-${match[1]}='(\\d{4})\\.(\\d{2})\\.(\\d{2})`));
      if (price !== null && date) prices.push({ grade: Number(match[1]), price, date: `${date[1]}-${date[2]}-${date[3]}` });
    }
  }

  const traitBlock = body.match(/<p class="fifa4 prop">([\s\S]*?)<\/p>/);
  // 페이지는 "커맨더", ", 패스 마스터"처럼 두 번째부터 앞에 쉼표를 붙여 보여 준다. 이름만 남긴다.
  const traits: string[] = [];
  const traitDescriptions: Record<string, string> = {};
  for (const match of (traitBlock?.[1] ?? "").matchAll(/<span title="([^"]*)">([^<]+)<\/span>/g)) {
    const name = cleanTraitName(match[2]);
    if (!name) continue;
    traits.push(name);
    const description = decodeEntities(match[1]).trim();
    if (description) traitDescriptions[name] = description;
  }
  const body1 = body.match(/(\d{2,3})cm &#47; (\d{2,3})kg/);

  return {
    page: {
      spid,
      salary,
      mainPosition: invenPositionToSp(Number(main[2])),
      mainOvr: Number(main[1]),
      nation: body.match(/<li class="nation"><span class="ellipsis" title="([^"]+)"/)?.[1] ?? null,
      skillMoves: toInt(body.match(/class="star_area clearfix" data-ori="(\d+)"/)?.[1]),
      leftFoot: toInt(body.match(/class="foot left[^"]*">(\d)<\/p>/)?.[1]),
      rightFoot: toInt(body.match(/class="foot right[^"]*">(\d)<\/p>/)?.[1]),
      heightCm: toInt(body1?.[1]),
      weightKg: toInt(body1?.[2]),
      traits,
      traitDescriptions,
      positionOvr,
      abilities,
      clubs,
      prices,
    },
  };
}

export interface TeamColorRow {
  /** 코드에서 단계를 뺀 값. 4008204 → 40082 */
  id: number;
  name: string;
  type: number;
  level: number;
  effects: string[];
  code: number;
}

/** 팀컬러 목록 페이지의 행. 코드의 끝 두 자리가 단계다. */
export function parseTeamColorList(html: string): TeamColorRow[] {
  const body = stripScripts(html);
  const rows: TeamColorRow[] = [];
  const pattern = /<tr data-code="(\d+)" data-tcolor2type="(\d+)" data-tcolor2level="(\d+)">([\s\S]*?)<\/tr>/g;
  for (const match of body.matchAll(pattern)) {
    const name = match[4].match(/class="name">\s*\[\d단계\]\s*([^<]+?)\s*<\/a>/)?.[1];
    if (!name) continue;
    const code = Number(match[1]);
    const effects = [...match[4].matchAll(/<p>([^<]+)<\/p>/g)].map((effect) => effect[1].trim());
    rows.push({ id: Math.floor(code / 100), name, type: Number(match[2]), level: Number(match[3]), effects, code });
  }
  return rows;
}

/** 팀컬러 상세 페이지의 단계별 필요 인원. 단계 번호 → 인원. */
export function parseTeamColorCounts(html: string): Record<number, number> {
  const body = stripScripts(html);
  const box = body.match(/<ul class="tcolor_box fifa4">([\s\S]*?)<\/ul>/)?.[1] ?? "";
  const counts: Record<number, number> = {};
  for (const match of box.matchAll(/<p class="tcolor_title">(\d)단계<\/p>[\s\S]*?<div class="fifa4 count">\s*(\d+)명/g)) {
    counts[Number(match[1])] = Number(match[2]);
  }
  return counts;
}

/** 강화 단계별 능력치 상승. 인벤 선수 상세의 강화 선택지(+1~+13) 값이다. 인덱스가 강화 단계이고 0단계는 상승이 없다. */
const GRADE_BONUS = [0, 0, 1, 2, 4, 6, 8, 11, 15, 17, 19, 21, 24, 27];

export function gradeBonus(grade: number): number | null {
  return GRADE_BONUS.at(grade) ?? null;
}
