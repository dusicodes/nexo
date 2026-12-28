import { describe, expect, it } from "vitest";
import { entryName, entryTitle } from "./journal";

describe("entryTitle", () => {
  it("names the day in full", () => {
    expect(entryTitle("2026-12-18")).toBe("Friday 18 December 2026");
    expect(entryTitle("2027-01-03")).toBe("Sunday 3 January 2027");
  });

  it("leaves the year out where a list names the Entry", () => {
    expect(entryName("2026-12-18")).toBe("Friday 18 December");
  });
});
