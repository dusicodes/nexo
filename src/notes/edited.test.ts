import { describe, expect, it } from "vitest";
import { editedLabel } from "./edited";

/** An instant at this local time, whatever zone the tests run in. */
const at = (year: number, month: number, day: number, hour = 9, minute = 5) =>
  new Date(year, month - 1, day, hour, minute).toISOString();

describe("when a Note was edited", () => {
  it.each([
    ["earlier today", at(2026, 12, 18), "09:05"],
    ["late yesterday", at(2026, 12, 17, 23, 59), "Yesterday"],
    ["this week", at(2026, 12, 14), "Monday"],
    ["a week ago", at(2026, 12, 11), "11 Dec"],
    ["last year", at(2025, 12, 18), "18 Dec 2025"],
  ])("says %s simply", (_, editedAt, label) => {
    expect(editedLabel(editedAt, "2026-12-18")).toBe(label);
  });
});
