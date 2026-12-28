import { describe, expect, it } from "vitest";
import {
  customOf,
  customRule,
  describeRule,
  fromGoogleRule,
  isRepeatChoice,
  toGoogleRule,
  type CustomRepeat,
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

  it("makes a preset follow its day when the series moves", () => {
    expect(ruleAfterMove("FREQ=WEEKLY;BYDAY=TU", TUESDAY, "2026-12-09")).toBe("FREQ=WEEKLY;BYDAY=WE");
    expect(ruleAfterMove("FREQ=DAILY", TUESDAY, "2026-12-09")).toBe("FREQ=DAILY");
    expect(ruleAfterMove("FREQ=WEEKLY;INTERVAL=2", TUESDAY, "2026-12-09")).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=WE");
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

describe("Custom repeats", () => {
  const custom = (changes: Partial<CustomRepeat>): CustomRepeat => ({
    kind: "custom",
    every: 1,
    unit: "week",
    weekdays: ["TU"],
    monthly: "date",
    ends: { kind: "never" },
    ...changes,
  });

  it("writes each kind of custom repeat as an RRULE", () => {
    expect(customRule(custom({ every: 2, weekdays: ["TH", "MO"] }), TUESDAY)).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH");
    expect(customRule(custom({ every: 3, unit: "day", ends: { kind: "after", times: 10 } }), TUESDAY)).toBe(
      "FREQ=DAILY;INTERVAL=3;COUNT=10",
    );
    expect(customRule(custom({ unit: "month" }), TUESDAY)).toBe("FREQ=MONTHLY;BYMONTHDAY=8");
    expect(customRule(custom({ unit: "month", monthly: "weekday", ends: { kind: "on", day: "2027-06-30" } }), TUESDAY)).toBe(
      "FREQ=MONTHLY;BYDAY=2TU;UNTIL=20270630",
    );
    expect(customRule(custom({ every: 2, unit: "year" }), TUESDAY)).toBe("FREQ=YEARLY;INTERVAL=2");
  });

  it("reads a rule back into the custom repeat that writes it", () => {
    for (const repeat of [
      custom({ every: 2, weekdays: ["MO", "TH"] }),
      custom({ every: 3, unit: "day", ends: { kind: "after", times: 10 } }),
      custom({ unit: "month", monthly: "weekday", ends: { kind: "on", day: "2027-06-30" } }),
      custom({ every: 2, unit: "year" }),
    ]) {
      expect(customOf(customRule(repeat, TUESDAY), TUESDAY)).toEqual(repeat);
    }
    expect(customOf("FREQ=WEEKLY;INTERVAL=2;UNTIL=20270630T225959Z", TUESDAY)).toEqual(
      custom({ every: 2, ends: { kind: "on", day: "2027-06-30" } }),
    );
  });

  it("cannot read a rule with parts it does not offer", () => {
    expect(customOf("FREQ=MONTHLY;BYDAY=TU;BYSETPOS=-1", TUESDAY)).toBeNull();
    expect(customOf("FREQ=HOURLY", TUESDAY)).toBeNull();
    expect(customOf("FREQ=MONTHLY;BYMONTHDAY=15", TUESDAY)).toBeNull();
  });

  it("is a preset when it says the same as one", () => {
    expect(repeatOf(customRule(custom({}), TUESDAY), TUESDAY)).toBe("weekly");
    expect(repeatOf(customRule(custom({ every: 2 }), TUESDAY), TUESDAY)).toBe("custom");
  });

  it("describes a custom repeat in words", () => {
    expect(describeRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH", TUESDAY, "en-GB")).toBe(
      "Every 2 weeks on Monday and Thursday",
    );
    expect(describeRule("FREQ=DAILY;INTERVAL=3;COUNT=10", TUESDAY, "en-GB")).toBe("Every 3 days, 10 times");
    expect(describeRule("FREQ=MONTHLY;BYMONTHDAY=8;UNTIL=20270630", TUESDAY, "en-GB")).toBe(
      "Monthly on day 8, until 30 June 2027",
    );
    expect(describeRule("FREQ=WEEKLY;BYDAY=TU", TUESDAY, "en-GB")).toBe("Weekly on Tuesday");
    expect(describeRule("FREQ=MONTHLY;BYDAY=TU;BYSETPOS=-1", TUESDAY, "en-GB")).toBe("Custom repeat");
    expect(describeRule(null, TUESDAY, "en-GB")).toBe("Does not repeat");
  });

  it("accepts only well-formed custom repeats", () => {
    expect(isRepeatChoice("weekly", TUESDAY)).toBe(true);
    expect(isRepeatChoice(custom({ every: 2 }), TUESDAY)).toBe(true);
    expect(isRepeatChoice(custom({ every: 0 }), TUESDAY)).toBe(false);
    expect(isRepeatChoice(custom({ every: 1.5 }), TUESDAY)).toBe(false);
    expect(isRepeatChoice(custom({ weekdays: [] }), TUESDAY)).toBe(false);
    expect(isRepeatChoice(custom({ weekdays: ["XX" as never] }), TUESDAY)).toBe(false);
    expect(isRepeatChoice(custom({ ends: { kind: "on", day: "2026-12-01" } }), TUESDAY)).toBe(false);
    expect(isRepeatChoice(custom({ ends: { kind: "after", times: 0 } }), TUESDAY)).toBe(false);
    expect(isRepeatChoice("fortnightly", TUESDAY)).toBe(false);
  });

  it("ends on the day UNTIL names, or after COUNT occurrences", () => {
    expect(repeatDays("FREQ=DAILY;UNTIL=20261210", TUESDAY, "2026-12-01", "2026-12-31")).toEqual([
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
    ]);
    expect(repeatDays("FREQ=DAILY;UNTIL=20261210T235959Z", TUESDAY, "2026-12-01", "2026-12-31")).toHaveLength(3);
    expect(repeatDays("FREQ=WEEKLY;INTERVAL=2;COUNT=3", TUESDAY, "2026-12-01", "2027-03-31")).toEqual([
      "2026-12-08",
      "2026-12-22",
      "2027-01-05",
    ]);
  });

  it("moves a custom repeat's weekdays with its first day, and gives up on one it cannot read", () => {
    expect(ruleAfterMove("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH", TUESDAY, "2026-12-09")).toBe(
      "FREQ=WEEKLY;INTERVAL=2;BYDAY=WE,FR",
    );
    expect(ruleAfterMove("FREQ=WEEKLY;BYDAY=SU,TU", TUESDAY, "2026-12-07")).toBe("FREQ=WEEKLY;BYDAY=MO,SA");
    expect(ruleAfterMove("FREQ=MONTHLY;BYMONTHDAY=8", TUESDAY, "2026-12-10")).toBe("FREQ=MONTHLY;BYMONTHDAY=10");
    expect(ruleAfterMove("FREQ=MONTHLY;BYDAY=TU;BYSETPOS=-1", TUESDAY, "2026-12-09")).toBeNull();
    expect(ruleAfterMove("FREQ=MONTHLY;BYDAY=TU;BYSETPOS=-1", TUESDAY, TUESDAY)).toBe("FREQ=MONTHLY;BYDAY=TU;BYSETPOS=-1");
  });

  it("writes UNTIL for Google as the last instant of that day in the owner's zone, and reads it back", () => {
    expect(toGoogleRule("FREQ=DAILY;UNTIL=20270630", "America/Los_Angeles")).toBe("FREQ=DAILY;UNTIL=20270701T065959Z");
    expect(fromGoogleRule("FREQ=DAILY;UNTIL=20270701T065959Z", "America/Los_Angeles")).toBe("FREQ=DAILY;UNTIL=20270630");
    expect(toGoogleRule("FREQ=DAILY;COUNT=3", "Europe/London")).toBe("FREQ=DAILY;COUNT=3");
  });
});
