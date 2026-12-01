import { describe, expect, it } from "vitest";
import { fromMinutes, isWallClockTime, nextUp, sideBySide, snap, toMinutes } from "./times";

describe("wall-clock times", () => {
  it("reads and writes HH:MM as minutes since midnight", () => {
    expect(toMinutes("10:30")).toBe(630);
    expect(toMinutes("24:00")).toBe(1440);
    expect(fromMinutes(630)).toBe("10:30");
    expect(fromMinutes(5)).toBe("00:05");
    expect(fromMinutes(1440)).toBe("24:00");
  });

  it("keeps times within the day", () => {
    expect(fromMinutes(-30)).toBe("00:00");
    expect(fromMinutes(1500)).toBe("24:00");
  });

  it("knows a wall-clock time when it sees one", () => {
    expect(["00:00", "09:05", "23:59", "24:00"].every(isWallClockTime)).toBe(true);
    expect(["9:05", "24:01", "12:60", "noon", 630].some(isWallClockTime)).toBe(false);
  });

  it("snaps minutes to the nearest quarter hour", () => {
    expect(snap(637)).toBe(630);
    expect(snap(638)).toBe(645);
    expect(snap(0)).toBe(0);
  });
});

describe("sideBySide", () => {
  const event = (id: string, start: string, end: string) => ({ id, start, end });

  it("gives an Event that overlaps nothing the whole width", () => {
    expect(sideBySide([event("gym", "10:00", "12:00")])).toEqual(
      new Map([["gym", { column: 0, columns: 1 }]]),
    );
  });

  it("puts overlapping Events side by side and lets later ones reuse a freed column", () => {
    const placed = sideBySide([
      event("a", "09:00", "11:00"),
      event("b", "10:00", "10:30"),
      event("c", "10:30", "12:00"),
      event("d", "13:00", "14:00"),
    ]);

    expect(placed.get("a")).toEqual({ column: 0, columns: 2 });
    expect(placed.get("b")).toEqual({ column: 1, columns: 2 });
    expect(placed.get("c")).toEqual({ column: 1, columns: 2 });
    expect(placed.get("d")).toEqual({ column: 0, columns: 1 });
  });

  it("does not count Events that only touch as overlapping", () => {
    const placed = sideBySide([event("a", "09:00", "10:00"), event("b", "10:00", "11:00")]);

    expect(placed.get("a")).toEqual({ column: 0, columns: 1 });
    expect(placed.get("b")).toEqual({ column: 0, columns: 1 });
  });
});

describe("nextUp", () => {
  const today = [
    { title: "Standup", start: "09:00", end: "09:15" },
    { title: "Gym", start: "10:00", end: "12:00" },
    { title: "Dinner", start: "19:00", end: "20:30" },
  ];

  it("names the next Event to start", () => {
    expect(nextUp(today, toMinutes("09:30"))).toEqual({ event: today[1], now: false });
  });

  it("names an Event that is on now", () => {
    expect(nextUp(today, toMinutes("10:15"))).toEqual({ event: today[1], now: true });
  });

  it("has nothing once the day's Events are over", () => {
    expect(nextUp(today, toMinutes("21:00"))).toBeNull();
  });
});
