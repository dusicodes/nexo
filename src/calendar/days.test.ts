import { describe, expect, it } from "vitest";
import { addDays, rangeTitle, shownDays, startOfWeek, step } from "./days";

describe("addDays", () => {
  it("moves across month and year ends", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
  });

  it("is calendar arithmetic, unaffected by a clock change", () => {
    // Europe moves its clocks on 29 March and 25 October 2026.
    expect(addDays("2026-03-28", 1)).toBe("2026-03-29");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
    expect(addDays("2026-10-24", 2)).toBe("2026-10-26");
  });
});

describe("startOfWeek", () => {
  it("is the Monday on or before the day", () => {
    expect(startOfWeek("2026-11-26")).toBe("2026-11-23"); // Thursday
    expect(startOfWeek("2026-11-23")).toBe("2026-11-23"); // Monday itself
    expect(startOfWeek("2026-11-29")).toBe("2026-11-23"); // Sunday ends the week
    expect(startOfWeek("2027-01-01")).toBe("2026-12-28");
  });

  it("is the Sunday on or before the day when weeks start on Sunday", () => {
    expect(startOfWeek("2026-11-26", "sunday")).toBe("2026-11-22"); // Thursday
    expect(startOfWeek("2026-11-29", "sunday")).toBe("2026-11-29"); // Sunday starts the week
    expect(startOfWeek("2026-11-28", "sunday")).toBe("2026-11-22"); // Saturday ends it
    expect(startOfWeek("2027-01-01", "sunday")).toBe("2026-12-27");
  });
});

describe("shownDays", () => {
  it("shows Monday to Sunday around the day in Week view", () => {
    expect(shownDays("week", "2026-11-26")).toEqual([
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
      "2026-11-27",
      "2026-11-28",
      "2026-11-29",
    ]);
  });

  it("shows Sunday to Saturday when weeks start on Sunday", () => {
    const days = shownDays("week", "2026-11-26", "sunday");
    expect(days[0]).toBe("2026-11-22");
    expect(days[6]).toBe("2026-11-28");
  });

  it("shows just the day in Day view", () => {
    expect(shownDays("day", "2026-11-26")).toEqual(["2026-11-26"]);
  });
});

describe("step", () => {
  it("moves a week at a time in Week view and a day at a time in Day view", () => {
    expect(step("week", "2026-11-26", 1)).toBe("2026-12-03");
    expect(step("week", "2026-11-26", -1)).toBe("2026-11-19");
    expect(step("day", "2026-11-30", 1)).toBe("2026-12-01");
  });
});

describe("rangeTitle", () => {
  // Intl's spacing around the range dash varies by ICU version (thin, plain,
  // or none within one month); compare with one plain space each side.
  const title = (days: string[]) =>
    rangeTitle(days, "en-GB").replace(/\s/g, " ").replace(/ ?– ?/, " – ");

  it("names a week within one month", () => {
    expect(title(shownDays("week", "2026-11-26"))).toBe("23 – 29 November");
  });

  it("names a week across two months", () => {
    expect(title(shownDays("week", "2026-12-01"))).toBe(
      "30 November – 6 December",
    );
  });

  it("adds the years for a week across two years", () => {
    expect(title(shownDays("week", "2027-01-01"))).toBe(
      "28 December 2026 – 3 January 2027",
    );
  });

  it("names a single day with its weekday", () => {
    expect(title(["2026-11-26"])).toBe("Thursday 26 November");
  });
});
