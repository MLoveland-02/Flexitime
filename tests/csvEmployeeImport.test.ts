import { describe, it, expect } from "vitest";
import { parseEmployeeCsv } from "@/domain/import/csvEmployeeImport";

const HEADER =
  "name,email,role,manager_email,contracted_hours_per_week,working_days," +
  "employment_start_date,annual_leave_entitlement_hours,core_hours_start,core_hours_end,leave_taken_dates";

const goodRow =
  "Jane Doe,jane@x.co.uk,employee,boss@x.co.uk,37,mon|tue|wed|thu|fri,2026-01-06,259,10:00,16:00,2026-02-10|2026-02-11";

const managerMap = new Map([["boss@x.co.uk", "mgr-id-1"]]);

describe("parseEmployeeCsv — happy path", () => {
  it("parses a valid row and resolves the manager", () => {
    const res = parseEmployeeCsv(`${HEADER}\n${goodRow}`, { managerEmailToId: managerMap });
    expect(res.fatal).toBeNull();
    expect(res.errors).toHaveLength(0);
    expect(res.valid).toHaveLength(1);
    const r = res.valid[0];
    expect(r).toMatchObject({
      name: "Jane Doe",
      email: "jane@x.co.uk",
      role: "employee",
      managerId: "mgr-id-1",
      contractedHoursPerWeek: 37,
      workingDays: ["mon", "tue", "wed", "thu", "fri"],
      employmentStartDate: "2026-01-06",
      annualLeaveEntitlementHours: 259,
      coreHoursStart: "10:00",
      coreHoursEnd: "16:00",
      leaveTakenDates: ["2026-02-10", "2026-02-11"],
    });
  });

  it("treats blank manager/core/leave as optional", () => {
    const row = "Sam,sam@x.co.uk,,,18.5,mon|wed,2026-03-01,120,,,";
    const res = parseEmployeeCsv(`${HEADER}\n${row}`, { managerEmailToId: managerMap });
    expect(res.errors).toHaveLength(0);
    expect(res.valid[0]).toMatchObject({
      managerEmail: null,
      managerId: null,
      coreHoursStart: null,
      coreHoursEnd: null,
      leaveTakenDates: [],
    });
  });
});

describe("parseEmployeeCsv — fatal file errors", () => {
  it("rejects a missing required column", () => {
    const res = parseEmployeeCsv("name,email\nJane,jane@x.co.uk");
    expect(res.fatal).toMatch(/Missing required column/);
    expect(res.valid).toHaveLength(0);
  });

  it("rejects a header with no data rows", () => {
    const res = parseEmployeeCsv(HEADER);
    expect(res.fatal).toMatch(/no data rows/);
  });

  it("rejects an empty file", () => {
    expect(parseEmployeeCsv("").fatal).toMatch(/empty/);
  });
});

describe("parseEmployeeCsv — per-row validation (reject, don't abort)", () => {
  it("collects errors per row and still returns the valid rows", () => {
    const rows = [
      goodRow, // valid
      "No Email,,employee,,37,mon|tue,2026-01-06,259,,,", // missing email
      "Bad Hours,bh@x.co.uk,employee,,-5,mon,2026-01-06,10,,,", // negative hours
      "Bad Day,bd@x.co.uk,employee,,37,mon|funday,2026-01-06,10,,,", // invalid weekday
      "Bad Date,bdt@x.co.uk,employee,,37,mon,2026-13-40,10,,,", // invalid date
    ].join("\n");
    const res = parseEmployeeCsv(`${HEADER}\n${rows}`, { managerEmailToId: managerMap });
    expect(res.valid).toHaveLength(1);
    expect(res.errors.map((e) => e.rowNumber)).toEqual([2, 3, 4, 5]);
    expect(res.errors[0].messages.join(" ")).toMatch(/email is required/);
    expect(res.errors[2].messages.join(" ")).toMatch(/working_days has invalid/);
  });

  it("rejects CSV-driven role escalation", () => {
    const row = "Esc,esc@x.co.uk,admin,,37,mon,2026-01-06,10,,,";
    const res = parseEmployeeCsv(`${HEADER}\n${row}`);
    expect(res.valid).toHaveLength(0);
    expect(res.errors[0].messages.join(" ")).toMatch(/cannot set manager\/admin/);
  });

  it("rejects an unresolvable manager_email", () => {
    const row = "Orphan,orphan@x.co.uk,employee,ghost@x.co.uk,37,mon,2026-01-06,10,,,";
    const res = parseEmployeeCsv(`${HEADER}\n${row}`, { managerEmailToId: managerMap });
    expect(res.errors[0].messages.join(" ")).toMatch(/does not match an existing employee/);
  });

  it("flags emails that already exist or repeat in the file", () => {
    const rows = [
      "Dup1,taken@x.co.uk,employee,,37,mon,2026-01-06,10,,,", // already exists
      "Dup2,twice@x.co.uk,employee,,37,mon,2026-01-06,10,,,",
      "Dup3,twice@x.co.uk,employee,,37,mon,2026-01-06,10,,,", // repeated in-file
    ].join("\n");
    const res = parseEmployeeCsv(`${HEADER}\n${rows}`, {
      existingEmails: new Set(["taken@x.co.uk"]),
    });
    expect(res.errors.find((e) => e.rowNumber === 1)?.messages.join(" ")).toMatch(/already exists/);
    expect(res.errors.find((e) => e.rowNumber === 3)?.messages.join(" ")).toMatch(/duplicated in the file/);
    expect(res.valid.map((v) => v.email)).toEqual(["twice@x.co.uk"]); // row 2 is the valid one
  });

  it("requires both or neither core-hours time", () => {
    const row = "Half,half@x.co.uk,employee,,37,mon,2026-01-06,10,10:00,,";
    const res = parseEmployeeCsv(`${HEADER}\n${row}`);
    expect(res.errors[0].messages.join(" ")).toMatch(/both core-hours times, or neither/);
  });
});

describe("parseEmployeeCsv — F6 formula-injection warnings", () => {
  it("flags (does not strip) a name that starts with a formula character", () => {
    const row = "=cmd|calc,evil@x.co.uk,employee,,37,mon,2026-01-06,10,,,";
    const res = parseEmployeeCsv(`${HEADER}\n${row}`);
    expect(res.valid).toHaveLength(1); // still imports — non-blocking
    expect(res.errors).toHaveLength(0);
    expect(res.valid[0].name).toBe("=cmd|calc"); // kept verbatim, not altered
    expect(res.valid[0].warnings.join(" ")).toMatch(/name .* formula character/);
  });

  it("flags an email that starts with a formula character", () => {
    const row = "Plus Guy,+evil@x.co.uk,employee,,37,mon,2026-01-06,10,,,";
    const res = parseEmployeeCsv(`${HEADER}\n${row}`);
    expect(res.valid).toHaveLength(1);
    expect(res.valid[0].warnings.join(" ")).toMatch(/email .* formula character/);
  });

  it("leaves an ordinary row with no warnings", () => {
    const res = parseEmployeeCsv(`${HEADER}\n${goodRow}`, { managerEmailToId: managerMap });
    expect(res.valid[0].warnings).toEqual([]);
  });
});
