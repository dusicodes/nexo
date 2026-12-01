import { describe, expect, it } from "vitest";
import { readPlannedTime, writePlannedTime } from "./planned-time";

describe("the time control's text", () => {
  it("reads a start and an end, however they are separated", () => {
    for (const text of ["14:00–15:30", "14:00-15:30", " 14:00 – 15:30 ", "14:00 to 15:30", "14.00-15.30"]) {
      expect(readPlannedTime(text)).toEqual({ start: "14:00", end: "15:30" });
    }
  });

  it("reads bare and single-digit hours", () => {
    expect(readPlannedTime("9-10")).toEqual({ start: "09:00", end: "10:00" });
    expect(readPlannedTime("9:30-11")).toEqual({ start: "09:30", end: "11:00" });
    expect(readPlannedTime("23:00-24:00")).toEqual({ start: "23:00", end: "24:00" });
  });

  it("gives a start on its own an hour, up to midnight", () => {
    expect(readPlannedTime("14:00")).toEqual({ start: "14:00", end: "15:00" });
    expect(readPlannedTime("23:30")).toEqual({ start: "23:30", end: "24:00" });
  });

  it("reads blank as no time", () => {
    expect(readPlannedTime("  ")).toBeNull();
  });

  it("refuses what is not a span of time within one day", () => {
    for (const text of ["15:00-14:00", "14:00-14:00", "25:00", "14:75-15:00", "after lunch", "24:00"]) {
      expect(readPlannedTime(text)).toBe("invalid");
    }
  });

  it("writes a Planned time as the control shows it", () => {
    expect(writePlannedTime({ start: "09:00", end: "10:30" })).toBe("09:00–10:30");
  });
});
