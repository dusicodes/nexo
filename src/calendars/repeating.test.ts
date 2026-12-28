import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeGoogle, FULL_SCOPE, instancesOf, type FakeAccount } from "@/test/fake-google";
import { useTestDatabase } from "@/test/test-database";

type Calendars = typeof import("./calendars");

const REDIRECT = "http://localhost:3000/api/calendar-accounts/google/callback";

/** A weekly gym session on Tuesdays from 8 December, organised by the owner alone. */
const gym = {
  id: "gym",
  summary: "Gym",
  organizer: { self: true },
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU"],
  start: { dateTime: "2026-12-08T18:00:00+00:00", timeZone: "Europe/London" },
  end: { dateTime: "2026-12-08T19:00:00+00:00", timeZone: "Europe/London" },
};
/** A fortnightly seminar: a rule the Repeat menu does not offer. */
const seminar = {
  id: "seminar",
  summary: "Seminar",
  organizer: { self: true },
  recurrence: ["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=WE"],
  start: { dateTime: "2026-12-09T10:00:00+00:00", timeZone: "Europe/London" },
  end: { dateTime: "2026-12-09T11:00:00+00:00", timeZone: "Europe/London" },
};
/** A weekly meeting with a guest, which stays read-only. */
const standup = {
  id: "standup",
  summary: "Standup",
  organizer: { self: true },
  attendees: [{ self: true }, { email: "friend@example.com" }],
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO"],
  start: { dateTime: "2026-12-07T09:00:00+00:00" },
  end: { dateTime: "2026-12-07T09:15:00+00:00" },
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
      events: [gym, seminar, standup].flatMap((series) => [structuredClone(series), ...instancesOf(structuredClone(series))]),
    },
    { id: "assignments@group.test", summary: "Asignments", accessRole: "owner", events: [] },
  ],
});

describe("Repeating Google Events (issue #53)", () => {
  let calendars: Calendars;
  let google: ReturnType<typeof fakeGoogle>;
  const zone = "Europe/London";

  useTestDatabase();

  beforeAll(async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
    vi.stubEnv("BETTER_AUTH_SECRET", "a-test-secret-that-is-long-enough-123");
    vi.stubEnv("ALLOWED_EMAIL", "owner@example.com");
    calendars = await import("./calendars");
  });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T09:00:00Z"));
    const { clearCalendars, clearEvents } = await import("@/test/test-database");
    await clearCalendars();
    await clearEvents();
    google = fakeGoogle([school()]);
    await calendars.connectAccount({ code: "school-code", redirectUri: REDIRECT });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Monday 21 to Sunday 27 December, or the weeks asked for. */
  const shown = async (from = "2026-12-21", to = "2026-12-28") =>
    (await calendars.eventsBetween(new Date(`${from}T00:00:00Z`), new Date(`${to}T00:00:00Z`), zone)).map(
      (event) => ({
        id: event.id.slice(event.calendarId.length + 1),
        title: event.title,
        start: event.allDay ? event.day : event.start,
        editable: !event.allDay && event.editable === true,
      }),
    );
  const calendarId = async () => (await calendars.list()).find((calendar) => calendar.name === "me@school.test")!.id;
  const calendarNamed = async (name: string) => (await calendars.list()).find((calendar) => calendar.name === name)!.id;
  const writes = (method: string) =>
    google.requests.filter((request) => request.method === method && request.url.pathname.includes("/events"));
  const pathOf = (request: { url: URL }) => decodeURIComponent(request.url.pathname.split("/events/")[1] ?? "");

  it("shows each occurrence, editable unless it has guests, with how it repeats", async () => {
    expect(await shown()).toEqual([
      { id: "gym_20261222", title: "Gym", start: "2026-12-22T18:00:00.000Z", editable: true },
      { id: "seminar_20261223", title: "Seminar", start: "2026-12-23T10:00:00.000Z", editable: true },
      { id: "standup_20261221", title: "Standup", start: "2026-12-21T09:00:00.000Z", editable: false },
    ]);
    const [occurrence] = await calendars.eventsBetween(new Date("2026-12-22T00:00:00Z"), new Date("2026-12-23T00:00:00Z"), zone);
    expect(occurrence).toMatchObject({ series: { id: "gym", rule: "FREQ=WEEKLY;BYDAY=TU", firstDay: "2026-12-08" } });
  });

  it("makes a new repeating Event with Google's RRULE, and shows its occurrences at once", async () => {
    const id = await calendarNamed("Asignments");

    const made = await calendars.addGoogleEvent({
      calendarId: id,
      title: "Study",
      times: { day: "2026-12-21", start: "14:00", end: "15:00" },
      zone,
      repeat: "weekdays",
    });

    expect(writes("POST")[0].payload).toMatchObject({ recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR"] });
    expect(made).toMatchObject({ title: "Study", series: { rule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" } });
    expect((await shown()).filter((event) => event.title === "Study")).toHaveLength(5);
  });

  it("moves or renames only one occurrence", async () => {
    await calendars.changeGoogleEvent({
      calendarId: await calendarId(),
      googleEventId: "gym_20261222",
      times: { day: "2026-12-23", start: "07:00", end: "08:00" },
      title: "Swim",
      zone,
      scope: "this",
    });

    expect(writes("PATCH").map(pathOf)).toEqual(["gym_20261222"]);
    expect((await shown("2026-12-21", "2027-01-04")).filter((event) => event.id.startsWith("gym"))).toEqual([
      { id: "gym_20261222", title: "Swim", start: "2026-12-23T07:00:00.000Z", editable: true },
      { id: "gym_20261229", title: "Gym", start: "2026-12-29T18:00:00.000Z", editable: true },
    ]);
  });

  it("moves every occurrence by as many days as one moved, and repeats on the new weekday", async () => {
    await calendars.changeGoogleEvent({
      calendarId: await calendarId(),
      googleEventId: "gym_20261222",
      times: { day: "2026-12-23", start: "07:00", end: "08:00" },
      zone,
      scope: "all",
    });

    const [patch] = writes("PATCH");
    expect(pathOf(patch)).toBe("gym");
    expect(patch.payload).toEqual({
      start: { dateTime: "2026-12-09T07:00:00", timeZone: zone },
      end: { dateTime: "2026-12-09T08:00:00", timeZone: zone },
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=WE"],
    });
    expect((await shown("2026-12-21", "2027-01-04")).filter((event) => event.title === "Gym").map((event) => event.start)).toEqual([
      "2026-12-23T07:00:00",
      "2026-12-30T07:00:00",
    ].map((time) => expect.stringContaining(time.slice(0, 13))));
  });

  it("renames every occurrence", async () => {
    await calendars.changeGoogleEvent({
      calendarId: await calendarId(),
      googleEventId: "gym_20261222",
      title: "Lift",
      zone,
      scope: "all",
    });

    expect(writes("PATCH").map((request) => [pathOf(request), request.payload])).toEqual([["gym", { summary: "Lift" }]]);
    expect((await shown("2026-12-21", "2027-01-04")).filter((event) => event.id.startsWith("gym")).map((event) => event.title)).toEqual([
      "Lift",
      "Lift",
    ]);
  });

  it("moves a custom repeat's occurrences to other days, its weekdays following", async () => {
    await calendars.changeGoogleEvent({
      calendarId: await calendarId(),
      googleEventId: "seminar_20261223",
      times: { day: "2026-12-24", start: "10:00", end: "11:00" },
      zone,
      scope: "all",
    });
    expect(writes("PATCH")[0].payload).toMatchObject({ recurrence: ["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TH"] });
  });

  it("keeps a rule nexo cannot read on its days: its occurrences can change time, not day", async () => {
    const calendar = google.accounts[0].calendars[0];
    const series = calendar.events!.find((event) => event.id === "seminar")!;
    series.recurrence = ["RRULE:FREQ=WEEKLY;BYDAY=WE;BYSETPOS=1"];
    await calendars.refresh();

    await expect(
      calendars.changeGoogleEvent({
        calendarId: await calendarId(),
        googleEventId: "seminar_20261223",
        times: { day: "2026-12-24", start: "10:00", end: "11:00" },
        zone,
        scope: "all",
      }),
    ).rejects.toBeInstanceOf(calendars.CannotMoveSeriesError);
    expect(writes("PATCH")).toEqual([]);
  });

  it("makes a new Event with a custom repeat, its end day written for Google in the owner's zone", async () => {
    await calendars.addGoogleEvent({
      calendarId: await calendarNamed("Asignments"),
      title: "Lab",
      times: { day: "2026-12-21", start: "14:00", end: "15:00" },
      zone: "America/Los_Angeles",
      repeat: { kind: "custom", every: 1, unit: "week", weekdays: ["MO", "TH"], monthly: "date", ends: { kind: "on", day: "2027-01-31" } },
    });

    expect(writes("POST")[0].payload).toMatchObject({
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO,TH;UNTIL=20270201T075959Z"],
    });
  });

  it("refuses a malformed custom repeat, sending nothing", async () => {
    await expect(
      calendars.addGoogleEvent({
        calendarId: await calendarNamed("Asignments"),
        title: "Lab",
        times: { day: "2026-12-21", start: "14:00", end: "15:00" },
        zone,
        repeat: { kind: "custom", every: 2, unit: "week", weekdays: [], monthly: "date", ends: { kind: "never" } },
      }),
    ).rejects.toBeInstanceOf(calendars.InvalidRepeatError);
    expect(writes("POST")).toEqual([]);
  });

  it("deletes only one occurrence, or every one, once confirmed", async () => {
    await calendars.removeGoogleEvent({ calendarId: await calendarId(), googleEventId: "gym_20261222", confirmed: true, scope: "this" });
    expect(writes("DELETE").map(pathOf)).toEqual(["gym_20261222"]);
    expect((await shown("2026-12-21", "2027-01-04")).map((event) => event.id)).toContain("gym_20261229");

    await calendars.removeGoogleEvent({ calendarId: await calendarId(), googleEventId: "gym_20261229", confirmed: true, scope: "all" });
    expect(writes("DELETE").map(pathOf)).toEqual(["gym_20261222", "gym"]);
    expect((await shown("2026-12-21", "2027-01-04")).map((event) => event.title)).not.toContain("Gym");
  });

  it("refuses to change a repeating Event with guests", async () => {
    await expect(
      calendars.changeGoogleEvent({ calendarId: await calendarId(), googleEventId: "standup_20261221", title: "Sync", zone, scope: "all" }),
    ).rejects.toBeInstanceOf(calendars.NotEditableError);
    expect(writes("PATCH")).toEqual([]);
  });

  it("makes a single Event repeat, changes its repeat, and stops it once confirmed", async () => {
    const id = await calendarNamed("Asignments");
    const made = await calendars.addGoogleEvent({
      calendarId: id,
      title: "Study",
      times: { day: "2026-12-22", start: "14:00", end: "15:00" },
      zone,
    });
    const googleId = made.id.slice(id.length + 1);

    await calendars.setGoogleRepeat({ calendarId: id, googleEventId: googleId, repeat: "daily", zone, confirmed: false });
    expect(writes("PATCH").at(-1)!.payload).toEqual({ recurrence: ["RRULE:FREQ=DAILY"] });
    expect((await shown()).filter((event) => event.title === "Study")).toHaveLength(6);

    const occurrence = `${googleId}_20261224`;
    await expect(
      calendars.setGoogleRepeat({ calendarId: id, googleEventId: occurrence, repeat: "none", zone, confirmed: false }),
    ).rejects.toBeInstanceOf(calendars.ConfirmationNeededError);
    await calendars.setGoogleRepeat({ calendarId: id, googleEventId: occurrence, repeat: "none", zone, confirmed: true });
    expect(writes("PATCH").at(-1)!.payload).toEqual({ recurrence: [] });
    expect((await shown()).filter((event) => event.title === "Study")).toEqual([
      { id: googleId, title: "Study", start: expect.stringContaining("2026-12-22"), editable: true },
    ]);
  });

  describe("moving a repeating Event to another calendar", () => {
    type Events = typeof import("@/events/events");
    let events: Events;

    beforeAll(async () => {
      events = await import("@/events/events");
    });

    it("moves a nexo series whole to Google, with its rule and its cancelled occurrences", async () => {
      const made = await events.add({ title: "Run", day: "2026-12-21", start: "07:00", end: "08:00", repeat: "daily" });
      await events.delete(`${made.series!.id}/2026-12-23`, "this");
      const to = await calendarNamed("Asignments");

      const moved = await calendars.moveEvent({
        from: { kind: "nexo", eventId: `${made.series!.id}/2026-12-22` },
        to,
        zone,
        confirmed: true,
      });

      expect(writes("POST")[0].payload).toMatchObject({
        start: { dateTime: "2026-12-21T07:00:00", timeZone: zone },
        recurrence: ["RRULE:FREQ=DAILY", "EXDATE;TZID=Europe/London:20261223T070000"],
      });
      expect(moved).toMatchObject({ kind: "google", event: { title: "Run" } });
      expect(await events.between("2026-12-01", "2027-01-31")).toEqual([]);
    });

    it("moves a Google series whole into nexo, keeping a deleted and a changed occurrence", async () => {
      const id = await calendarId();
      await calendars.removeGoogleEvent({ calendarId: id, googleEventId: "gym_20261229", confirmed: true, scope: "this" });
      await calendars.changeGoogleEvent({
        calendarId: id,
        googleEventId: "gym_20261222",
        title: "Swim",
        times: { day: "2026-12-22", start: "07:00", end: "08:00" },
        zone,
        scope: "this",
      });

      await calendars.moveEvent({ from: { kind: "google", calendarId: id, googleEventId: "gym_20261222" }, to: "nexo", zone, confirmed: true });

      expect(writes("DELETE").map(pathOf)).toEqual(["gym_20261229", "gym"]);
      expect((await shown("2026-12-14", "2027-01-11")).map((event) => event.title)).not.toContain("Gym");
      expect(
        (await events.between("2026-12-14", "2027-01-10")).map(({ title, day, start }) => ({ title, day, start })),
      ).toEqual([
        { title: "Gym", day: "2026-12-15", start: "18:00" },
        { title: "Swim", day: "2026-12-22", start: "07:00" },
        { title: "Gym", day: "2027-01-05", start: "18:00" },
      ]);
    });

    it("moves a Google series whole to another Google calendar with its rule lines", async () => {
      await calendars.moveEvent({
        from: { kind: "google", calendarId: await calendarId(), googleEventId: "gym_20261222" },
        to: await calendarNamed("Asignments"),
        zone,
        confirmed: true,
      });

      expect(writes("POST")[0].payload).toMatchObject({ summary: "Gym", recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU"] });
      expect(writes("DELETE").map(pathOf)).toEqual(["gym"]);
    });
  });
});
