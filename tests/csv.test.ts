import { describe, it, expect } from "vitest";
import { toCsv, isFormulaInjection } from "@/lib/csv";

describe("toCsv — F6 formula-injection neutralisation on export", () => {
  it("prefixes a leading = + - @ with a quote and quotes the cell", () => {
    const csv = toCsv(["Name"], [["=HYPERLINK(\"http://evil\")"]]);
    // Header line + one data line.
    const dataLine = csv.split("\r\n")[1];
    // Quoted, formula neutralised with a leading ', embedded quotes doubled.
    expect(dataLine).toBe('"\'=HYPERLINK(""http://evil"")"');
    expect(dataLine.startsWith('"\'=')).toBe(true);
  });

  it("neutralises each of = + - @ and tab/CR triggers", () => {
    for (const bad of ["=1", "+1", "-1", "@x", "\tx", "\rx"]) {
      const line = toCsv(["c"], [[bad]]).split("\r\n")[1];
      expect(line.startsWith('"\'')).toBe(true);
    }
  });

  it("leaves an ordinary value untouched (no needless quoting)", () => {
    expect(toCsv(["c"], [["Jane Doe"]]).split("\r\n")[1]).toBe("Jane Doe");
  });

  it("still quotes (without a formula prefix) values with commas/quotes/newlines", () => {
    expect(toCsv(["c"], [["a,b"]]).split("\r\n")[1]).toBe('"a,b"');
  });

  it("isFormulaInjection detects the trigger set", () => {
    expect(isFormulaInjection("=x")).toBe(true);
    expect(isFormulaInjection("+x")).toBe(true);
    expect(isFormulaInjection("-x")).toBe(true);
    expect(isFormulaInjection("@x")).toBe(true);
    expect(isFormulaInjection("normal")).toBe(false);
    expect(isFormulaInjection("")).toBe(false);
    expect(isFormulaInjection(null)).toBe(false);
    expect(isFormulaInjection(42)).toBe(false);
  });
});
