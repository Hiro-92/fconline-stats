import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { splitSql } from "./sql-split";

describe("splitSql", () => {
  it("세미콜론으로 나누고 주석과 빈 줄을 건너뛴다", () => {
    expect(splitSql("-- 설명\n\nSELECT 1;\nSELECT\n  2;\n")).toEqual(["SELECT 1", "SELECT\n  2"]);
  });

  it("DELIMITER 블록 내부의 세미콜론에서는 나누지 않는다", () => {
    const sql = "DROP TRIGGER IF EXISTS t;\nDELIMITER //\nCREATE TRIGGER t\nBEGIN\n  SET @a = 1;\nEND//\nDELIMITER ;\nSELECT 1;";
    expect(splitSql(sql)).toEqual([
      "DROP TRIGGER IF EXISTS t",
      "CREATE TRIGGER t\nBEGIN\n  SET @a = 1;\nEND",
      "SELECT 1",
    ]);
  });

  it("실제 SQL 파일의 문장 수가 맞다", () => {
    const count = (file: string) => splitSql(readFileSync(`sql/${file}`, "utf8")).length;
    expect(count("schema.sql")).toBe(26);
    expect(count("triggers.sql")).toBe(6);
    expect(count("procedures.sql")).toBe(31);
  });
});
