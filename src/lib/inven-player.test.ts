import { describe, expect, it } from "vitest";
import { gradeBonus, normalizeTraits, parsePlayerPage, parsePrice, parseTeamColorCounts, parseTeamColorList } from "./inven-player";

describe("저장된 특성 정리", () => {
  const known = new Set(["플레이 메이커", "패스 마스터", "주발 선호", "테크니컬 드리블러"]);
  it("쉼표를 떼고 잘린 이름은 하나로 정해질 때만 고친다", () => {
    expect(normalizeTraits(["패스 마스터", ", 플레이 메", ",", "테크니컬 드리"], known)).toEqual(["패스 마스터", "플레이 메이커", "테크니컬 드리블러"]);
  });
  it("모르는 이름과 중복은 버린다", () => {
    expect(normalizeTraits(["주", "패스 마스터", ", 패스 마스터", "없는 특성"], new Set([...known, "주발 선호", "주력"]))).toEqual(["패스 마스터"]);
  });
});

const abilityItems = Array.from({ length: 22 }, (_, i) => `<li class="fifa4 clearfix" data-rel="a${String.fromCharCode(97 + i)}"> <p class="name">x</p> <p class="value" data-ori="${100 + i}" data-color="8">${100 + i}</p> </li>`).join("");

const page = `
<script>var ignored = '<li data-rel="zz">';</script>
<button class="btn addFav" name="addFav" data-playercode="863239231" data-playershortname="x" data-season="y"></button>
<div class="fifa4 info_area"><ul class="fifa4 tooltip_position clearfix"> <li> <span data-ori="119"> <span class="pos pos8"></span> <span class="score">119</span> </span> </li></ul>
<ul class="fifa4 state clearfix"><li>급여 <b class="pay" data-ori="26">[26]</b></li> <li>174cm &#47; 71kg &#47; 보통</li>
<li class="star_area clearfix" data-ori="3"><p class="foot left act">5</p> <p class="foot right">3</p></li>
<li class="nation"><span class="ellipsis" title="스페인">스페인</span></li></ul>
<div class="price"> <p class="left" data-price-1='162만' data-price-2='' data-price-9='4억 4,100만'>162만</p> <p class="right" data-date-1='2026.10.25 현재가' data-date-2='' data-date-9='2026.11.03 현재가'>x</p></div></div>
<p class="fifa4 prop"><span class="icon">특성</span> <span title="부상을 잘 당하지 않습니다.">강철몸</span> </p>
${abilityItems}
<div class="fifa4 field"> ${[["gk", 35], ["sw", 116], ["rwb", 119], ["rb", 119], ["cb", 116], ["lb", 119], ["lwb", 119], ["cdm", 117], ["rm", 116], ["cm", 115], ["lm", 116], ["cam", 114], ["lw", 112], ["cf", 113], ["rw", 114], ["st", 111]].map(([key, value]) => `<p class="item color02" title="X" data-position="${key}" data-ori="${value}">X<br>${value}</p>`).join(" ")} </div>
<div class="fifa4 player_club clearfix"> <p class="title">클럽 경력</p> <ul class="fifa4 list clearfix"> <li class="fifa4 clearfix"> <span>2026~</span> 레알 마드리드 </li> <li class="fifa4 clearfix"> <span>2019~2020</span> 헤타페 CF(임대) </li> </ul></div>
<div data-playercode="866239231" data-salary="30"></div>`;

describe("인벤 선수 페이지", () => {
  it("두 번째 특성부터 붙는 쉼표를 떼고 설명을 함께 읽는다", () => {
    const traitPage = page.replace(
      '<span title="부상을 잘 당하지 않습니다.">강철몸</span>',
      '<span title="부상을 잘 당하지 않습니다.">강철몸</span>\n\t<span title="(AI) 수비 라인을 깨고 침투합니다.">, 라인 브레이커</span>\n\t<span title="">, </span>',
    );
    const result = parsePlayerPage(traitPage, 863239231);
    if (!("page" in result)) throw new Error(result.error);
    expect(result.page.traits).toEqual(["강철몸", "라인 브레이커"]);
    expect(result.page.traitDescriptions["라인 브레이커"]).toBe("(AI) 수비 라인을 깨고 침투합니다.");
  });

  it("필요한 값을 모두 읽는다", () => {
    const result = parsePlayerPage(page, 863239231);
    expect("page" in result).toBe(true);
    if (!("page" in result)) return;
    expect(result.page).toMatchObject({ salary: 26, mainPosition: 7, mainOvr: 119, nation: "스페인", skillMoves: 3, leftFoot: 5, rightFoot: 3, heightCm: 174, weightKg: 71, traits: ["강철몸"] });
    expect(result.page.traitDescriptions).toEqual({ 강철몸: "부상을 잘 당하지 않습니다." });
    expect(result.page.abilities.aa).toBe(100);
    // 비슷한 자리는 같은 값으로 펼친다. RCB, CB, LCB와 RS, ST, LS, 양쪽 윙과 포워드.
    expect([4, 5, 6].map((position) => result.page.positionOvr[position])).toEqual([116, 116, 116]);
    expect([24, 25, 26].map((position) => result.page.positionOvr[position])).toEqual([111, 111, 111]);
    expect([22, 27, 20, 23].map((position) => result.page.positionOvr[position])).toEqual([112, 112, 114, 114]);
    expect(result.page.positionOvr[0]).toBe(35);
    expect(result.page.positionOvr[28]).toBeUndefined();
    expect(Object.keys(result.page.abilities)).toHaveLength(22);
    expect(result.page.clubs).toEqual([
      { club: "레알 마드리드", fromYear: 2026, toYear: null, isLoan: false },
      { club: "헤타페 CF", fromYear: 2019, toYear: 2020, isLoan: true },
    ]);
    expect(result.page.prices).toEqual([
      { grade: 1, price: 1620000, date: "2026-10-25" },
      { grade: 9, price: 441000000, date: "2026-11-03" },
    ]);
  });

  it("다른 카드의 페이지면 값을 내지 않는다", () => {
    expect(parsePlayerPage(page, 866239231)).toEqual({ error: "선수 코드 불일치" });
  });

  it("구조가 달라지면 값을 내지 않는다", () => {
    expect(parsePlayerPage(page.replace(/data-rel/g, "data-x"), 863239231)).toEqual({ error: "능력치를 찾지 못함" });
    expect(parsePlayerPage(page.replace(/tooltip_position/, "x"), 863239231)).toEqual({ error: "주 포지션을 찾지 못함" });
    expect(parsePlayerPage(page.replace(/class="fifa4 field"/, "x"), 863239231)).toEqual({ error: "자리별 OVR을 찾지 못함" });
    expect(parsePlayerPage(page.replace('data-ori="26">[26]', 'data-ori="26">[27]'), 863239231)).toEqual({ error: "급여 표기를 확정하지 못함" });
  });
});

describe("시세 표기", () => {
  it("한글 단위를 BP로 바꾼다", () => {
    expect(parsePrice("162만")).toBe(1620000);
    expect(parsePrice("4억 4,100만")).toBe(441000000);
    expect(parsePrice("12억 1,000만")).toBe(1210000000);
    expect(parsePrice("1조 2억")).toBe(1000200000000);
  });

  it("해석할 수 없으면 null이다", () => {
    expect(parsePrice("")).toBeNull();
    expect(parsePrice("시세 없음")).toBeNull();
    expect(parsePrice("162만 원")).toBeNull();
  });
});

describe("팀컬러 페이지", () => {
  it("목록에서 이름, 종류, 단계, 효과를 읽는다", () => {
    const html = `<tr data-code="4008204" data-tcolor2type="11" data-tcolor2level="4"> <td> <a href="./?code=4008204" class="name"> [4단계] 1. FC 우니온 베를린 </a></td> <td class="text_center"> <p>전체 능력치 +4</p> <p>크로스 +3</p> </td> </tr>`;
    expect(parseTeamColorList(html)).toEqual([{ id: 40082, name: "1. FC 우니온 베를린", type: 11, level: 4, effects: ["전체 능력치 +4", "크로스 +3"], code: 4008204 }]);
  });

  it("상세에서 단계별 필요 인원을 읽는다", () => {
    const html = `<ul class="tcolor_box fifa4"> <li class=""> <p class="tcolor_title">1단계</p> <div class="fifa4 count">3명 </div> </li> <li> <p class="tcolor_title">2단계</p> <div class="x"></div> <div class="fifa4 count">6명 </div></li> </ul>`;
    expect(parseTeamColorCounts(html)).toEqual({ 1: 3, 2: 6 });
  });
});

describe("강화 보너스", () => {
  it("인벤 선수 상세의 강화 선택지와 같고 범위 밖은 null이다", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(gradeBonus)).toEqual([0, 1, 2, 4, 6, 8, 11, 15, 17, 19, 21, 24, 27]);
    expect(gradeBonus(14)).toBeNull();
  });
});
