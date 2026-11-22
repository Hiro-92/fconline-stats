/**
 * DELIMITER 구문이 있는 SQL 파일을 문장 단위로 나눈다.
 * 문장 끝은 "줄 끝의 구분자"로 판단하므로, 주석 줄이 구분자로 끝나면 안 된다.
 */
export function splitSql(source: string): string[] {
  const statements: string[] = [];
  let delimiter = ";";
  let buffer: string[] = [];

  for (const line of source.split(/\r?\n/)) {
    const trimmed = line.trim();
    const directive = trimmed.match(/^DELIMITER\s+(\S+)$/i);
    if (directive) {
      delimiter = directive[1];
      continue;
    }
    if (buffer.length === 0 && (trimmed === "" || trimmed.startsWith("--"))) continue;

    if (trimmed.endsWith(delimiter)) {
      const end = line.lastIndexOf(delimiter);
      buffer.push(line.slice(0, end));
      statements.push(buffer.join("\n").trim());
      buffer = [];
    } else {
      buffer.push(line);
    }
  }

  const rest = buffer.join("\n").trim();
  if (rest) statements.push(rest);
  return statements;
}
