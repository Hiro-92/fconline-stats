// 급여 입력용 CSV. 열 순서: spid, name, season, appearances, avg_rating, salary
// 이름에 쉼표가 있어도 되도록 첫 열과 마지막 열만 읽는다.

export interface SalaryRow {
  spid: number;
  salary: number;
}

export interface SalaryTemplateRow {
  spid: number;
  name: string | null;
  season: string | null;
  appearances: number;
  avgRating: number;
  salary: number | null;
}

export const MAX_SALARY = 100;
const HEADER = "spid,name,season,appearances,avg_rating,salary";

export function parseSalaryCsv(text: string): { rows: SalaryRow[]; errors: string[] } {
  const rows: SalaryRow[] = [];
  const errors: string[] = [];
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);

  lines.forEach((line, index) => {
    if (index === 0 || line.trim() === "") return;
    const cells = line.split(",");
    const spid = Number(cells[0]);
    const rawSalary = cells[cells.length - 1].trim();
    if (rawSalary === "") return; // 아직 입력하지 않은 행
    const salary = Number(rawSalary);
    if (!Number.isInteger(spid) || spid <= 0) {
      errors.push(`${index + 1}행: spid가 잘못됨 (${cells[0]})`);
    } else if (!Number.isInteger(salary) || salary < 1 || salary > MAX_SALARY) {
      errors.push(`${index + 1}행: 급여는 1~${MAX_SALARY} 정수여야 함 (${rawSalary})`);
    } else {
      rows.push({ spid, salary });
    }
  });
  return { rows, errors };
}

/** 급여가 아직 비어 있는 선수의 spid를 파일 순서대로 반환한다. */
export function pendingSpids(text: string): number[] {
  return text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .slice(1)
    .filter((line) => line.trim() !== "" && line.endsWith(","))
    .map((line) => Number(line.split(",")[0]));
}

/** 해당 선수의 빈 급여만 채운다. 이미 값이 있으면 그대로 둔다. */
export function setSalary(text: string, spid: number, salary: number): string {
  return text
    .split("\r\n")
    .map((line) => (line.startsWith(`${spid},`) && line.endsWith(",") ? `${line}${salary}` : line))
    .join("\r\n");
}

function csvText(value: string | null): string {
  const text = (value ?? "").replace(/"/g, '""');
  return `"${text}"`;
}

/** Excel에서 한글이 깨지지 않도록 BOM을 붙인다. */
export function buildSalaryCsv(rows: SalaryTemplateRow[]): string {
  const body = rows.map((row) =>
    [row.spid, csvText(row.name), csvText(row.season), row.appearances, row.avgRating.toFixed(2), row.salary ?? ""].join(","),
  );
  return `﻿${[HEADER, ...body].join("\r\n")}\r\n`;
}
