import { describe, expect, it } from "vitest";
import { dayAgenda } from "./agenda";

const day = "2026-12-01";
const gym = { id: "gym", title: "Gym", day, start: "10:00", end: "12:00" };
const lecture = {
  id: "uni:lecture",
  calendarId: "uni",
  title: "Lecture",
  location: null,
  allDay: false as const,
  start: "2026-12-01T09:00:00.000Z",
  end: "2026-12-01T11:00:00.000Z",
};
const holiday = {
  id: "hol:xmas",
  calendarId: "hol",
  title: "Holiday",
  location: null,
  allDay: true as const,
  day,
  lastDay: day,
};
const everythingShown = () => true;

describe("a day's agenda for the Calendar Panel", () => {
  it("puts nexo's own and Subscription Events together, by start, at local time", () => {
    const agenda = dayAgenda(day, [gym], [lecture], everythingShown, "America/New_York");

    expect(agenda.map(({ title, start, end, calendarId }) => [title, start, end, calendarId])).toEqual([
      ["Lecture", "04:00", "06:00", "uni"],
      ["Gym", "10:00", "12:00", "nexo"],
    ]);
  });

  it("leaves out Calendars that are switched off, nexo's own included", () => {
    expect(dayAgenda(day, [gym], [lecture], (id) => id !== "uni", "UTC").map((entry) => entry.title)).toEqual([
      "Gym",
    ]);
    expect(dayAgenda(day, [gym], [lecture], (id) => id !== "nexo", "UTC").map((entry) => entry.title)).toEqual([
      "Lecture",
    ]);
  });

  it("leaves out all-day Events and other days' Events, which have no time today", () => {
    const tomorrow = { ...lecture, id: "uni:next", start: "2026-12-02T09:00:00.000Z", end: "2026-12-02T10:00:00.000Z" };

    expect(dayAgenda(day, [], [holiday, tomorrow], everythingShown, "UTC")).toEqual([]);
  });
});
