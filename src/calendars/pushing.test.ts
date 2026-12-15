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

  describe("changing a Pushed Event", () => {
    const pushedGym = async () => {
      const event = await gym();
      const calendar = await mine();
      await calendars.pushEvent({ eventId: event.id, calendarId: calendar.id, zone: "Europe/London" });
      return { event, calendar, googleEvent: google.accounts[0].calendars[0].events![0] as { id: string; summary: string } };
    };
    const writes = (method: string) =>
      google.requests.filter((request) => request.method === method && request.url.pathname.includes("/events/"));

    it("moves it in Google first, in the owner's zone, then in nexo", async () => {
      const { event, googleEvent } = await pushedGym();

      await calendars.changeEvent({
        eventId: event.id,
        times: { day: "2026-12-23", start: "10:00", end: "11:00" },
        zone: "Europe/London",
      });

      const [patch] = writes("PATCH");
      expect(patch.url.pathname).toBe(`/calendar/v3/calendars/me%40school.test/events/${googleEvent.id}`);
      expect(patch.url.searchParams.get("sendUpdates")).toBe("none");
      expect(patch.payload).toEqual({
        summary: "Gym",
        start: { dateTime: "2026-12-23T10:00:00", timeZone: "Europe/London" },
        end: { dateTime: "2026-12-23T11:00:00", timeZone: "Europe/London" },
      });
      expect(await events.get(event.id)).toMatchObject({ day: "2026-12-23", start: "10:00", end: "11:00" });
    });

    it("renames it in Google too", async () => {
      const { event } = await pushedGym();

      await calendars.changeEvent({ eventId: event.id, title: "Climbing", zone: "Europe/London" });

      expect(writes("PATCH")[0].payload).toMatchObject({ summary: "Climbing" });
      expect((await events.get(event.id)).title).toBe("Climbing");
    });

    it("changes nothing in nexo when Google refuses", async () => {
      const { event } = await pushedGym();
      google.refusing.add("me@school.test");

      await expect(
        calendars.changeEvent({
          eventId: event.id,
          times: { day: "2026-12-23", start: "10:00", end: "11:00" },
          zone: "Europe/London",
        }),
      ).rejects.toBeInstanceOf(calendars.GoogleWriteError);

      expect(await events.get(event.id)).toMatchObject({ day: "2026-12-22", start: "14:00" });
    });

    it("changes a local Event in nexo alone", async () => {
      const event = await gym();

      await calendars.changeEvent({ eventId: event.id, title: "Climbing", zone: "Europe/London" });

      expect(google.requests.some((request) => request.method === "PATCH")).toBe(false);
      expect((await events.get(event.id)).title).toBe("Climbing");
    });

    it("refuses times that are not a span within a day, changing nothing anywhere", async () => {
      const { event } = await pushedGym();

      await expect(
        calendars.changeEvent({ eventId: event.id, times: { day: "2026-12-23", start: "11:00", end: "10:00" }, zone: "Europe/London" }),
      ).rejects.toBeInstanceOf(events.InvalidEventTimeError);

      expect(writes("PATCH")).toEqual([]);
    });

    it("deletes it in Google and in nexo when asked to delete both", async () => {
      const { event } = await pushedGym();

      await calendars.removeEvent({ eventId: event.id, alsoInGoogle: true });

      expect(writes("DELETE")).toHaveLength(1);
      expect(google.accounts[0].calendars[0].events).toEqual([]);
      expect(await events.between("2026-12-22", "2026-12-22")).toEqual([]);
      expect(await calendars.pushed()).toEqual([]);
    });

    it("keeps Google's copy as an ordinary Google Event when only nexo's is deleted", async () => {
      const { event } = await pushedGym();
      await calendars.refresh();

      await calendars.removeEvent({ eventId: event.id, alsoInGoogle: false });

      expect(writes("DELETE")).toEqual([]);
      expect(await calendars.pushed()).toEqual([]);
      expect((await calendars.eventsBetween(...week, "Europe/London")).map((outside) => outside.title)).toEqual(["Gym"]);
    });

    it("keeps the Event and its link when Google refuses to delete", async () => {
      const { event } = await pushedGym();
      google.refusing.add("me@school.test");

      await expect(calendars.removeEvent({ eventId: event.id, alsoInGoogle: true })).rejects.toBeInstanceOf(
        calendars.GoogleWriteError,
      );

      expect(await events.between("2026-12-22", "2026-12-22")).toHaveLength(1);
      expect(await calendars.pushed()).toHaveLength(1);
    });

    it("deletes a local Event as before", async () => {
      const event = await gym();

      const snapshot = await calendars.removeEvent({ eventId: event.id, alsoInGoogle: false });

      expect(snapshot.title).toBe("Gym");
      expect(await events.between("2026-12-22", "2026-12-22")).toEqual([]);
    });
  });

  describe("when the two copies differ", () => {
    const pushedGym = async () => {
      const event = await gym();
      await calendars.pushEvent({ eventId: event.id, calendarId: (await mine()).id, zone: "Europe/London" });
      return { event, googleEvent: google.accounts[0].calendars[0].events![0] as Record<string, unknown> };
    };

    it("follows Google's title and time on the next refresh", async () => {
      const { event, googleEvent } = await pushedGym();
      Object.assign(googleEvent, {
        summary: "Climbing",
        start: { dateTime: "2026-12-23T09:00:00+00:00", timeZone: "Europe/London" },
        end: { dateTime: "2026-12-23T10:30:00+00:00", timeZone: "Europe/London" },
      });

      await calendars.refresh();

      expect(await events.get(event.id)).toMatchObject({ title: "Climbing", day: "2026-12-23", start: "09:00", end: "10:30" });
      expect(await calendars.pushed()).toHaveLength(1);
    });

    it("keeps the Event in nexo, no longer pushed, when it is deleted in Google", async () => {
      const { event } = await pushedGym();
      google.accounts[0].calendars[0].events = [];

      await calendars.refresh();

      expect(await events.get(event.id)).toMatchObject({ title: "Gym", start: "14:00" });
      expect(await calendars.pushed()).toEqual([]);
    });

    it("keeps the Event as it was, no longer pushed, when Google makes it something nexo cannot hold", async () => {
      const { event, googleEvent } = await pushedGym();
      Object.assign(googleEvent, { start: { date: "2026-12-22" }, end: { date: "2026-12-23" } });

      await calendars.refresh();

      expect(await events.get(event.id)).toMatchObject({ day: "2026-12-22", start: "14:00", end: "15:30" });
      expect(await calendars.pushed()).toEqual([]);
    });

    it("does not call an Event deleted when its Calendar could not be read", async () => {
      await pushedGym();
      google.down.add("me@school.test");

      await calendars.refresh();

      expect(await calendars.pushed()).toHaveLength(1);
    });

    it("leaves an Event alone that lies beyond the days nexo keeps", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2028-03-01T09:00:00Z"));
      await pushedGym();
      google.accounts[0].calendars[0].events = [];

      await calendars.refresh();

      expect(await calendars.pushed()).toHaveLength(1);
    });
  });

  it("keeps a Pushed Event in nexo, local only, when its account is disconnected", async () => {
    const event = await gym();
    const calendar = await mine();
    await calendars.pushEvent({ eventId: event.id, calendarId: calendar.id, zone: "Europe/London" });

    await calendars.disconnectAccount(calendar.accountId);

    expect(await events.get(event.id)).toMatchObject({ title: "Gym" });
    expect(await calendars.pushed()).toEqual([]);
  });
});
