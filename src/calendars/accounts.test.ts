import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isVisible } from "@/calendar/visibility";
import { fakeGoogle, FULL_SCOPE, type FakeAccount } from "@/test/fake-google";
import { useTestDatabase } from "@/test/test-database";

type Calendars = typeof import("./calendars");

const REDIRECT = "http://localhost:3000/api/calendar-accounts/google/callback";

const school = (): FakeAccount => ({
  code: "school-code",
  refreshToken: "school-refresh",
  calendars: [
    {
      id: "me@school.test",
      summary: "me@school.test",
      primary: true,
      backgroundColor: "#9fc6e7",
      events: [
        {
          id: "lab",
          summary: "Lab: Consensus",
          location: "Room 4",
          start: { dateTime: "2026-12-22T14:00:00+01:00" },
          end: { dateTime: "2026-12-22T16:00:00+01:00" },
        },
        { id: "gone", status: "cancelled" },
      ],
    },
    {
      id: "holidays@group.test",
      summary: "Holidays",
      summaryOverride: "School holidays",
      backgroundColor: "#7bd148",
      events: [{ id: "break", summary: "Winter break", start: { date: "2026-12-23" }, end: { date: "2026-12-26" } }],
    },
  ],
});

const personal = (): FakeAccount => ({
  code: "personal-code",
  refreshToken: "personal-refresh",
  calendars: [
    {
      id: "me@home.test",
      summary: "me@home.test",
      primary: true,
      backgroundColor: "#d06b64",
      events: [
        { id: "dentist", start: { dateTime: "2026-12-24T09:00:00Z" }, end: { dateTime: "2026-12-24T09:30:00Z" } },
      ],
    },
  ],
});

const christmasWeek = [new Date("2026-12-21T00:00:00Z"), new Date("2026-12-28T00:00:00Z")] as const;

describe("Calendar accounts", () => {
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
    google = fakeGoogle([school(), personal()]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const connect = (code: string) => calendars.connectAccount({ code, redirectUri: REDIRECT });
  const accountCalendars = async () =>
    (await calendars.list()).filter((calendar) => calendar.kind === "account");
  const titles = async () =>
    (await calendars.eventsBetween(...christmasWeek, "Europe/London")).map((event) => event.title).sort();

  it("shows every calendar of a connected account, switched on, and its Events", async () => {
    await connect("school-code");

    const added = await accountCalendars();
    expect(added.map(({ name, account, colour, shown }) => ({ name, account, colour, shown }))).toEqual([
      { name: "me@school.test", account: "me@school.test", colour: "sea", shown: true },
      { name: "School holidays", account: "me@school.test", colour: "moss", shown: true },
    ]);
    const events = await calendars.eventsBetween(...christmasWeek, "Europe/London");
    expect(events).toEqual([
      {
        id: `${added[0].id}:lab`,
        calendarId: added[0].id,
        title: "Lab: Consensus",
        location: "Room 4",
        allDay: false,
        start: "2026-12-22T13:00:00.000Z",
        end: "2026-12-22T15:00:00.000Z",
        // Not organised by the owner, so nexo does not change it.
        editable: false,
      },
      {
        id: `${added[1].id}:break`,
        calendarId: added[1].id,
        title: "Winter break",
        location: null,
        allDay: true,
        day: "2026-12-23",
        lastDay: "2026-12-25",
      },
    ]);
  });

  describe("write access", () => {
    const withRoles = (scope?: string): FakeAccount => {
      const account = school();
      account.scope = scope;
      account.calendars[0].accessRole = "owner";
      account.calendars[1].accessRole = "reader";
      return account;
    };
    const writing = async () =>
      (await accountCalendars()).map((calendar) => (calendar.kind === "account" ? calendar.writable : null));

    it("can write to the Calendars Google lets the owner edit, once the owner granted writing", async () => {
      google = fakeGoogle([withRoles(FULL_SCOPE)]);

      await connect("school-code");

      expect(await writing()).toEqual([true, false]);
      expect((await accountCalendars()).every((calendar) => calendar.kind === "account" && calendar.canWrite)).toBe(true);
    });

    it("connects read-only when the owner leaves writing unticked, still showing every Event", async () => {
      google = fakeGoogle([withRoles()]);

      await connect("school-code");

      expect(await writing()).toEqual([false, false]);
      expect((await accountCalendars()).some((calendar) => calendar.kind === "account" && calendar.canWrite)).toBe(false);
      expect(await titles()).toEqual(["Lab: Consensus", "Winter break"]);
    });

    it("gains writing when the account is connected again with it granted", async () => {
      google = fakeGoogle([withRoles()]);
      await connect("school-code");

      google.accounts[0].scope = FULL_SCOPE;
      await connect("school-code");

      expect(await writing()).toEqual([true, false]);
    });

    it("follows Google when a Calendar stops being editable", async () => {
      google = fakeGoogle([withRoles(FULL_SCOPE)]);
      await connect("school-code");

      google.accounts[0].calendars[0].accessRole = "reader";
      await calendars.refresh();

      expect(await writing()).toEqual([false, false]);
    });
  });

  it("shows two accounts side by side", async () => {
    await connect("school-code");
    await connect("personal-code");

    expect((await accountCalendars()).map((calendar) => calendar.account)).toEqual([
      "me@school.test",
      "me@school.test",
      "me@home.test",
    ]);
    expect(await titles()).toEqual(["Busy", "Lab: Consensus", "Winter break"]);
  });

  it("leaves out Events outside the range asked for", async () => {
    await connect("school-code");

    const after = await calendars.eventsBetween(
      new Date("2026-12-28T00:00:00Z"),
      new Date("2027-01-04T00:00:00Z"),
      "Europe/London",
    );

    expect(after).toEqual([]);
  });

  it("reads every page of a long calendar list and a busy calendar", async () => {
    google = fakeGoogle([school()], { pageSize: 1 });

    await connect("school-code");

    expect(await accountCalendars()).toHaveLength(2);
    expect(await titles()).toEqual(["Lab: Consensus", "Winter break"]);
  });

  it("hides and shows a whole account, keeping each Calendar's own switch", async () => {
    await connect("school-code");
    const [mine, holidays] = await accountCalendars();
    await calendars.setShown(holidays.id, false);
    const visible = async () => (await accountCalendars()).map((calendar) => isVisible(calendar));

    await calendars.setAccountShown(mine.accountId, false);
    await calendars.refresh();
    await connect("school-code");
    expect(await visible()).toEqual([false, false]);

    await calendars.setAccountShown(mine.accountId, true);
    expect(await visible()).toEqual([true, false]);
    await expect(calendars.setAccountShown("nobody", true)).rejects.toThrow("No Calendar");
  });

  it("keeps the owner's colour and switch through a refresh, and follows Google's list and names", async () => {
    await connect("school-code");
    const [mine, holidays] = await accountCalendars();
    await calendars.recolour(mine.id, "plum");
    await calendars.setShown(mine.id, false);

    google.accounts[0].calendars = [
      { ...google.accounts[0].calendars[0], summary: "Timetable", backgroundColor: "#d06b64" },
      { id: "new@group.test", summary: "Exams" },
    ];
    await calendars.refresh();

    const after = await accountCalendars();
    expect(after.map(({ name, colour, shown }) => ({ name, colour, shown }))).toEqual([
      { name: "Timetable", colour: "plum", shown: false },
      { name: "Exams", colour: "clay", shown: true },
    ]);
    expect(after.map((calendar) => calendar.id)).not.toContain(holidays.id);
  });

  it("gets a new access token for each refresh, so it keeps working days later", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-20T09:00:00Z"));
    await connect("school-code");
    google.accounts[0].calendars[0].events = [
      { id: "exam", summary: "Exam", start: { dateTime: "2026-12-26T09:00:00Z" }, end: { dateTime: "2026-12-26T10:00:00Z" } },
    ];

    vi.setSystemTime(new Date("2026-12-23T09:00:00Z"));
    await calendars.refresh({ staleAfterMs: 60_000 });

    expect(google.requests.some((request) => request.body.get("grant_type") === "refresh_token")).toBe(true);
    expect(await titles()).toEqual(["Exam", "Winter break"]);
    const asked = google.requests.findLast(
      (request) => request.url.pathname.endsWith("/events") && request.url.searchParams.get("singleEvents") === "true",
    )!.url.searchParams;
    expect([asked.get("singleEvents"), asked.get("timeMin"), asked.get("timeMax")]).toEqual([
      "true",
      "2026-09-24T09:00:00.000Z",
      "2028-01-27T09:00:00.000Z",
    ]);
  });

  it("does not ask Google again about an account fetched lately", async () => {
    await connect("school-code");
    const asked = google.requests.length;

    await calendars.refresh({ staleAfterMs: 60_000 });

    expect(google.requests).toHaveLength(asked);
  });

  it("keeps the last copy of a calendar that cannot be read, and says so", async () => {
    await connect("school-code");
    google.down.add("me@school.test");

    await calendars.refresh();

    expect(await titles()).toEqual(["Lab: Consensus", "Winter break"]);
    expect((await accountCalendars()).map((calendar) => calendar.failing)).toEqual([true, false]);
  });

  it("keeps the copies and asks to reconnect when Google no longer takes the token", async () => {
    await connect("school-code");
    google.accounts[0].revoked = true;

    await calendars.refresh();

    expect(await titles()).toEqual(["Lab: Consensus", "Winter break"]);
    expect((await accountCalendars()).map(({ failing, reconnect }) => ({ failing, reconnect }))).toEqual([
      { failing: true, reconnect: true },
      { failing: true, reconnect: true },
    ]);

    google.accounts[0].revoked = false;
    await connect("school-code");

    expect(await accountCalendars()).toHaveLength(2);
    expect((await accountCalendars()).some((calendar) => calendar.reconnect || calendar.failing)).toBe(false);
  });

  it("removes an account's Calendars and cached Events on disconnecting, and gives up its access", async () => {
    await connect("school-code");
    await connect("personal-code");
    const [{ accountId }] = await accountCalendars();

    await calendars.disconnectAccount(accountId);

    expect((await accountCalendars()).map((calendar) => calendar.account)).toEqual(["me@home.test"]);
    expect(await titles()).toEqual(["Busy"]);
    const revoked = google.requests.find((request) => request.url.pathname === "/revoke");
    expect(revoked?.body.get("token")).toBe("school-refresh");
  });

  it("shows a connected account's Calendars even if Google fails straight after, so it can be disconnected", async () => {
    google = fakeGoogle([school()], { calendarLists: 1 });

    await connect("school-code");

    expect(await accountCalendars()).toHaveLength(2);
  });

  it("fetches an account once when two refreshes overlap", async () => {
    await connect("school-code");
    const asked = google.requests.length;

    await Promise.all([calendars.refresh(), calendars.refresh()]);

    const tokens = google.requests.slice(asked).filter((request) => request.url.pathname === "/token");
    expect(tokens).toHaveLength(1);
  });

  it("refuses to connect without permission to read calendars, saving nothing", async () => {
    google.accounts[0].scope = "openid";

    await expect(connect("school-code")).rejects.toMatchObject({ reason: "not-allowed" });
    await expect(connect("no-such-code")).rejects.toMatchObject({ reason: "failed" });

    expect(await accountCalendars()).toEqual([]);
  });

  it("never hands a token to the page, and stores it encrypted", async () => {
    await connect("school-code");

    expect(JSON.stringify(await calendars.list())).not.toContain("school-refresh");
    const { getDb } = await import("@/db/client");
    const { calendarAccounts } = await import("@/db/schema");
    const rows = await getDb().select().from(calendarAccounts);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain("school-refresh");
  });
});
