import { describe, expect, it } from "vitest";
import { extractSalary, isPathAllowed } from "./inven-salary";
import { parseSalaryCsv, pendingSpids, setSalary } from "./salary-csv";

// 실제 페이지 구조를 줄인 것
const page = (code: number, pay: string) => `
  <button class="btn addFav" name="addFav" data-playercode="${code}" data-playershortname="X"></button>
  <ul class="fifa4 state clearfix">
    <li>1998.07.22[28세]</li>
    <li>급여 ${pay}</li>
  </ul>
  <select><option value="salary" selected>급여</option></select>`;

describe("extractSalary", () => {
  it("요청한 선수의 급여를 읽는다", () => {
    expect(extractSalary(page(863239231, '<b class="pay" data-ori="26">[26]</b>'), 863239231)).toEqual({ salary: 26 });
  });

  it("다른 선수 페이지면 거부한다", () => {
    expect(extractSalary(page(100190042, '<b class="pay" data-ori="33">[33]</b>'), 863239231)).toEqual({ error: "선수 코드 불일치" });
  });

  it("선수 코드가 없으면 거부한다", () => {
    expect(extractSalary('<li>급여 <b class="pay" data-ori="26">[26]</b></li>', 1)).toEqual({ error: "선수 코드 불일치" });
  });

  it("급여 표기가 없으면 거부한다", () => {
    expect(extractSalary(page(1, "없음"), 1)).toEqual({ error: "급여 표기를 찾지 못함" });
  });

  it("급여 표기가 여럿이면 어느 값인지 알 수 없어 거부한다", () => {
    const html = page(1, '<b class="pay" data-ori="26">[26]</b>') + '<li>급여 <b class="pay" data-ori="30">[30]</b></li>';
    expect(extractSalary(html, 1)).toEqual({ error: "급여 표기가 2개" });
  });

  it("data-ori와 표시값이 다르면 강화 등이 반영된 것일 수 있어 거부한다", () => {
    expect(extractSalary(page(1, '<b class="pay" data-ori="26">[28]</b>'), 1)).toEqual({ error: "기본값과 표시값이 다름 (26, 28)" });
  });

  it("범위를 벗어난 값은 거부한다", () => {
    expect(extractSalary(page(1, '<b class="pay" data-ori="0">[0]</b>'), 1)).toEqual({ error: "급여 범위 밖 (0)" });
    expect(extractSalary(page(1, '<b class="pay" data-ori="999">[999]</b>'), 1)).toEqual({ error: "급여 범위 밖 (999)" });
  });
});

describe("isPathAllowed", () => {
  const robots = "User-agent: Mediapartners-Google\nDisallow:\n\nUser-agent: Wget\nDisallow: /\n\nUser-agent: *\nDisallow: /dataninfo/rate/\n\nSitemap: https://x/sitemap.xml\n";

  it("모든 크롤러 대상 규칙을 적용한다", () => {
    expect(isPathAllowed(robots, "/dataninfo/player/")).toBe(true);
    expect(isPathAllowed(robots, "/dataninfo/rate/")).toBe(false);
    expect(isPathAllowed(robots, "/dataninfo/rate/?code=1")).toBe(false);
  });

  it("다른 에이전트의 규칙은 적용하지 않는다", () => {
    expect(isPathAllowed("User-agent: Wget\nDisallow: /\n", "/dataninfo/player/")).toBe(true);
  });

  it("규칙이 바뀌어 경로가 막히면 거부한다", () => {
    expect(isPathAllowed("User-agent: *\nDisallow: /dataninfo/\n", "/dataninfo/player/")).toBe(false);
    expect(isPathAllowed("User-agent: *\nDisallow: /\n", "/dataninfo/player/")).toBe(false);
  });

  it("빈 Disallow는 전체 허용이다", () => {
    expect(isPathAllowed("User-agent: *\nDisallow:\n", "/dataninfo/player/")).toBe(true);
  });
});

describe("CSV 갱신", () => {
  const csv = '﻿spid,name,season,appearances,avg_rating,salary\r\n1,"A, B","S",3,7.00,\r\n2,"C","S",2,6.00,15\r\n3,"D","S",1,6.00,\r\n';

  it("급여가 빈 선수만 고른다", () => {
    expect(pendingSpids(csv)).toEqual([1, 3]);
  });

  it("해당 선수의 급여만 채우고 다른 행은 그대로 둔다", () => {
    const next = setSalary(csv, 3, 20);
    expect(parseSalaryCsv(next).rows).toEqual([{ spid: 2, salary: 15 }, { spid: 3, salary: 20 }]);
    expect(next.startsWith("﻿")).toBe(true);
    expect(next).toContain('1,"A, B","S",3,7.00,\r\n');
  });

  it("이미 있는 값은 덮어쓰지 않는다", () => {
    expect(setSalary(csv, 2, 99)).toBe(csv);
  });
});
