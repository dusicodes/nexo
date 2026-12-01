import { readFileSync } from "node:fs";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useTestDatabase } from "@/test/test-database";

type Calendars = typeof import("./calendars");

const fixture = (name: string) =>
  readFileSync(new URL(`../calendar/fixtures/${name}`, import.meta.url), "utf8");

const HOLIDAYS = "https://example.test/holidays.ics";
const TIMETABLE = "https://example.test/timetable.ics";

/**
 * A fake web: each link gives a fixture's text, until it is told to fail.
 * Records the links fetched.
 */
function fakeWeb(pages: Record<string, string>) {
  const fetched: string[] = [];
  const down = new Set<string>();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      fetched.push(url);
      if (down.has(url)) {
        throw new TypeError("fetch failed");
      }
      return url in pages
        ? new Response(pages[url], { headers: { "content-type": "text/calendar" } })
        : new Response("Not found", { status: 404 });
    }),
  );
  return { fetched, down, pages };
}

const christmasWeek = [new Date("2026-12-21T00:00:00Z"), new Date("2026-12-28T00:00:00Z")] as const;

describe("Calendars", () => {
  let calendars: Calendars;
  let web: ReturnType<typeof fakeWeb>;

  useTestDatabase();

  beforeAll(async () => {
    calendars = await import("./calendars");
  });

  beforeEach(async () => {
    const { clearCalendars } = await import("@/test/test-database");
    await clearCalendars();
    web = fakeWeb({ [HOLIDAYS]: fixture("holidays.ics"), [TIMETABLE]: fixture("timetable.ics") });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts with nexo's own Calendar, switched on", async () => {
    expect(await calendars.list()).toEqual([
      { kind: "nexo", id: "nexo", name: "nexo", colour: "clay", shown: true },
    ]);
  });

  it("adds a Subscription from a pasted link, with a name and colour, and shows its Events", async () => {
    const added = await calendars.subscribe({ url: ` ${HOLIDAYS} `, name: " Holidays ", colour: "ochre" });

    expect(added).toEqual(
      expect.objectContaining({ name: "Holidays", colour: "ochre", shown: true, url: HOLIDAYS, failing: false }),
    );
    expect((await calendars.list()).map((calendar) => calendar.name)).toEqual(["nexo", "Holidays"]);
    const events = await calendars.eventsBetween(...christmasWeek, "Europe/London");
    expect(events.map((event) => event.title).sort()).toEqual(["Boxing Day", "Christmas Day", "Winter break"]);
    expect(events.every((event) => event.calendarId === added.id)).toBe(true);
  });

  it("names a Subscription after the calendar, or its link, when not told", async () => {
    const holidays = await calendars.subscribe({ url: HOLIDAYS, name: " ", colour: "moss" });
    const timetable = await calendars.subscribe({ url: TIMETABLE, name: "", colour: "sea" });

    expect(holidays.name).toBe("UK holidays");
    expect(timetable.name).toBe("example.test");
  });

  it("reads a webcal:// link as https://", async () => {
    const added = await calendars.subscribe({ url: "webcal://example.test/holidays.ics", name: "", colour: "moss" });

    expect(added.url).toBe(HOLIDAYS);
    expect(web.fetched).toEqual([HOLIDAYS]);
  });

  it("refuses a link that is not a web address, or does not give a calendar, saving nothing", async () => {
    await expect(calendars.subscribe({ url: "file:///etc/passwd", name: "", colour: "moss" })).rejects.toBeInstanceOf(
      calendars.InvalidSubscriptionUrlError,
    );
    await expect(calendars.subscribe({ url: "not a link", name: "", colour: "moss" })).rejects.toBeInstanceOf(
      calendars.InvalidSubscriptionUrlError,
    );
    await expect(calendars.subscribe({ url: "https://example.test/missing.ics", name: "", colour: "moss" })).rejects.toMatchObject({
      reason: "unreachable",
    });
    web.pages["https://example.test/page"] = "<html>Hello</html>";
    await expect(calendars.subscribe({ url: "https://example.test/page", name: "", colour: "moss" })).rejects.toMatchObject({
      reason: "not-a-calendar",
    });

    expect(await calendars.list()).toHaveLength(1);
  });

  it("renames and recolours a Subscription", async () => {
    const { id } = await calendars.subscribe({ url: HOLIDAYS, name: "Holidays", colour: "ochre" });

    await calendars.rename(id, "  Bank holidays ");
    await calendars.recolour(id, "plum");

    expect((await calendars.list())[1]).toEqual(expect.objectContaining({ name: "Bank holidays", colour: "plum" }));
    await expect(calendars.rename(id, " ")).rejects.toBeInstanceOf(calendars.BlankCalendarNameError);
    await expect(calendars.recolour(id, "pink" as never)).rejects.toBeInstanceOf(
      calendars.UnknownCalendarColourError,
    );
  });

  it("recolours nexo's own Calendar and keeps the choice", async () => {
    await calendars.recolour("nexo", "sea");
    expect((await calendars.list())[0]).toEqual(expect.objectContaining({ id: "nexo", colour: "sea" }));

    await calendars.recolour("nexo", "moss");
    expect((await calendars.list())[0]).toEqual(expect.objectContaining({ id: "nexo", colour: "moss" }));
    await expect(calendars.recolour("nexo", "pink" as never)).rejects.toBeInstanceOf(
      calendars.UnknownCalendarColourError,
    );
  });

  it("switches Calendars, nexo's own included, off and on, and keeps the choice", async () => {
    const { id } = await calendars.subscribe({ url: HOLIDAYS, name: "Holidays", colour: "ochre" });

    await calendars.setShown("nexo", false);
    await calendars.setShown(id, false);
    expect((await calendars.list()).map((calendar) => calendar.shown)).toEqual([false, false]);

    await calendars.setShown("nexo", true);
    expect((await calendars.list()).map((calendar) => calendar.shown)).toEqual([true, false]);
  });

  it("removes a Subscription and its Events", async () => {
    const { id } = await calendars.subscribe({ url: HOLIDAYS, name: "Holidays", colour: "ochre" });

    await calendars.unsubscribe(id);

    expect(await calendars.list()).toHaveLength(1);
    expect(await calendars.eventsBetween(...christmasWeek, "Europe/London")).toEqual([]);
    await expect(calendars.unsubscribe(id)).rejects.toBeInstanceOf(calendars.CalendarNotFoundError);
  });

  it("refreshes a Subscription with what its link gives now", async () => {
    await calendars.subscribe({ url: HOLIDAYS, name: "Holidays", colour: "ochre" });
    web.pages[HOLIDAYS] = fixture("holidays.ics").replace("SUMMARY:Boxing Day", "SUMMARY:St Stephen's Day");

    await calendars.refresh();

    const titles = (await calendars.eventsBetween(...christmasWeek, "Europe/London")).map((event) => event.title);
    expect(titles).toContain("St Stephen's Day");
  });

  it("keeps the last copy when a refresh fails, and says so until one works", async () => {
    await calendars.subscribe({ url: HOLIDAYS, name: "Holidays", colour: "ochre" });
    web.down.add(HOLIDAYS);

    await calendars.refresh();

    expect((await calendars.list())[1]).toEqual(expect.objectContaining({ failing: true }));
    expect(await calendars.eventsBetween(...christmasWeek, "Europe/London")).toHaveLength(3);

    web.down.clear();
    await calendars.refresh();
    expect((await calendars.list())[1]).toEqual(expect.objectContaining({ failing: false }));
  });

  it("refuses a calendar larger than any real one, however it is sent", async () => {
    const huge = new ReadableStream({
      start(controller) {
        const chunk = new TextEncoder().encode("X".repeat(1024 * 1024));
        for (let index = 0; index < 11; index++) {
          controller.enqueue(chunk);
        }
        controller.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(huge)));

    await expect(calendars.subscribe({ url: HOLIDAYS, name: "", colour: "moss" })).rejects.toMatchObject({
      reason: "unreachable",
    });
  });

  it("still shows the other Subscriptions when one cached copy cannot be read", async () => {
    const broken = await calendars.subscribe({ url: TIMETABLE, name: "Timetable", colour: "sea" });
    await calendars.subscribe({ url: HOLIDAYS, name: "Holidays", colour: "ochre" });
    const { getDb } = await import("@/db/client");
    const { subscriptions } = await import("@/db/schema");
    const { eq } = await import("drizzle-orm");
    await getDb()
      .update(subscriptions)
      .set({ ics: "garbage", fetchedAt: new Date(Date.now() + 1000) })
      .where(eq(subscriptions.id, broken.id));

    const events = await calendars.eventsBetween(...christmasWeek, "Europe/London");

    expect(events.map((event) => event.title).sort()).toEqual(["Boxing Day", "Christmas Day", "Winter break"]);
  });

  it("refreshes only Subscriptions not tried lately, when asked to", async () => {
    await calendars.subscribe({ url: HOLIDAYS, name: "Holidays", colour: "ochre" });
    web.fetched.length = 0;

    await calendars.refresh({ staleAfterMs: 60_000 });

    expect(web.fetched).toEqual([]);
  });
});
