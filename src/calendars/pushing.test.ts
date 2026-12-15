import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeGoogle, FULL_SCOPE, type FakeAccount } from "@/test/fake-google";
import { useTestDatabase } from "@/test/test-database";

type Calendars = typeof import("./calendars");
type Events = typeof import("@/events/events");

const REDIRECT = "http://localhost:3000/api/calendar-accounts/google/callback";

const school = (scope: string | undefined = FULL_SCOPE): FakeAccount => ({
  code: "school-code",
  refreshToken: "school-refresh",
  scope,
  calendars: [
    { id: "me@school.test", summary: "me@school.test", primary: true, accessRole: "owner", events: [] },
    { id: "holidays@group.test", summary: "Holidays", accessRole: "reader", events: [] },
  ],
});

describe("Pushing Events to Google", () => {
  let calendars: Calendars;
  let events: Events;
  let google: ReturnType<typeof fakeGoogle>;

  useTestDatabase();

  beforeAll(async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
    vi.stubEnv("BETTER_AUTH_SECRET", "a-test-secret-that-is-long-enough-123");
    vi.stubEnv("ALLOWED_EMAIL", "owner@example.com");
    calendars = await import("./calendars");
    events = await import("@/events/events");
  });

  beforeEach(async () => {
    const { clearCalendars, clearEvents } = await import("@/test/test-database");
    await clearCalendars();
    await clearEvents();
    google = fakeGoogle([school()]);
    await calendars.connectAccount({ code: "school-code", redirectUri: REDIRECT });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const accountCalendars = async () => (await calendars.list()).filter((calendar) => calendar.kind === "account");
  const mine = async () => (await accountCalendars())[0];
  const holidays = async () => (await accountCalendars())[1];
  const gym = () => events.add({ title: "Gym", day: "2026-12-22", start: "14:00", end: "15:30" });
  const week = [new Date("2026-12-21T00:00:00Z"), new Date("2026-12-28T00:00:00Z")] as const;

  it("writes the Event to the Calendar with the owner's zone, without telling anyone else", async () => {
    const event = await gym();

    await calendars.pushEvent({ eventId: event.id, calendarId: (await mine()).id, zone: "Europe/London" });

    const insert = google.requests.find((request) => request.method === "POST" && request.url.pathname.endsWith("/events"));
    expect(insert?.url.pathname).toBe("/calendar/v3/calendars/me%40school.test/events");
    expect(insert?.url.searchParams.get("sendUpdates")).toBe("none");
    expect(insert?.payload).toEqual({
      summary: "Gym",
      start: { dateTime: "2026-12-22T14:00:00", timeZone: "Europe/London" },
      end: { dateTime: "2026-12-22T15:30:00", timeZone: "Europe/London" },
    });
    expect(google.accounts[0].calendars[0].events).toHaveLength(1);
  });

  it("links the Event to its Google Event and shows it once after Google's copy is fetched", async () => {
    const event = await gym();
    const calendar = await mine();

    await calendars.pushEvent({ eventId: event.id, calendarId: calendar.id, zone: "Europe/London" });
    await calendars.refresh();

    expect(await calendars.pushed()).toEqual([{ kind: "event", itemId: event.id, calendarId: calendar.id }]);
    expect(await calendars.eventsBetween(...week, "Europe/London")).toEqual([]);
    expect(google.accounts[0].calendars[0].events).toHaveLength(1);
  });

  it("refuses an Event that is already pushed, writing nothing more", async () => {
    const event = await gym();
    const calendar = await mine();
    await calendars.pushEvent({ eventId: event.id, calendarId: calendar.id, zone: "Europe/London" });

    await expect(
      calendars.pushEvent({ eventId: event.id, calendarId: calendar.id, zone: "Europe/London" }),
    ).rejects.toBeInstanceOf(calendars.AlreadyPushedError);

    expect(google.accounts[0].calendars[0].events).toHaveLength(1);
  });

  it("refuses a Calendar the owner cannot edit, and an account that was connected read-only, writing nothing", async () => {
    const event = await gym();

    await expect(
      calendars.pushEvent({ eventId: event.id, calendarId: (await holidays()).id, zone: "Europe/London" }),
    ).rejects.toBeInstanceOf(calendars.NotWritableError);

    google = fakeGoogle([school("https://www.googleapis.com/auth/calendar.readonly")]);
    await calendars.connectAccount({ code: "school-code", redirectUri: REDIRECT });
    await expect(
      calendars.pushEvent({ eventId: event.id, calendarId: (await mine()).id, zone: "Europe/London" }),
    ).rejects.toBeInstanceOf(calendars.NotWritableError);

    expect(google.requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith("/events"))).toEqual([]);
    expect(await calendars.pushed()).toEqual([]);
  });

  it("keeps the Event in nexo, unlinked, when Google refuses the write", async () => {
    const event = await gym();
    google.refusing.add("me@school.test");

    await expect(
      calendars.pushEvent({ eventId: event.id, calendarId: (await mine()).id, zone: "Europe/London" }),
    ).rejects.toBeInstanceOf(calendars.GoogleWriteError);

    expect(await calendars.pushed()).toEqual([]);
    expect(await events.between("2026-12-22", "2026-12-22")).toHaveLength(1);
  });

  it("asks to reconnect the account when Google no longer takes its token", async () => {
    const event = await gym();
    google.accounts[0].revoked = true;

    await expect(
      calendars.pushEvent({ eventId: event.id, calendarId: (await mine()).id, zone: "Europe/London" }),
    ).rejects.toBeInstanceOf(calendars.GoogleWriteError);

    expect((await mine()).reconnect).toBe(true);
    expect(await calendars.pushed()).toEqual([]);
  });

  it("says when the Event or Calendar is not there", async () => {
    const event = await gym();

    await expect(
      calendars.pushEvent({ eventId: "nobody", calendarId: (await mine()).id, zone: "Europe/London" }),
    ).rejects.toBeInstanceOf(events.EventNotFoundError);
    await expect(
      calendars.pushEvent({ eventId: event.id, calendarId: "nowhere", zone: "Europe/London" }),
    ).rejects.toBeInstanceOf(calendars.NotWritableError);
  });
});
