// 인벤 선수 페이지에서 급여를 읽는 순수 함수. 조금이라도 불확실하면 값을 내지 않는다.
import { MAX_SALARY } from "./salary-csv";

export type SalaryResult = { salary: number } | { error: string };

export function extractSalary(html: string, spid: number): SalaryResult {
  const code = html.match(/data-playercode="(\d+)"/);
  if (!code || Number(code[1]) !== spid) return { error: "선수 코드 불일치" };

  const matches = [...html.matchAll(/급여\s*<b class="pay" data-ori="(\d+)">\[(\d+)\]<\/b>/g)];
  if (matches.length === 0) return { error: "급여 표기를 찾지 못함" };
  if (matches.length > 1) return { error: `급여 표기가 ${matches.length}개` };

  const [, original, shown] = matches[0];
  if (original !== shown) return { error: `기본값과 표시값이 다름 (${original}, ${shown})` };

  const salary = Number(original);
  if (salary < 1 || salary > MAX_SALARY) return { error: `급여 범위 밖 (${salary})` };
  return { salary };
}

/** robots.txt의 "User-agent: *" 규칙으로 경로 허용 여부를 판단한다. */
export function isPathAllowed(robots: string, path: string): boolean {
  let applies = false;
  let readingAgents = false;

  for (const rawLine of robots.split(/\r?\n/)) {
    const line = rawLine.split("#")[0].trim();
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (field === "user-agent") {
      // 연속된 User-agent 줄은 하나의 그룹이다.
      applies = readingAgents ? applies || value === "*" : value === "*";
      readingAgents = true;
    } else {
      readingAgents = false;
      if (field === "disallow" && applies && value !== "" && path.startsWith(value)) return false;
    }
  }
  return true;
}
