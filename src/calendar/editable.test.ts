import { describe, expect, it } from "vitest";
import type { GoogleEvent } from "@/calendars/google";
import { fromGoogle } from "./google-events";

const mine = (over: Partial<GoogleEvent> = {}): GoogleEvent => ({
  id: "g1",
  summary: "Dentist",
  organizer: { self: true },
  start: { dateTime: "2026-12-22T09:00:00+00:00" },
  end: { dateTime: "2026-12-22T10:00:00+00:00" },
  ...over,
});

const editable = (event: GoogleEvent) => {
  const read = fromGoogle(event);
  return read !== null && "editable" in read && read.editable === true;
};

describe("which Google Events nexo may change", () => {
  it("allows a single timed Event the owner organises, with no one else invited", () => {
    expect(editable(mine())).toBe(true);
    expect(editable(mine({ attendees: [{ self: true }] }))).toBe(true);
  });

  it("allows an Event the owner created on their own calendar", () => {
    expect(editable(mine({ organizer: undefined, creator: { self: true } }))).toBe(true);
  });

  it("does not allow an Event with guests, because changing it would email them", () => {
    expect(editable(mine({ attendees: [{ self: true }, { email: "friend@example.com" }] }))).toBe(false);
  });

  it("allows one occurrence of a repeating Event the owner organises (issue #53)", () => {
    expect(editable(mine({ recurringEventId: "series" }))).toBe(true);
    // A repeating Event itself never shows; Google lists its occurrences.
    expect(editable(mine({ recurrence: ["RRULE:FREQ=WEEKLY"] }))).toBe(false);
  });

  it("does not allow an occurrence of a repeating Event with guests", () => {
    expect(
      editable(mine({ recurringEventId: "series", attendees: [{ self: true }, { email: "friend@example.com" }] })),
    ).toBe(false);
  });

  it("does not allow an invitation from someone else, or an Event of a special kind", () => {
    expect(editable(mine({ organizer: { self: false } }))).toBe(false);
    expect(editable(mine({ eventType: "birthday" }))).toBe(false);
    expect(editable(mine({ eventType: "focusTime" }))).toBe(false);
  });

  it("does not allow all-day Events", () => {
    expect(editable(mine({ start: { date: "2026-12-22" }, end: { date: "2026-12-23" } }))).toBe(false);
  });
});
