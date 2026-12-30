import { describe, expect, it } from "vitest";
import type { GoogleEvent } from "@/calendars/google";
import { nexoTimesFromGoogle } from "./google-events";

const timed = (start: string, end: string, extra: Partial<GoogleEvent> = {}): GoogleEvent => ({
  id: "g1",
  summary: "Gym",
  start: { dateTime: start },
  end: { dateTime: end },
  ...extra,
});

describe("a Google Event read back as nexo's own times", () => {
  it("is the Event's day and wall-clock span in the zone it was written in", () => {
    const event = timed("2026-12-22T14:00:00+00:00", "2026-12-22T15:30:00+00:00");

    expect(nexoTimesFromGoogle(event, "Europe/London")).toEqual({
      title: "Gym",
      day: "2026-12-22",
      start: "14:00",
      end: "15:30",
    });
  });

  it("uses the zone Google names for the Event, not the one nexo remembers", () => {
    const event = timed("2026-12-22T14:00:00+09:00", "2026-12-22T15:00:00+09:00");
    event.start!.timeZone = "Asia/Tokyo";

    expect(nexoTimesFromGoogle(event, "Europe/London")).toMatchObject({ day: "2026-12-22", start: "14:00", end: "15:00" });
  });

  it("ends an Event that runs to midnight at 24:00", () => {
    const event = timed("2026-12-22T22:00:00+00:00", "2026-12-23T00:00:00+00:00");

    expect(nexoTimesFromGoogle(event, "Europe/London")).toMatchObject({ day: "2026-12-22", start: "22:00", end: "24:00" });
  });

  it("is nothing for what nexo cannot hold: all-day, past midnight, or several days", () => {
    expect(nexoTimesFromGoogle({ id: "g", start: { date: "2026-12-22" }, end: { date: "2026-12-23" } }, "Europe/London")).toBeNull();
    expect(nexoTimesFromGoogle(timed("2026-12-22T22:00:00+00:00", "2026-12-23T01:00:00+00:00"), "Europe/London")).toBeNull();
    expect(nexoTimesFromGoogle(timed("2026-12-22T09:00:00+00:00", "2026-12-24T09:00:00+00:00"), "Europe/London")).toBeNull();
  });

  it("leaves the title out when Google has none", () => {
    expect(
      nexoTimesFromGoogle(timed("2026-12-22T09:00:00+00:00", "2026-12-22T10:00:00+00:00", { summary: undefined }), "Europe/London")?.title,
    ).toBeNull();
  });
});
