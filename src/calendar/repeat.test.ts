import { describe, expect, it } from "vitest";
import {
  isRepeatRule,
  occurrences,
  repeatDays,
  repeatLabel,
  repeatOf,
  REPEATS,
  ruleAfterMove,
  ruleFor,
  type Series,
} from "./repeat";

// Tuesday 29 December 2026 is the fifth Tuesday of its month; Tuesday 8 December the second.
const TUESDAY = "2026-12-08";

describe("Repeat presets", () => {
  it("writes each preset as Google writes it", () => {
    expect(REPEATS.map((repeat) => ruleFor(repeat, TUESDAY))).toEqual([
      null,
      "FREQ=DAILY",
      "FREQ=WEEKLY;BYDAY=TU",
      "FREQ=MONTHLY;BYDAY=2TU",
      "FREQ=YEARLY",
      "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR",
    ]);
  });

  it("calls a fifth weekday the last one", () => {
    expect(ruleFor("monthly", "2026-12-29")).toBe("FREQ=MONTHLY;BYDAY=-1TU");
    expect(repeatLabel("monthly", "2026-12-29", "en-GB")).toBe("Monthly on the last Tuesday");
  });

  it("names each preset for its day", () => {
    expect(REPEATS.map((repeat) => repeatLabel(repeat, TUESDAY, "en-GB"))).toEqual([
      "Does not repeat",
      "Daily",
      "Weekly on Tuesday",
      "Monthly on the second Tuesday",
      "Annually on 8 December",
      "Every weekday (Monday to Friday)",
    ]);
  });

  it("reads each preset back from its rule, however Google orders or prefixes it", () => {
    for (const repeat of REPEATS) {
      expect(repeatOf(ruleFor(repeat, TUESDAY), TUESDAY)).toBe(repeat);
    }
    expect(repeatOf("RRULE:FREQ=WEEKLY;BYDAY=FR,MO,TH,TU,WE", TUESDAY)).toBe("weekdays");
    expect(repeatOf("RRULE:FREQ=WEEKLY", TUESDAY)).toBe("weekly");
    expect(repeatOf("FREQ=WEEKLY;WKST=MO;BYDAY=TU", TUESDAY)).toBe("weekly");
  });

  it("calls any other rule custom", () => {
    expect(repeatOf("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU", TUESDAY)).toBe("custom");
    expect(repeatOf("FREQ=DAILY;COUNT=10", TUESDAY)).toBe("custom");
    expect(repeatOf("FREQ=WEEKLY;BYDAY=WE", TUESDAY)).toBe("custom");
  });

  it("makes a preset follow its day when the series moves, and leaves a custom rule alone", () => {
    expect(ruleAfterMove("FREQ=WEEKLY;BYDAY=TU", TUESDAY, "2026-12-09")).toBe("FREQ=WEEKLY;BYDAY=WE");
    expect(ruleAfterMove("FREQ=DAILY", TUESDAY, "2026-12-09")).toBe("FREQ=DAILY");
    expect(ruleAfterMove("FREQ=WEEKLY;INTERVAL=2", TUESDAY, "2026-12-09")).toBe("FREQ=WEEKLY;INTERVAL=2");
  });

  it("tells rules from other text", () => {
    expect(isRepeatRule("FREQ=DAILY")).toBe(true);
    expect(isRepeatRule("RRULE:FREQ=WEEKLY;BYDAY=TU")).toBe(true);
    expect(isRepeatRule("daily")).toBe(false);
    expect(isRepeatRule(3)).toBe(false);
  });
});

describe("Repeat days", () => {
  it("counts the first day and repeats from it within the range", () => {
    expect(repeatDays("FREQ=WEEKLY;BYDAY=TU", TUESDAY, "2026-12-01", "2026-12-31")).toEqual([
      "2026-12-08",
      "2026-12-15",
      "2026-12-22",
      "2026-12-29",
    ]);
  });

  it("repeats on weekdays only", () => {
    expect(repeatDays("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", "2026-12-25", "2026-12-25", "2026-12-31")).toEqual([
      "2026-12-25",
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
    ]);
  });

  it("repeats monthly on the nth weekday and annually on the date", () => {
    expect(repeatDays("FREQ=MONTHLY;BYDAY=2TU", TUESDAY, "2027-01-01", "2027-02-28")).toEqual([
      "2027-01-12",
      "2027-02-09",
    ]);
    expect(repeatDays("FREQ=YEARLY", TUESDAY, "2027-01-01", "2028-12-31")).toEqual(["2027-12-08", "2028-12-08"]);
  });
});

describe("Occurrences of a series", () => {
  const gym: Series = {
    title: "Gym",
    day: TUESDAY,
    start: "18:00",
    end: "19:00",
    rule: "FREQ=WEEKLY;BYDAY=TU",
    exceptions: [],
  };

  it("lists each occurrence with the day it falls on", () => {
    expect(occurrences(gym, "2026-12-14", "2026-12-27")).toEqual([
      { title: "Gym", day: "2026-12-15", start: "18:00", end: "19:00", originalDay: "2026-12-15" },
      { title: "Gym", day: "2026-12-22", start: "18:00", end: "19:00", originalDay: "2026-12-22" },
    ]);
  });

  it("leaves out a cancelled one and gives a changed one its own title and times", () => {
    const changed = {
      ...gym,
      exceptions: [
        { day: "2026-12-15", cancelled: true as const },
        { day: "2026-12-22", title: "Swim", times: { day: "2026-12-22", start: "07:00", end: "08:00" } },
      ],
    };
    expect(occurrences(changed, "2026-12-14", "2026-12-27")).toEqual([
      { title: "Swim", day: "2026-12-22", start: "07:00", end: "08:00", originalDay: "2026-12-22" },
    ]);
  });

  it("brings in one moved into the range and leaves out one moved out of it", () => {
    const moved = {
      ...gym,
      exceptions: [
        { day: "2026-12-29", times: { day: "2026-12-26", start: "10:00", end: "11:00" } },
        { day: "2026-12-22", times: { day: "2026-12-30", start: "10:00", end: "11:00" } },
      ],
    };
    expect(occurrences(moved, "2026-12-21", "2026-12-27")).toEqual([
      { title: "Gym", day: "2026-12-26", start: "10:00", end: "11:00", originalDay: "2026-12-29" },
    ]);
  });
});
