import { describe, expect, it } from "vitest";
import type { AccountCalendar, NexoCalendar, OwnerCalendar } from "@/calendars/calendars";
import { pickTarget, toGoogleTimes } from "./push";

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
  ...over,
});

describe("where a new Event goes", () => {
  const target = (calendars: OwnerCalendar[]) => pickTarget(calendars)?.id ?? null;

  it("is the first Google Calendar that is switched on and writable, in account order", () => {
    expect(target([nexo, account("first"), account("second")])).toBe("first");
  });

  it("skips Calendars that are switched off, in a switched-off account, read-only, or need reconnecting", () => {
    const calendars = [
      nexo,
      account("off", { shown: false }),
      account("account-off", { accountShown: false }),
      account("read-only", { writable: false }),
      account("reconnect", { reconnect: true }),
      account("right"),
    ];

    expect(target(calendars)).toBe("right");
  });

  it("is nowhere when no Google Calendar qualifies, so the Event stays in nexo only", () => {
    expect(target([nexo, account("off", { shown: false })])).toBeNull();
    expect(target([nexo])).toBeNull();
  });
});
