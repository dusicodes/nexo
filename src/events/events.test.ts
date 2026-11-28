import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDatabase } from "@/test/test-database";

type Events = typeof import("./events");

describe("Events", () => {
  let events: Events;

  useTestDatabase();

  beforeAll(async () => {
    events = await import("./events");
  });

  beforeEach(async () => {
    const { clearEvents } = await import("@/test/test-database");
    await clearEvents();
  });

  it("lists an Event added on a day on that day", async () => {
    await events.add({ title: "Gym", day: "2026-11-30", start: "10:00", end: "12:00" });

    expect(await events.between("2026-11-30", "2026-11-30")).toEqual([
      expect.objectContaining({ title: "Gym", day: "2026-11-30", start: "10:00", end: "12:00" }),
    ]);
  });

  it("lists the Events of the asked days only, by day and then start", async () => {
    await events.add({ title: "Lunch", day: "2026-12-01", start: "12:30", end: "13:30" });
    await events.add({ title: "Standup", day: "2026-12-01", start: "09:00", end: "09:15" });
    await events.add({ title: "Gym", day: "2026-11-30", start: "18:00", end: "19:00" });
    await events.add({ title: "Next week", day: "2026-12-07", start: "09:00", end: "10:00" });

    const shown = await events.between("2026-11-30", "2026-12-06");

    expect(shown.map((event) => event.title)).toEqual(["Gym", "Standup", "Lunch"]);
  });

  it("trims the title and refuses a blank one", async () => {
    const event = await events.add({ title: "  Gym ", day: "2026-11-30", start: "10:00", end: "11:00" });
    expect(event.title).toBe("Gym");

    await expect(
      events.add({ title: "  ", day: "2026-11-30", start: "10:00", end: "11:00" }),
    ).rejects.toBeInstanceOf(events.BlankEventTitleError);
  });

  it("refuses times that are not a same-day span of wall-clock times, saving nothing", async () => {
    for (const times of [
      { day: "2026-02-30", start: "10:00", end: "11:00" },
      { day: "2026-11-30", start: "9:00", end: "11:00" },
      { day: "2026-11-30", start: "10:00", end: "25:00" },
      { day: "2026-11-30", start: "10:60", end: "11:00" },
      { day: "2026-11-30", start: "11:00", end: "11:00" },
      { day: "2026-11-30", start: "11:00", end: "10:00" },
      { day: "2026-11-30", start: "24:00", end: "24:00" },
    ]) {
      await expect(events.add({ title: "Gym", ...times })).rejects.toBeInstanceOf(
        events.InvalidEventTimeError,
      );
    }

    expect(await events.between("2026-11-01", "2026-12-31")).toEqual([]);
  });

  it("lets an Event run until midnight", async () => {
    const event = await events.add({ title: "Party", day: "2026-12-31", start: "20:00", end: "24:00" });

    expect(event).toMatchObject({ start: "20:00", end: "24:00" });
  });

  it("refuses to list days that are not local dates", async () => {
    await expect(events.between("30/11/2026", "2026-12-06")).rejects.toThrow("Not a local date");
  });

  it("renames an Event, trimming the title and refusing a blank one", async () => {
    const event = await events.add({ title: "Gim", day: "2026-11-30", start: "10:00", end: "11:00" });

    expect((await events.rename(event.id, " Gym ")).title).toBe("Gym");
    await expect(events.rename(event.id, " ")).rejects.toBeInstanceOf(events.BlankEventTitleError);

    expect((await events.between("2026-11-30", "2026-11-30")).map((shown) => shown.title)).toEqual([
      "Gym",
    ]);
  });

  it("moves an Event to another day and time, keeping its title", async () => {
    const event = await events.add({ title: "Gym", day: "2026-11-30", start: "10:00", end: "12:00" });

    await events.reschedule(event.id, { day: "2026-12-02", start: "17:15", end: "19:15" });

    expect(await events.between("2026-11-30", "2026-12-06")).toEqual([
      { id: event.id, title: "Gym", day: "2026-12-02", start: "17:15", end: "19:15" },
    ]);
  });

  it("refuses to reschedule an Event to times that are not a same-day span", async () => {
    const event = await events.add({ title: "Gym", day: "2026-11-30", start: "10:00", end: "12:00" });

    await expect(
      events.reschedule(event.id, { day: "2026-11-30", start: "12:00", end: "10:00" }),
    ).rejects.toBeInstanceOf(events.InvalidEventTimeError);

    expect((await events.between("2026-11-30", "2026-11-30"))[0]).toMatchObject({
      start: "10:00",
      end: "12:00",
    });
  });

  it("refuses to change an Event that does not exist", async () => {
    await expect(events.rename("no-such-event", "Gym")).rejects.toBeInstanceOf(
      events.EventNotFoundError,
    );
    await expect(
      events.reschedule("no-such-event", { day: "2026-11-30", start: "10:00", end: "11:00" }),
    ).rejects.toBeInstanceOf(events.EventNotFoundError);
  });

  it("deletes an Event and restores it identically from its snapshot", async () => {
    await events.add({ title: "Keep", day: "2026-11-30", start: "08:00", end: "09:00" });
    const doomed = await events.add({ title: "Gym", day: "2026-11-30", start: "10:00", end: "12:00" });
    const before = await events.between("2026-11-30", "2026-11-30");

    const snapshot = await events.delete(doomed.id);
    expect((await events.between("2026-11-30", "2026-11-30")).map((shown) => shown.title)).toEqual([
      "Keep",
    ]);

    await events.restore(snapshot);
    expect(await events.between("2026-11-30", "2026-11-30")).toEqual(before);
    // The snapshot carries every stored field, so deleting again gives the same one.
    expect(await events.delete(doomed.id)).toEqual(snapshot);
  });

  it("refuses to delete an Event that does not exist", async () => {
    await expect(events.delete("no-such-event")).rejects.toBeInstanceOf(events.EventNotFoundError);
  });

  it("refuses to restore a snapshot with invalid times", async () => {
    const event = await events.add({ title: "Gym", day: "2026-11-30", start: "10:00", end: "12:00" });
    const snapshot = await events.delete(event.id);

    await expect(events.restore({ ...snapshot, end: "09:00" })).rejects.toBeInstanceOf(
      events.InvalidEventTimeError,
    );
    await expect(
      events.restore({ ...snapshot, createdAt: "yesterday" as unknown as Date }),
    ).rejects.toThrow("Not an Event snapshot");
    expect(await events.between("2026-11-30", "2026-11-30")).toEqual([]);
  });
});
