import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeGoogle, FULL_SCOPE, type FakeAccount } from "@/test/fake-google";
import { useTestDatabase } from "@/test/test-database";

type Calendars = typeof import("./calendars");
type Tasks = typeof import("@/tasks/tasks");

const REDIRECT = "http://localhost:3000/api/calendar-accounts/google/callback";

const school = (): FakeAccount => ({
  code: "school-code",
  refreshToken: "school-refresh",
  scope: FULL_SCOPE,
  calendars: [{ id: "me@school.test", summary: "me@school.test", primary: true, accessRole: "owner", events: [] }],
});

describe("Pushing timed Tasks to Google", () => {
  let calendars: Calendars;
  let tasks: Tasks;
  let google: ReturnType<typeof fakeGoogle>;

  useTestDatabase();

  beforeAll(async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "client-id");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "client-secret");
    vi.stubEnv("BETTER_AUTH_SECRET", "a-test-secret-that-is-long-enough-123");
    vi.stubEnv("ALLOWED_EMAIL", "owner@example.com");
    calendars = await import("./calendars");
    tasks = await import("@/tasks/tasks");
  });

  beforeEach(async () => {
    const { clearCalendars, clearTasks } = await import("@/test/test-database");
    await clearCalendars();
    await clearTasks();
    google = fakeGoogle([school()]);
    await calendars.connectAccount({ code: "school-code", redirectUri: REDIRECT });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const mine = async () => (await calendars.list()).find((calendar) => calendar.kind === "account")!;
  const timed = () => tasks.add("Write essay", "2026-12-22", { start: "09:00", end: "11:00" });
  const googleEvents = () => google.accounts[0].calendars[0].events as Record<string, unknown>[];
  const writes = (method: string) =>
    google.requests.filter((request) => request.method === method && request.url.pathname.includes("/events"));
  const week = [new Date("2026-12-21T00:00:00Z"), new Date("2026-12-28T00:00:00Z")] as const;
  const pushed = async () => {
    const task = await timed();
    await calendars.pushTask({ taskId: task.id, calendarId: (await mine()).id, zone: "Europe/London" });
    return task;
  };

  it("writes the Task's title and Planned time, in the owner's zone, and links the two", async () => {
    const task = await timed();
    const calendar = await mine();

    await calendars.pushTask({ taskId: task.id, calendarId: calendar.id, zone: "Europe/London" });

    expect(writes("POST")[0].payload).toEqual({
      summary: "Write essay",
      start: { dateTime: "2026-12-22T09:00:00", timeZone: "Europe/London" },
      end: { dateTime: "2026-12-22T11:00:00", timeZone: "Europe/London" },
    });
    expect(await calendars.pushed()).toEqual([{ kind: "task", itemId: task.id, calendarId: calendar.id }]);
  });

  it("shows a Pushed Task once, not again as the Google Event it became", async () => {
    await pushed();
    await calendars.refresh();

    expect(googleEvents()).toHaveLength(1);
    expect(await calendars.eventsBetween(...week, "Europe/London")).toEqual([]);
  });

  it("refuses a Task with no Planned time, writing nothing", async () => {
    const task = await tasks.add("Think", "2026-12-22");

    await expect(
      calendars.pushTask({ taskId: task.id, calendarId: (await mine()).id, zone: "Europe/London" }),
    ).rejects.toBeInstanceOf(calendars.TaskNotTimedError);

    expect(writes("POST")).toEqual([]);
  });

  it("moves its Google Event when the Planned time moves, Google first", async () => {
    const task = await pushed();

    await calendars.planTask({
      taskId: task.id,
      plan: { plannedDay: "2026-12-23", plannedTime: { start: "13:00", end: "14:00" } },
      zone: "Europe/London",
      confirmed: true,
    });

    expect(writes("PATCH")[0].payload).toEqual({
      summary: "Write essay",
      start: { dateTime: "2026-12-23T13:00:00", timeZone: "Europe/London" },
      end: { dateTime: "2026-12-23T14:00:00", timeZone: "Europe/London" },
    });
    expect((await tasks.get(task.id)).plannedDay).toBe("2026-12-23");
  });

  it("leaves the Task where it was when Google refuses the move", async () => {
    const task = await pushed();
    google.refusing.add("me@school.test");

    await expect(
      calendars.planTask({
        taskId: task.id,
        plan: { plannedDay: "2026-12-23", plannedTime: { start: "13:00", end: "14:00" } },
        zone: "Europe/London",
        confirmed: true,
      }),
    ).rejects.toBeInstanceOf(calendars.GoogleWriteError);

    expect(await tasks.get(task.id)).toMatchObject({ plannedDay: "2026-12-22", plannedTime: { start: "09:00", end: "11:00" } });
  });

  it("deletes the Google Event, or keeps it, when the Planned time is cleared", async () => {
    const first = await pushed();
    await calendars.planTask({
      taskId: first.id,
      plan: { plannedDay: "2026-12-22", plannedTime: null },
      zone: "Europe/London",
      confirmed: true,
      alsoInGoogle: true,
    });
    expect(googleEvents()).toEqual([]);
    expect((await tasks.get(first.id)).plannedTime).toBeNull();

    const second = await pushed();
    await calendars.planTask({
      taskId: second.id,
      plan: { plannedDay: "2026-12-22", plannedTime: null },
      zone: "Europe/London",
      confirmed: true,
      alsoInGoogle: false,
    });
    expect(googleEvents()).toHaveLength(1);
    expect(await calendars.pushed()).toEqual([]);
  });

  it("will not change a Pushed Task's time unless the owner confirmed it in Google", async () => {
    const task = await pushed();

    await expect(
      calendars.planTask({
        taskId: task.id,
        plan: { plannedDay: "2026-12-23", plannedTime: { start: "13:00", end: "14:00" } },
        zone: "Europe/London",
      }),
    ).rejects.toBeInstanceOf(calendars.ConfirmationNeededError);

    expect(await tasks.get(task.id)).toMatchObject({ plannedDay: "2026-12-22" });
    expect(writes("PATCH")).toEqual([]);
  });

  it("plans a Task that is not pushed without asking Google", async () => {
    const task = await tasks.add("Think", "2026-12-22");

    await calendars.planTask({
      taskId: task.id,
      plan: { plannedDay: "2026-12-23", plannedTime: { start: "13:00", end: "14:00" } },
      zone: "Europe/London",
    });

    expect((await tasks.get(task.id)).plannedDay).toBe("2026-12-23");
    expect(writes("PATCH")).toEqual([]);
  });

  it("leaves its Google Event alone when the Task is ticked done", async () => {
    const task = await pushed();
    const asked = google.requests.length;

    await tasks.complete(task.id, "2026-12-22");

    expect(google.requests).toHaveLength(asked);
    expect(await calendars.pushed()).toHaveLength(1);
  });

  it("deletes the Task and, when asked, its Google Event", async () => {
    const task = await pushed();

    const snapshot = await calendars.removeTask({ taskId: task.id, alsoInGoogle: true });

    expect(snapshot.title).toBe("Write essay");
    expect(googleEvents()).toEqual([]);
    expect(await calendars.pushed()).toEqual([]);
    await expect(tasks.get(task.id)).rejects.toBeInstanceOf(tasks.TaskNotFoundError);
  });

  it("keeps the Google Event as an ordinary one when only the Task is deleted", async () => {
    const task = await pushed();
    await calendars.refresh();

    await calendars.removeTask({ taskId: task.id, alsoInGoogle: false });

    expect(writes("DELETE")).toEqual([]);
    expect((await calendars.eventsBetween(...week, "Europe/London")).map((event) => event.title)).toEqual(["Write essay"]);
  });

  it("follows Google's time on the next refresh, but not its title", async () => {
    const task = await pushed();
    Object.assign(googleEvents()[0], {
      summary: "Something else",
      start: { dateTime: "2026-12-24T15:00:00+00:00", timeZone: "Europe/London" },
      end: { dateTime: "2026-12-24T16:00:00+00:00", timeZone: "Europe/London" },
    });

    await calendars.refresh();

    expect(await tasks.get(task.id)).toMatchObject({
      title: "Write essay",
      plannedDay: "2026-12-24",
      plannedTime: { start: "15:00", end: "16:00" },
    });
    expect(await calendars.pushed()).toHaveLength(1);
  });

  it("keeps the Task, no longer pushed, when its Google Event is deleted", async () => {
    const task = await pushed();
    google.accounts[0].calendars[0].events = [];

    await calendars.refresh();

    expect(await tasks.get(task.id)).toMatchObject({ title: "Write essay" });
    expect(await calendars.pushed()).toEqual([]);
  });
});
