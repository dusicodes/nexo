import { describe, expect, it } from "vitest";
import { isOnToday, plannedDayHint, planFromToday, timeOnToday } from "./carry-over";

// 2026-11-26 is a Thursday.
describe("plannedDayHint", () => {
  it("names the weekday of a Planned day within the last week", () => {
    expect(plannedDayHint("2026-11-25", "2026-11-26", "en-US")).toBe("from Wednesday");
    expect(plannedDayHint("2026-11-24", "2026-11-26", "en-US")).toBe("from Tuesday");
    expect(plannedDayHint("2026-11-20", "2026-11-26", "en-US")).toBe("from Friday");
  });

  it("gives a short date a week ago or earlier, so the weekday is never ambiguous", () => {
    expect(plannedDayHint("2026-11-19", "2026-11-26", "en-US")).toBe("from Nov 19");
    expect(plannedDayHint("2026-10-02", "2026-11-26", "en-US")).toBe("from Oct 2");
  });

  it("adds the year to a Planned day in an earlier year", () => {
    expect(plannedDayHint("2025-12-30", "2026-01-02", "en-US")).toBe("from Tuesday");
    expect(plannedDayHint("2025-12-20", "2026-01-02", "en-US")).toBe("from Dec 20, 2025");
  });
});

describe("isOnToday", () => {
  const open = (plannedDay: string) => ({ plannedDay, completedDay: null });

  it("holds open Tasks planned for today or carried over from an earlier day", () => {
    expect(isOnToday(open("2026-11-26"), "2026-11-26")).toBe(true);
    expect(isOnToday(open("2026-11-02"), "2026-11-26")).toBe(true);
  });

  it("leaves out Tasks planned for a future day", () => {
    expect(isOnToday(open("2026-11-27"), "2026-11-26")).toBe(false);
  });

  it("holds a done Task only on the day it was completed", () => {
    const done = { plannedDay: "2026-11-24", completedDay: "2026-11-25" };

    expect(isOnToday(done, "2026-11-25")).toBe(true);
    expect(isOnToday(done, "2026-11-26")).toBe(false);
  });
});

describe("Planned time on Today", () => {
  const report = {
    plannedDay: "2026-12-01",
    plannedTime: { start: "14:00", end: "15:00" },
    completedDay: null,
  };

  it("shows a Task's Planned time on its own day", () => {
    expect(timeOnToday(report, "2026-12-01")).toEqual({ start: "14:00", end: "15:00" });
  });

  it("shows no stale time once the Task has carried over", () => {
    expect(timeOnToday(report, "2026-12-02")).toBeNull();
  });

  // Carried over from 1 December, then done on the 2nd.
  const doneNextDay = { ...report, completedDay: "2026-12-02" };

  it("shows no stale time for a Task from an earlier day once it is done today", () => {
    expect(timeOnToday(doneNextDay, "2026-12-02")).toBeNull();
  });

  it("keeps the time of a Task planned and done today", () => {
    const doneSameDay = { ...report, completedDay: "2026-12-01" };
    expect(timeOnToday(doneSameDay, "2026-12-01")).toEqual({ start: "14:00", end: "15:00" });
  });

  it("moves a Task from an earlier day, done today, to today when it is given a time there", () => {
    expect(planFromToday(doneNextDay, "2026-12-02", { start: "09:00", end: "09:30" })).toEqual({
      plannedDay: "2026-12-02",
      plannedTime: { start: "09:00", end: "09:30" },
    });
  });

  it("keeps the Planned day when a time is set or cleared on its own day", () => {
    expect(planFromToday(report, "2026-12-01", { start: "09:00", end: "09:30" })).toEqual({
      plannedDay: "2026-12-01",
      plannedTime: { start: "09:00", end: "09:30" },
    });
    expect(planFromToday(report, "2026-12-01", null)).toEqual({
      plannedDay: "2026-12-01",
      plannedTime: null,
    });
  });

  it("moves a Carried-over Task to today when it is given a time there", () => {
    expect(planFromToday(report, "2026-12-03", { start: "09:00", end: "09:30" })).toEqual({
      plannedDay: "2026-12-03",
      plannedTime: { start: "09:00", end: "09:30" },
    });
  });

  it("leaves the old time on its Planned day when a Carried-over Task's time is cleared", () => {
    // Today shows no time for it, so clearing changes nothing it can see.
    expect(planFromToday(report, "2026-12-03", null)).toEqual({
      plannedDay: "2026-12-01",
      plannedTime: { start: "14:00", end: "15:00" },
    });
  });
});
