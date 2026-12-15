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
    const { clearCalendars } = await import("@/test/test-database");
    await clearCalendars();
    google = fakeGoogle([school()]);
    await calendars.connectAccount({ code: "school-code", redirectUri: REDIRECT });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const week = [new Date("2026-12-21T00:00:00Z"), new Date("2026-12-28T00:00:00Z")] as const;
  const shown = async () => calendars.eventsBetween(...week, "Europe/London");
  const calendarId = async () => (await calendars.list()).find((calendar) => calendar.kind === "account")!.id;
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
      calendars.removeGoogleEvent({ calendarId: await calendarId(), googleEventId: "invite" }),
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

  it("deletes one in Google and takes it off the Calendar", async () => {
    await calendars.removeGoogleEvent({ calendarId: await calendarId(), googleEventId: "dentist" });

    expect(writes("DELETE")).toHaveLength(1);
    expect((await shown()).map((event) => event.title)).toEqual(["Team lunch"]);
  });
});
