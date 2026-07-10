import { describe, it, expect } from "vitest";
import {
  contractedMinutesForDay,
  resolveSchedule,
  standardDailyMinutes,
} from "@/domain/balance/contractedTarget";
import type { DomainSchedule } from "@/domain/balance/types";

const fullTime: DomainSchedule = {
  effective_from: "2026-01-01",
  contracted_hours_per_week: 37,
  working_days: ["mon", "tue", "wed", "thu", "fri"],
  rota_anchor_saturday: null,
};

describe("standard daily target", () => {
  it("splits weekly hours across working days", () => {
    expect(standardDailyMinutes(fullTime)).toBe(444);
    const partTime: DomainSchedule = {
      ...fullTime,
      contracted_hours_per_week: 22.2,
      working_days: ["mon", "wed", "fri"],
    };
    expect(standardDailyMinutes(partTime)).toBeCloseTo(444);
  });
});

describe("contractedMinutesForDay", () => {
  it("is the daily target on a working day, 0 on a non-working day", () => {
    expect(contractedMinutesForDay([fullTime], "2026-07-09", false)).toBe(444); // Thu
    expect(contractedMinutesForDay([fullTime], "2026-07-11", false)).toBe(0); // Sat
  });

  it("is 0 on a holiday (excluded from flexi calc)", () => {
    expect(contractedMinutesForDay([fullTime], "2026-07-09", true)).toBe(0);
  });

  it("applies rota overrides ahead of the weekday rule", () => {
    const onRota: DomainSchedule = { ...fullTime, rota_anchor_saturday: "2026-07-11" };
    expect(contractedMinutesForDay([onRota], "2026-07-11", false)).toBe(222); // rota Sat
    expect(contractedMinutesForDay([onRota], "2026-07-14", false)).toBe(0); // comp Tue
  });

  it("keeps the two-week rota cycle exactly neutral (44.4h + 29.6h = 74h)", () => {
    const onRota: DomainSchedule = { ...fullTime, rota_anchor_saturday: "2026-07-11" };
    let total = 0;
    for (const d of eachDayInclusive("2026-07-06", "2026-07-17")) {
      total += contractedMinutesForDay([onRota], d, false);
    }
    expect(total).toBe(74 * 60); // 4440 minutes
  });
});

describe("effective-dated schedule (lock history / forward-only)", () => {
  const scheduleA: DomainSchedule = {
    effective_from: "2026-01-01",
    contracted_hours_per_week: 37,
    working_days: ["mon", "tue", "wed", "thu", "fri"],
    rota_anchor_saturday: "2026-07-11",
  };
  const scheduleB: DomainSchedule = {
    effective_from: "2026-08-01",
    contracted_hours_per_week: 37,
    working_days: ["mon", "tue", "wed", "thu", "fri"],
    rota_anchor_saturday: "2026-08-22", // manager moved the anchor
  };
  const schedules = [scheduleA, scheduleB];

  it("resolves the schedule in force on each date", () => {
    expect(resolveSchedule(schedules, "2026-07-20")?.effective_from).toBe("2026-01-01");
    expect(resolveSchedule(schedules, "2026-08-05")?.effective_from).toBe("2026-08-01");
    expect(resolveSchedule(schedules, "2025-12-31")).toBeNull(); // before any schedule
  });

  it("leaves past rota days locked to the old anchor after a change", () => {
    // July date still uses anchor A → 2026-07-11 remains a rota Saturday
    expect(contractedMinutesForDay(schedules, "2026-07-11", false)).toBe(222);
    // August date uses anchor B → 2026-08-22 is the new rota Saturday
    expect(contractedMinutesForDay(schedules, "2026-08-22", false)).toBe(222);
    // 2026-08-15 WAS a rota Saturday under the old anchor A (Jul 11 + 35 days),
    // but under anchor B it is an ordinary (non-working) Saturday → 0.
    expect(contractedMinutesForDay(schedules, "2026-08-15", false)).toBe(0);
  });
});

function eachDayInclusive(start: string, end: string): string[] {
  const out: string[] = [];
  const [ys, ms, ds] = start.split("-").map(Number);
  const [ye, me, de] = end.split("-").map(Number);
  let t = Date.UTC(ys, ms - 1, ds, 12);
  const endT = Date.UTC(ye, me - 1, de, 12);
  while (t <= endT) {
    const d = new Date(t);
    out.push(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
        d.getUTCDate(),
      ).padStart(2, "0")}`,
    );
    t += 86_400_000;
  }
  return out;
}
