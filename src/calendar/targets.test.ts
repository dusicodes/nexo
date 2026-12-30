import { describe, expect, it } from "vitest";
import type { AccountCalendar, NexoCalendar } from "@/calendars/calendars";
import { defaultTarget, googleTargets, mainGoogleTarget, toGoogleTimes } from "./targets";

describe("the times written to Google", () => {
  it("attaches the owner's zone to nexo's wall-clock times", () => {
    expect(toGoogleTimes({ day: "2026-12-22", start: "14:00", end: "15:30" }, "Europe/London")).toEqual({
      start: { dateTime: "2026-12-22T14:00:00", timeZone: "Europe/London" },
      end: { dateTime: "2026-12-22T15:30:00", timeZone: "Europe/London" },
    });
  });

  it("ends an Event that runs until midnight at the start of the next day", () => {
    expect(toGoogleTimes({ day: "2026-12-31", start: "22:00", end: "24:00" }, "Asia/Tokyo")).toEqual({
      start: { dateTime: "2026-12-31T22:00:00", timeZone: "Asia/Tokyo" },
      end: { dateTime: "2027-01-01T00:00:00", timeZone: "Asia/Tokyo" },
    });
  });
});

const nexo: NexoCalendar = { kind: "nexo", id: "nexo", name: "nexo", colour: "sea", shown: true };
const account = (id: string, over: Partial<AccountCalendar> = {}): AccountCalendar => ({
  kind: "account",
  id,
  name: id,
  colour: "sea",
  shown: true,
  accountId: `account-of-${id}`,
  accountShown: true,
  account: "me@school.test",
  fetchedAt: null,
  failing: false,
  reconnect: false,
  canWrite: true,
  writable: true,
  main: false,
  ...over,
});

describe("the Google calendars a new Event can go to", () => {
  it("are the switched-on, writable ones, in account order, skipping any that need reconnecting", () => {
    const calendars = [
      nexo,
      account("off", { shown: false }),
      account("account-off", { accountShown: false }),
      account("read-only", { writable: false }),
      account("reconnect", { reconnect: true }),
      account("first"),
      account("second"),
    ];

    expect(googleTargets(calendars).map((calendar) => calendar.id)).toEqual(["first", "second"]);
  });
});

describe("the Calendar new Events go to", () => {
  it("is nexo's own when the owner chose it", () => {
    expect(defaultTarget([nexo, account("school")], "nexo")).toEqual({ id: "nexo", fallback: null });
  });

  it("is the Google calendar the owner chose, while it can take new Events", () => {
    expect(defaultTarget([nexo, account("first"), account("school")], "school")).toEqual({ id: "school", fallback: null });
  });

  it("falls back to nexo's own, with the reason, and never to another Google calendar", () => {
    const others = [nexo, account("other")];
    expect(defaultTarget(others, "school")).toEqual({ id: "nexo", fallback: "gone" });
    expect(defaultTarget([...others, account("school", { writable: false })], "school")).toEqual({
      id: "nexo",
      fallback: "read-only",
    });
    expect(defaultTarget([...others, account("school", { reconnect: true })], "school")).toEqual({
      id: "nexo",
      fallback: "reconnect",
    });
    expect(defaultTarget([...others, account("school", { shown: false })], "school")).toEqual({
      id: "nexo",
      fallback: "hidden",
    });
    expect(defaultTarget([...others, account("school", { accountShown: false })], "school")).toEqual({
      id: "nexo",
      fallback: "hidden",
    });
  });
});

describe("the Google calendar the default toggle picks", () => {
  it("is the first account's main calendar", () => {
    expect(mainGoogleTarget([nexo, account("Asignments"), account("me@school.test", { main: true })])?.id).toBe(
      "me@school.test",
    );
  });

  it("is the first writable one when no main calendar can take Events, and none when nothing qualifies", () => {
    expect(mainGoogleTarget([nexo, account("main", { main: true, writable: false }), account("other")])?.id).toBe(
      "other",
    );
    expect(mainGoogleTarget([nexo])).toBeNull();
  });
});
