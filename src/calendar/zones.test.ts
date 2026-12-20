import { describe, expect, it } from "vitest";
import { instantAt, spansOnDays, wallClockAt, zonedInstant } from "./zones";

describe("time zones", () => {
  it("turn a wall-clock time into the instant it names", () => {
    expect(new Date(zonedInstant(Date.UTC(2026, 6, 1, 9, 0), "Europe/London")).toISOString()).toBe(
      "2026-07-01T08:00:00.000Z",
    );
    expect(new Date(zonedInstant(Date.UTC(2026, 11, 1, 9, 0), "Europe/London")).toISOString()).toBe(
      "2026-12-01T09:00:00.000Z",
    );
    expect(new Date(zonedInstant(Date.UTC(2026, 11, 1, 9, 0), "Asia/Kolkata")).toISOString()).toBe(
      "2026-12-01T03:30:00.000Z",
    );
  });

  it("read an instant as the owner's day and minutes", () => {
    expect(wallClockAt(Date.parse("2026-12-01T23:30:00Z"), "Asia/Tokyo")).toEqual({
      day: "2026-12-02",
      minutes: 8 * 60 + 30,
    });
  });
});

describe("placing a timed outside Event on the owner's days", () => {
  const week = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"];

  it("puts it at the owner's clock time", () => {
    expect(spansOnDays("2026-12-01T14:00:00Z", "2026-12-01T15:30:00Z", week, "America/New_York")).toEqual([
      { day: "2026-12-01", start: "09:00", end: "10:30" },
    ]);
  });

  it("splits one that runs past midnight across both days", () => {
    expect(spansOnDays("2026-12-01T22:00:00Z", "2026-12-02T01:00:00Z", week, "Europe/London")).toEqual([
      { day: "2026-12-01", start: "22:00", end: "24:00" },
      { day: "2026-12-02", start: "00:00", end: "01:00" },
    ]);
  });

  it("fills the days in between for one lasting several days", () => {
    expect(spansOnDays("2026-11-30T12:00:00Z", "2026-12-02T12:00:00Z", week, "UTC")).toEqual([
      { day: "2026-11-30", start: "12:00", end: "24:00" },
      { day: "2026-12-01", start: "00:00", end: "24:00" },
      { day: "2026-12-02", start: "00:00", end: "12:00" },
    ]);
  });

  it("leaves out the day it ends on when it ends at midnight", () => {
    expect(spansOnDays("2026-12-01T22:00:00Z", "2026-12-02T00:00:00Z", week, "UTC")).toEqual([
      { day: "2026-12-01", start: "22:00", end: "24:00" },
    ]);
  });

  it("shows one with no length where it starts", () => {
    expect(spansOnDays("2026-12-01T10:00:00Z", "2026-12-01T10:00:00Z", week, "UTC")).toEqual([
      { day: "2026-12-01", start: "10:00", end: "10:00" },
    ]);
  });

  it("shows nothing for days that are not shown", () => {
    expect(spansOnDays("2026-12-05T10:00:00Z", "2026-12-05T11:00:00Z", week, "UTC")).toEqual([]);
  });

  it("name the instant of a day and wall-clock time, 24:00 being the next midnight", () => {
    expect(instantAt("2026-07-01", "09:00", "Europe/London")).toBe("2026-07-01T08:00:00.000Z");
    expect(instantAt("2026-12-01", "09:30", "Asia/Kolkata")).toBe("2026-12-01T04:00:00.000Z");
    expect(instantAt("2026-12-31", "24:00", "Europe/London")).toBe("2027-01-01T00:00:00.000Z");
  });
});
