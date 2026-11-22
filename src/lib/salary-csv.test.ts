import { describe, expect, it } from "vitest";
import { buildSalaryCsv, parseSalaryCsv } from "./salary-csv";

describe("parseSalaryCsv", () => {
  it("입력한 행만 읽고 빈 급여는 건너뛴다", () => {
    const csv = "﻿spid,name,season,appearances,avg_rating,salary\r\n1,\"손흥민\",\"UC\",10,7.50,20\r\n2,\"메시\",\"UC\",9,8.00,\r\n";
    expect(parseSalaryCsv(csv)).toEqual({ rows: [{ spid: 1, salary: 20 }], errors: [] });
  });

  it("이름에 쉼표가 있어도 읽는다", () => {
    expect(parseSalaryCsv('h\n1,"A, B","S",1,7.00,15').rows).toEqual([{ spid: 1, salary: 15 }]);
  });

  it.each([["0"], ["101"], ["12.5"], ["abc"]])("범위를 벗어난 급여 %s는 오류로 보고한다", (salary) => {
    const { rows, errors } = parseSalaryCsv(`h\n1,"A","S",1,7.00,${salary}`);
    expect(rows).toEqual([]);
    expect(errors[0]).toContain("2행");
  });

  it("잘못된 spid는 오류로 보고한다", () => {
    expect(parseSalaryCsv('h\nx,"A","S",1,7.00,10').errors[0]).toContain("spid");
  });
});

describe("buildSalaryCsv", () => {
  it("BOM을 붙이고 다시 읽을 수 있으며 기존 급여를 유지한다", () => {
    const csv = buildSalaryCsv([
      { spid: 1, name: 'A"B', season: null, appearances: 3, avgRating: 7.123, salary: 12 },
      { spid: 2, name: "C", season: "UC", appearances: 1, avgRating: 6, salary: null },
    ]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('1,"A""B","",3,7.12,12');
    expect(parseSalaryCsv(csv).rows).toEqual([{ spid: 1, salary: 12 }]);
  });
});
