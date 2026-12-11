import { describe, expect, it } from "vitest";
import { shownOnce } from "./duplicates";

const at = (calendarId: string, title: string, start = "10:00", end = "11:00") => ({
  id: `${calendarId}:${title}:${start}-${end}`,
  calendarId,
  title,
  location: null,
  allDay: false as const,
  start: `2026-12-08T${start}:00.000Z`,
  end: `2026-12-08T${end}:00.000Z`,
});

const onDay = (calendarId: string, title: string, day: string, lastDay = day) => ({
  id: `${calendarId}:${title}:${day}`,
  calendarId,
  title,
  location: null,
  allDay: true as const,
  day,
  lastDay,
});

const everything = () => true;
const calendarsOf = (events: { calendarId: string }[]) => events.map((event) => event.calendarId);

describe("an Event two Calendars both carry", () => {
  it("shows once, from the first of them", () => {
    const events = [at("link", "Lecture"), at("copy", "Lecture")];

    expect(calendarsOf(shownOnce(events, everything))).toEqual(["link"]);
  });

  it("still shows from the other when one Calendar is switched off", () => {
    const events = [at("link", "Lecture"), at("copy", "Lecture")];

    expect(calendarsOf(shownOnce(events, (id) => id !== "link"))).toEqual(["copy"]);
  });

  it("keeps Events that differ in title, start or end", () => {
    const events = [
      at("a", "Lecture"),
      at("b", "Lab"),
      at("c", "Lecture", "10:00", "12:00"),
      at("d", "Lecture", "09:00", "11:00"),
    ];

    expect(shownOnce(events, everything)).toHaveLength(4);
  });

  it("works for all-day Events by their days", () => {
    const events = [
      onDay("a", "Reading week", "2026-12-07", "2026-12-11"),
      onDay("b", "Reading week", "2026-12-07", "2026-12-11"),
      onDay("c", "Reading week", "2026-12-07"),
    ];

    expect(calendarsOf(shownOnce(events, everything))).toEqual(["a", "c"]);
  });

  it("leaves out a Busy block when a named Event has exactly its time", () => {
    const events = [at("free-busy", "Busy"), at("link", "Lecture"), at("free-busy", "Busy", "13:00", "14:00")];

    expect(shownOnce(events, everything).map((event) => event.title)).toEqual(["Lecture", "Busy"]);
  });

  it("keeps the Busy block when the named Event is switched off", () => {
    const events = [at("free-busy", "Busy"), at("link", "Lecture")];

    expect(calendarsOf(shownOnce(events, (id) => id !== "link"))).toEqual(["free-busy"]);
  });
});
