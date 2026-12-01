import { describe, expect, it } from "vitest";
import { moveTask, placeTasks, resizeTask } from "./task-times";

const task = (id: string, plannedDay: string, plannedTime: { start: string; end: string } | null) => ({
  id,
  plannedDay,
  plannedTime,
});

describe("placeTasks", () => {
  it("puts a day's untimed Tasks in its strip and timed ones in its hours, leaving other days out", () => {
    const placed = placeTasks(
      [
        task("milk", "2026-12-01", null),
        task("report", "2026-12-01", { start: "09:00", end: "10:00" }),
        task("walk", "2026-12-02", null),
      ],
      "2026-12-01",
    );

    expect(placed.strip.map(({ id }) => id)).toEqual(["milk"]);
    expect(placed.hours.map(({ id }) => id)).toEqual(["report"]);
  });
});

describe("moveTask", () => {
  const report = task("report", "2026-12-01", { start: "09:00", end: "10:30" });
  const milk = task("milk", "2026-12-01", null);

  it("moves a timed Task within its day, keeping its length and snapping to a quarter hour", () => {
    // Grabbed 20 minutes below its start, let go at 14:07 on the same day.
    expect(moveTask(report, 20, { day: "2026-12-01", minutes: 14 * 60 + 7 })).toEqual({
      plannedDay: "2026-12-01",
      plannedTime: { start: "13:45", end: "15:15" },
    });
  });

  it("moves its Planned day too when it is let go on another day", () => {
    expect(moveTask(report, 0, { day: "2026-12-03", minutes: 16 * 60 })).toEqual({
      plannedDay: "2026-12-03",
      plannedTime: { start: "16:00", end: "17:30" },
    });
  });

  it("keeps a moved Task within its day", () => {
    expect(moveTask(report, 0, { day: "2026-12-01", minutes: 23 * 60 + 30 })).toEqual({
      plannedDay: "2026-12-01",
      plannedTime: { start: "22:30", end: "24:00" },
    });
    expect(moveTask(report, 60, { day: "2026-12-01", minutes: 10 })).toEqual({
      plannedDay: "2026-12-01",
      plannedTime: { start: "00:00", end: "01:30" },
    });
  });

  it("gives a Task taken from the strip an hour where it is let go in the hours", () => {
    expect(moveTask(milk, 0, { day: "2026-12-02", minutes: 11 * 60 + 20 })).toEqual({
      plannedDay: "2026-12-02",
      plannedTime: { start: "11:15", end: "12:15" },
    });
  });

  it("clears the Planned time when a Task is let go on a strip, of its day or another", () => {
    expect(moveTask(report, 0, { day: "2026-12-01", minutes: null })).toEqual({
      plannedDay: "2026-12-01",
      plannedTime: null,
    });
    expect(moveTask(milk, 0, { day: "2026-12-04", minutes: null })).toEqual({
      plannedDay: "2026-12-04",
      plannedTime: null,
    });
  });
});

describe("resizeTask", () => {
  it("changes the end, snapped, keeping at least a quarter hour and within the day", () => {
    const time = { start: "09:00", end: "10:00" };
    expect(resizeTask(time, 11 * 60 + 8)).toEqual({ start: "09:00", end: "11:15" });
    expect(resizeTask(time, 8 * 60)).toEqual({ start: "09:00", end: "09:15" });
    expect(resizeTask(time, 25 * 60)).toEqual({ start: "09:00", end: "24:00" });
  });
});
