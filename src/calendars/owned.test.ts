import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeGoogle, FULL_SCOPE, type FakeAccount } from "@/test/fake-google";
import { useTestDatabase } from "@/test/test-database";

type Calendars = typeof import("./calendars");

const REDIRECT = "http://localhost:3000/api/calendar-accounts/google/callback";

const dentist = {
  id: "dentist",
  summary: "Dentist",
  organizer: { self: true },
  start: { dateTime: "2026-12-22T09:00:00+00:00", timeZone: "Europe/London" },
  end: { dateTime: "2026-12-22T10:00:00+00:00", timeZone: "Europe/London" },
};
const invitation = {
  id: "invite",
  summary: "Team lunch",
  organizer: { self: false },
  start: { dateTime: "2026-12-22T12:00:00+00:00" },
  end: { dateTime: "2026-12-22T13:00:00+00:00" },
};

const school = (): FakeAccount => ({
  code: "school-code",
  refreshToken: "school-refresh",
  scope: FULL_SCOPE,
  calendars: [
    {
      id: "me@school.test",
      summary: "me@school.test",
      primary: true,
      accessRole: "owner",
      events: [structuredClone(dentist), structuredClone(invitation)],
    },
    { id: "assignments@group.test", summary: "Asignments", accessRole: "owner", events: [] },
    { id: "holidays@group.test", summary: "Holidays", accessRole: "reader", events: [] },
  ],
});

describe("Changing Google Events the owner organises", () => {
  let calendars: Calendars;
  let google: ReturnType<typeof fakeGoogle>;

  useTestDatabase();

  beforeAll(async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
    vi.stubEnv("BETTER_AUTH_SECRET", "a-test-secret-that-is-long-enough-123");
    vi.stubEnv("ALLOWED_EMAIL", "owner@example.com");
    calendars = await import("./calendars");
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

  const week = [new Date("2026-12-21T00:00:00Z"), new Date("2026-12-28T00:00:00Z")] as const;
  const shown = async () => calendars.eventsBetween(...week, "Europe/London");
  const calendarId = async () => (await calendars.list()).find((calendar) => calendar.kind === "account")!.id;
  const calendarNamed = async (name: string) => (await calendars.list()).find((calendar) => calendar.name === name)!.id;
  const writes = (method: string) =>
    google.requests.filter((request) => request.method === method && request.url.pathname.includes("/events/"));

  it("marks only the Events nexo may change", async () => {
    const events = await shown();

    expect(events.map((event) => ({ title: event.title, editable: (event as { editable?: boolean }).editable === true }))).toEqual([
      { title: "Dentist", editable: true },
      { title: "Team lunch", editable: false },
    ]);
  });

  it("moves one in Google, in the owner's zone, and shows it moved at once", async () => {
    await calendars.changeGoogleEvent({
      calendarId: await calendarId(),
      googleEventId: "dentist",
      times: { day: "2026-12-23", start: "14:00", end: "15:00" },
      zone: "Europe/London",
    });

    const [patch] = writes("PATCH");
    expect(patch.url.searchParams.get("sendUpdates")).toBe("none");
    expect(patch.payload).toEqual({
      start: { dateTime: "2026-12-23T14:00:00", timeZone: "Europe/London" },
      end: { dateTime: "2026-12-23T15:00:00", timeZone: "Europe/London" },
    });
    expect((await shown()).find((event) => event.title === "Dentist")).toMatchObject({
      start: "2026-12-23T14:00:00.000Z",
      end: "2026-12-23T15:00:00.000Z",
    });
  });

  it("renames one in Google", async () => {
    await calendars.changeGoogleEvent({
      calendarId: await calendarId(),
      googleEventId: "dentist",
      title: "Dentist (check-up)",
      zone: "Europe/London",
    });

    expect(writes("PATCH")[0].payload).toMatchObject({ summary: "Dentist (check-up)" });
    expect((await shown()).map((event) => event.title)).toContain("Dentist (check-up)");
  });

  it("refuses an Event nexo may not change, sending nothing", async () => {
    await expect(
      calendars.changeGoogleEvent({
        calendarId: await calendarId(),
        googleEventId: "invite",
        times: { day: "2026-12-23", start: "14:00", end: "15:00" },
        zone: "Europe/London",
      }),
    ).rejects.toBeInstanceOf(calendars.NotEditableError);
    await expect(
      calendars.removeGoogleEvent({ calendarId: await calendarId(), googleEventId: "invite", confirmed: true }),
    ).rejects.toBeInstanceOf(calendars.NotEditableError);

    expect(writes("PATCH")).toEqual([]);
    expect(writes("DELETE")).toEqual([]);
  });

  it("leaves the Event where it was when Google refuses", async () => {
    google.refusing.add("me@school.test");

    await expect(
      calendars.changeGoogleEvent({
        calendarId: await calendarId(),
        googleEventId: "dentist",
        times: { day: "2026-12-23", start: "14:00", end: "15:00" },
        zone: "Europe/London",
      }),
    ).rejects.toBeInstanceOf(calendars.GoogleWriteError);

    expect((await shown()).find((event) => event.title === "Dentist")).toMatchObject({ start: "2026-12-22T09:00:00.000Z" });
  });

  it("will not delete one the owner has not confirmed, sending nothing", async () => {
    await expect(
      calendars.removeGoogleEvent({ calendarId: await calendarId(), googleEventId: "dentist", confirmed: false }),
    ).rejects.toBeInstanceOf(calendars.ConfirmationNeededError);

    expect(writes("DELETE")).toEqual([]);
    expect((await shown()).map((event) => event.title)).toContain("Dentist");
  });

  it("deletes one in Google and takes it off the Calendar", async () => {
    await calendars.removeGoogleEvent({ calendarId: await calendarId(), googleEventId: "dentist", confirmed: true });

    expect(writes("DELETE")).toHaveLength(1);
    expect((await shown()).map((event) => event.title)).toEqual(["Team lunch"]);
  });

  describe("making a new Event in a Google calendar", () => {
    const inserts = () =>
      google.requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith("/events"));
    const meeting = { title: " Study block ", times: { day: "2026-12-23", start: "14:00", end: "15:30" } as const };

    it("writes it to the calendar chosen, in the owner's zone, and lists it at once as a Google Event", async () => {
      const id = await calendarNamed("Asignments");

      const made = await calendars.addGoogleEvent({ calendarId: id, ...meeting, zone: "Europe/London" });

      const [insert] = inserts();
      expect(insert.url.pathname).toBe("/calendar/v3/calendars/assignments%40group.test/events");
      expect(insert.payload).toEqual({
        summary: "Study block",
        start: { dateTime: "2026-12-23T14:00:00", timeZone: "Europe/London" },
        end: { dateTime: "2026-12-23T15:30:00", timeZone: "Europe/London" },
      });
      expect(made).toMatchObject({ calendarId: id, title: "Study block", start: "2026-12-23T14:00:00.000Z" });
      expect((await shown()).find((event) => event.title === "Study block")).toMatchObject({
        id: made.id,
        calendarId: id,
        editable: true,
      });
    });

    it("refuses a calendar nexo may not write to, sending nothing", async () => {
      await expect(
        calendars.addGoogleEvent({ calendarId: await calendarNamed("Holidays"), ...meeting, zone: "Europe/London" }),
      ).rejects.toBeInstanceOf(calendars.NotWritableError);
      await expect(
        calendars.addGoogleEvent({ calendarId: "nexo", ...meeting, zone: "Europe/London" }),
      ).rejects.toBeInstanceOf(calendars.NotWritableError);

      expect(inserts()).toEqual([]);
    });

    it("refuses a blank title or times that are not one span of one day", async () => {
      const id = await calendarNamed("Asignments");
      await expect(
        calendars.addGoogleEvent({ calendarId: id, title: " ", times: meeting.times, zone: "Europe/London" }),
      ).rejects.toThrow();
      await expect(
        calendars.addGoogleEvent({
          calendarId: id,
          title: "Late",
          times: { day: "2026-12-23", start: "15:00", end: "14:00" },
          zone: "Europe/London",
        }),
      ).rejects.toThrow();

      expect(inserts()).toEqual([]);
    });

    it("lists nothing new when Google refuses", async () => {
      google.refusing.add("assignments@group.test");

      await expect(
        calendars.addGoogleEvent({ calendarId: await calendarNamed("Asignments"), ...meeting, zone: "Europe/London" }),
      ).rejects.toBeInstanceOf(calendars.GoogleWriteError);

      expect((await shown()).map((event) => event.title)).not.toContain("Study block");
    });
  });

  describe("the Default calendar", () => {
    it("is nexo's own until the owner chooses another", async () => {
      expect(await calendars.defaultCalendar()).toBe("nexo");
    });

    it("can be a Google calendar nexo may write to, and nexo's own again", async () => {
      const id = await calendarNamed("Asignments");

      await calendars.chooseDefaultCalendar(id);
      expect(await calendars.defaultCalendar()).toBe(id);

      await calendars.chooseDefaultCalendar("nexo");
      expect(await calendars.defaultCalendar()).toBe("nexo");
    });

    it("cannot be a calendar nexo may not write to, or one that is not there", async () => {
      await expect(calendars.chooseDefaultCalendar(await calendarNamed("Holidays"))).rejects.toBeInstanceOf(
        calendars.NotWritableError,
      );
      await expect(calendars.chooseDefaultCalendar("nowhere")).rejects.toBeInstanceOf(calendars.CalendarNotFoundError);
      expect(await calendars.defaultCalendar()).toBe("nexo");
    });

    it("marks each account's main calendar", async () => {
      const accountCalendars = (await calendars.list()).filter((calendar) => calendar.kind === "account");

      expect(accountCalendars.map((calendar) => [calendar.name, calendar.main])).toEqual([
        ["me@school.test", true],
        ["Asignments", false],
        ["Holidays", false],
      ]);
    });
  });

  describe("moving an Event to another Calendar", () => {
    const zone = "Europe/London";
    const nexoEvents = async () => (await import("@/events/events")).between("2026-12-21", "2026-12-27");
    const posts = () =>
      google.requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith("/events"));

    it("moves one of nexo's own into a Google calendar, and out of nexo", async () => {
      const own = await (await import("@/events/events")).add({ title: "Gym", day: "2026-12-23", start: "10:00", end: "12:00" });
      const to = await calendarNamed("Asignments");

      const moved = await calendars.moveEvent({ from: { kind: "nexo", eventId: own.id }, to, zone, confirmed: true });

      expect(moved).toMatchObject({ kind: "google", event: { calendarId: to, title: "Gym" } });
      expect(posts()[0].payload).toMatchObject({ start: { dateTime: "2026-12-23T10:00:00", timeZone: zone } });
      expect(await nexoEvents()).toEqual([]);
    });

    it("moves a Google Event into nexo's own, at the same wall-clock time, and out of Google", async () => {
      const moved = await calendars.moveEvent({
        from: { kind: "google", calendarId: await calendarId(), googleEventId: "dentist" },
        to: "nexo",
        zone,
        confirmed: true,
      });

      expect(moved).toMatchObject({ kind: "nexo", event: { title: "Dentist", day: "2026-12-22", start: "09:00", end: "10:00" } });
      expect(writes("DELETE")).toHaveLength(1);
      expect((await shown()).map((event) => event.title)).toEqual(["Team lunch"]);
    });

    it("moves a Google Event between Google calendars", async () => {
      const to = await calendarNamed("Asignments");

      await calendars.moveEvent({
        from: { kind: "google", calendarId: await calendarId(), googleEventId: "dentist" },
        to,
        zone,
        confirmed: true,
      });

      expect(posts()[0].url.pathname).toBe("/calendar/v3/calendars/assignments%40group.test/events");
      expect((await shown()).find((event) => event.title === "Dentist")?.calendarId).toBe(to);
    });

    it("needs the owner's confirmation, and changes nothing without it", async () => {
      await expect(
        calendars.moveEvent({
          from: { kind: "google", calendarId: await calendarId(), googleEventId: "dentist" },
          to: "nexo",
          zone,
          confirmed: false,
        }),
      ).rejects.toBeInstanceOf(calendars.ConfirmationNeededError);

      expect(writes("DELETE")).toEqual([]);
      expect(await nexoEvents()).toEqual([]);
    });

    it("leaves the Event where it was when the new Calendar refuses it", async () => {
      google.refusing.add("assignments@group.test");

      await expect(
        calendars.moveEvent({
          from: { kind: "google", calendarId: await calendarId(), googleEventId: "dentist" },
          to: await calendarNamed("Asignments"),
          zone,
          confirmed: true,
        }),
      ).rejects.toBeInstanceOf(calendars.GoogleWriteError);

      expect(writes("DELETE")).toEqual([]);
      expect((await shown()).map((event) => event.title)).toContain("Dentist");
    });

    it("refuses an Event nexo may not change, or a move to where it already is", async () => {
      await expect(
        calendars.moveEvent({
          from: { kind: "google", calendarId: await calendarId(), googleEventId: "invite" },
          to: "nexo",
          zone,
          confirmed: true,
        }),
      ).rejects.toBeInstanceOf(calendars.NotEditableError);
      await expect(
        calendars.moveEvent({
          from: { kind: "google", calendarId: await calendarId(), googleEventId: "dentist" },
          to: await calendarId(),
          zone,
          confirmed: true,
        }),
      ).rejects.toBeInstanceOf(calendars.SameCalendarError);
    });
  });
});
