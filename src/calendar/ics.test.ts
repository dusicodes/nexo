import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { eventsBetween, NotACalendarError, parseCalendar, type OutsideEvent } from "./ics";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

const between = (name: string, from: string, to: string, zone = "Europe/London") =>
  eventsBetween(parseCalendar(fixture(name)), new Date(from), new Date(to), zone);

const timed = (events: OutsideEvent[]) =>
  events
    .flatMap((event) => (event.allDay ? [] : [[event.title, event.start, event.end]]))
    .sort((a, b) => a[1].localeCompare(b[1]));

const allDay = (events: OutsideEvent[]) =>
  events
    .flatMap((event) => (event.allDay ? [[event.title, event.day, event.lastDay]] : []))
    .sort((a, b) => a[1].localeCompare(b[1]));

describe("reading an ICS calendar", () => {
  it("refuses text that is not a calendar", () => {
    expect(() => parseCalendar("<html>Not found</html>")).toThrow(NotACalendarError);
    expect(() => parseCalendar("BEGIN:VCARD\nVERSION:3.0\nEND:VCARD")).toThrow(NotACalendarError);
  });

  it("reads the name the calendar gives itself", () => {
    expect(parseCalendar(fixture("holidays.ics")).name).toBe("UK holidays");
    expect(parseCalendar(fixture("timetable.ics")).name).toBeNull();
  });
});

describe("all-day Events", () => {
  it("are days, with DTEND the day after the last", () => {
    const events = between("holidays.ics", "2026-12-21T00:00:00Z", "2026-12-28T00:00:00Z");
    expect(allDay(events)).toEqual([
      ["Winter break", "2026-12-21", "2026-12-23"],
      ["Christmas Day", "2026-12-25", "2026-12-25"],
      ["Boxing Day", "2026-12-26", "2026-12-26"],
    ]);
    expect(timed(events)).toEqual([]);
  });

  it("repeat yearly, and only the year in the range shows", () => {
    const events = between("holidays.ics", "2026-12-28T00:00:00Z", "2027-01-04T00:00:00Z");
    expect(allDay(events)).toEqual([["New Year's Day", "2027-01-01", "2027-01-01"]]);
  });

  it("count by the owner's own days", () => {
    // Midnight on Christmas Day in Tokyo is still the 24th in UTC.
    const events = between("holidays.ics", "2026-12-24T14:00:00Z", "2026-12-25T15:00:00Z", "Asia/Tokyo");
    expect(allDay(events)).toEqual([["Christmas Day", "2026-12-25", "2026-12-25"]]);
  });
});

describe("timed Events", () => {
  it("land at the right instant whatever zone they are written in", () => {
    const events = between("timetable.ics", "2026-10-19T00:00:00Z", "2026-10-24T00:00:00Z");
    expect(timed(events)).toEqual([
      // 10:00 in New York (EDT, UTC-4).
      ["Call with New York", "2026-10-19T14:00:00.000Z", "2026-10-19T14:30:00.000Z"],
      // 09:00 in London while it is on BST (UTC+1).
      ["Lecture: Distributed systems", "2026-10-20T08:00:00.000Z", "2026-10-20T10:00:00.000Z"],
      // Given in UTC, and running past midnight.
      ["Coursework 1 due", "2026-10-21T23:00:00.000Z", "2026-10-22T01:00:00.000Z"],
      // A floating time is the owner's clock time: 18:00 in London.
      ["Gym", "2026-10-22T17:00:00.000Z", "2026-10-22T18:00:00.000Z"],
      // DTSTART plus DURATION.
      ["Lab: Consensus", "2026-10-23T09:00:00.000Z", "2026-10-23T10:30:00.000Z"],
    ]);
  });

  it("read floating times in whichever zone the owner is in", () => {
    const events = between("timetable.ics", "2026-10-22T00:00:00Z", "2026-10-23T00:00:00Z", "America/New_York");
    expect(timed(events)).toContainEqual(["Gym", "2026-10-22T22:00:00.000Z", "2026-10-22T23:00:00.000Z"]);
  });

  it("keep their clock time across a clock change", () => {
    // The UK's clocks go back on 25 October 2026.
    const events = between("timetable.ics", "2026-10-26T00:00:00Z", "2026-10-31T00:00:00Z");
    expect(timed(events)).toEqual([
      ["Lecture: Distributed systems", "2026-10-27T09:00:00.000Z", "2026-10-27T11:00:00.000Z"],
    ]);
  });

  it("show an Event that started before the range and is still on", () => {
    const events = between("timetable.ics", "2026-10-22T00:00:00Z", "2026-10-22T00:30:00Z");
    expect(timed(events).map(([title]) => title)).toEqual(["Coursework 1 due"]);
  });
});

describe("repeating Events", () => {
  const lectures = (from: string, to: string) =>
    timed(between("timetable.ics", from, to)).filter(([title]) => title.startsWith("Lecture"));

  it("skip an EXDATE", () => {
    expect(lectures("2026-11-09T00:00:00Z", "2026-11-14T00:00:00Z")).toEqual([]);
  });

  it("show a changed occurrence at its new time and title", () => {
    expect(lectures("2026-11-16T00:00:00Z", "2026-11-21T00:00:00Z")).toEqual([
      ["Lecture: Distributed systems (moved)", "2026-11-19T14:00:00.000Z", "2026-11-19T16:00:00.000Z"],
    ]);
  });

  it("skip a cancelled occurrence", () => {
    expect(lectures("2026-11-23T00:00:00Z", "2026-11-28T00:00:00Z")).toEqual([]);
  });

  it("show an occurrence moved into the range from a later week, and not in its old place", () => {
    expect(lectures("2026-11-30T00:00:00Z", "2026-12-05T00:00:00Z")).toEqual([
      ["Lecture: Distributed systems", "2026-12-01T09:00:00.000Z", "2026-12-01T11:00:00.000Z"],
      ["Lecture: Distributed systems (brought forward)", "2026-12-01T16:00:00.000Z", "2026-12-01T17:00:00.000Z"],
    ]);
    expect(lectures("2026-12-07T00:00:00Z", "2026-12-12T00:00:00Z")).toEqual([]);
  });

  it("stop at UNTIL", () => {
    expect(lectures("2026-12-14T00:00:00Z", "2026-12-19T00:00:00Z")).toHaveLength(1);
    expect(lectures("2026-12-21T00:00:00Z", "2027-01-31T00:00:00Z")).toEqual([]);
  });

  it("give each occurrence its own id", () => {
    const events = between("timetable.ics", "2026-10-12T00:00:00Z", "2026-11-01T00:00:00Z");
    const ids = events.map((event) => event.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("use a zone only the calendar defines (an Outlook VTIMEZONE)", () => {
    const standups = timed(between("outlook.ics", "2026-10-23T00:00:00Z", "2026-10-27T00:00:00Z"));
    expect(standups).toEqual([
      // 09:30 in Central Europe on summer time (UTC+2), then on winter time (UTC+1) after 25 October.
      ["Standup", "2026-10-23T07:30:00.000Z", "2026-10-23T07:45:00.000Z"],
      ["Standup", "2026-10-26T08:30:00.000Z", "2026-10-26T08:45:00.000Z"],
    ]);
  });
});

describe("times given in UTC against a zoned start (as Google writes them)", () => {
  const seminars = (from: string, to: string) =>
    timed(between("google.ics", from, to)).filter(([title]) => title.startsWith("Seminar"));

  it("keep the last occurrence an UNTIL in UTC names", () => {
    expect(seminars("2026-11-23T00:00:00Z", "2026-11-28T00:00:00Z")).toEqual([
      ["Seminar", "2026-11-24T08:00:00.000Z", "2026-11-24T09:00:00.000Z"],
    ]);
  });

  it("skip an EXDATE in UTC", () => {
    expect(seminars("2026-11-09T00:00:00Z", "2026-11-14T00:00:00Z")).toEqual([]);
  });

  it("move an occurrence a RECURRENCE-ID in UTC names, leaving no copy behind", () => {
    expect(seminars("2026-11-16T00:00:00Z", "2026-11-21T00:00:00Z")).toEqual([
      ["Seminar (afternoon)", "2026-11-17T14:00:00.000Z", "2026-11-17T15:00:00.000Z"],
    ]);
  });

  it("read an end in a zone of its own", () => {
    const flights = timed(between("google.ics", "2026-11-05T00:00:00Z", "2026-11-06T00:00:00Z"));
    // 10:00 in Berlin (UTC+1) to 13:00 in New York (UTC-5).
    expect(flights).toEqual([["Flight to New York", "2026-11-05T09:00:00.000Z", "2026-11-05T18:00:00.000Z"]]);
  });
});
