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

  describe("repeating", () => {
    // Tuesday 8 December 2026; the week shown runs Monday 14 to Sunday 27.
    const gym = () => events.add({ title: "Gym", day: "2026-12-08", start: "18:00", end: "19:00", repeat: "weekly" });
    const shown = async (from = "2026-12-14", to = "2026-12-27") =>
      (await events.between(from, to)).map(({ id, title, day, start, end }) => ({ id, title, day, start, end }));

    it("lists one occurrence per day the rule falls on, each with its own id", async () => {
      const event = await gym();

      expect(event.series).toEqual({
        id: event.series!.id,
        rule: "FREQ=WEEKLY;BYDAY=TU",
        firstDay: "2026-12-08",
        originalDay: "2026-12-08",
      });
      const id = event.series!.id;
      expect(await shown()).toEqual([
        { id: `${id}/2026-12-15`, title: "Gym", day: "2026-12-15", start: "18:00", end: "19:00" },
        { id: `${id}/2026-12-22`, title: "Gym", day: "2026-12-22", start: "18:00", end: "19:00" },
      ]);
    });

    it("refuses a repeat the menu does not offer", async () => {
      await expect(
        events.add({ title: "Gym", day: "2026-12-08", start: "18:00", end: "19:00", repeat: "fortnightly" as never }),
      ).rejects.toBeInstanceOf(events.UnknownRepeatError);
    });

    it("renames, moves or deletes only one occurrence", async () => {
      const id = (await gym()).series!.id;

      await events.rename(`${id}/2026-12-15`, "Swim", "this");
      const moved = await events.reschedule(`${id}/2026-12-22`, { day: "2026-12-23", start: "07:00", end: "08:00" }, "this");
      expect(moved).toMatchObject({ id: `${id}/2026-12-22`, day: "2026-12-23", start: "07:00" });
      await events.delete(`${id}/2026-12-29`, "this");

      expect(await shown("2026-12-14", "2027-01-03")).toEqual([
        { id: `${id}/2026-12-15`, title: "Swim", day: "2026-12-15", start: "18:00", end: "19:00" },
        { id: `${id}/2026-12-22`, title: "Gym", day: "2026-12-23", start: "07:00", end: "08:00" },
      ]);
      expect((await shown("2027-01-04", "2027-01-10")).map((event) => event.title)).toEqual(["Gym"]);
    });

    it("renames every occurrence, keeping one renamed on its own", async () => {
      const id = (await gym()).series!.id;
      await events.rename(`${id}/2026-12-15`, "Swim", "this");

      await events.rename(`${id}/2026-12-22`, "Lift", "all");

      expect((await shown()).map((event) => event.title)).toEqual(["Swim", "Lift"]);
    });

    it("moves every occurrence by as many days as one moved, and repeats on the new weekday", async () => {
      const id = (await gym()).series!.id;
      await events.delete(`${id}/2026-12-22`, "this");

      await events.reschedule(`${id}/2026-12-15`, { day: "2026-12-16", start: "07:00", end: "08:30" }, "all");

      expect(await shown("2026-12-14", "2027-01-03")).toEqual([
        { id: `${id}/2026-12-16`, title: "Gym", day: "2026-12-16", start: "07:00", end: "08:30" },
        // The deleted occurrence stays deleted, a day later.
        { id: `${id}/2026-12-30`, title: "Gym", day: "2026-12-30", start: "07:00", end: "08:30" },
      ]);
      expect((await shown("2026-12-07", "2026-12-13")).map((event) => event.day)).toEqual(["2026-12-09"]);
    });

    it("deletes every occurrence, and Undo brings them back", async () => {
      const id = (await gym()).series!.id;
      const before = await shown();

      const snapshot = await events.delete(`${id}/2026-12-15`, "all");
      expect(await shown()).toEqual([]);

      await events.restore(snapshot);
      expect(await shown()).toEqual(before);
    });

    it("undoes deleting one occurrence", async () => {
      const id = (await gym()).series!.id;
      const before = await shown();

      const snapshot = await events.delete(`${id}/2026-12-15`, "this");
      expect(await shown()).toHaveLength(1);

      await events.restore(snapshot);
      expect(await shown()).toEqual(before);
    });

    it("changes the repeat of the whole series from its first day, or stops it", async () => {
      const id = (await gym()).series!.id;

      await events.setRepeat(`${id}/2026-12-15`, "daily");
      expect(await shown("2026-12-14", "2026-12-16")).toHaveLength(3);

      await events.setRepeat(`${id}/2026-12-15`, "none");
      expect(await shown("2026-12-01", "2026-12-31")).toEqual([
        { id, title: "Gym", day: "2026-12-08", start: "18:00", end: "19:00" },
      ]);

      await events.setRepeat(id, "weekdays");
      expect((await shown("2026-12-14", "2026-12-20")).map((event) => event.day)).toEqual([
        "2026-12-14",
        "2026-12-15",
        "2026-12-16",
        "2026-12-17",
        "2026-12-18",
      ]);
    });

    it("refuses an occurrence the rule does not fall on", async () => {
      const id = (await gym()).series!.id;

      await expect(events.rename(`${id}/2026-12-16`, "Swim", "this")).rejects.toBeInstanceOf(events.EventNotFoundError);
    });

    it("moves a custom repeat's series to other days, its weekdays following", async () => {
      const event = await events.add({
        title: "Seminar",
        day: "2026-12-08",
        start: "10:00",
        end: "11:00",
        repeat: { kind: "custom", every: 2, unit: "week", weekdays: ["TU"], monthly: "date", ends: { kind: "after", times: 3 } },
      });
      const id = event.series!.id;
      expect(event.series!.rule).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU;COUNT=3");
      expect((await shown("2026-12-07", "2027-01-31")).map((shown) => shown.day)).toEqual([
        "2026-12-08",
        "2026-12-22",
        "2027-01-05",
      ]);

      await events.reschedule(`${id}/2026-12-22`, { day: "2026-12-23", start: "12:00", end: "13:00" }, "all");
      expect((await shown("2026-12-07", "2027-01-31")).map((shown) => shown.day)).toEqual([
        "2026-12-09",
        "2026-12-23",
        "2027-01-06",
      ]);
    });

    it("refuses a malformed custom repeat", async () => {
      await expect(
        events.add({
          title: "Seminar",
          day: "2026-12-08",
          start: "10:00",
          end: "11:00",
          repeat: { kind: "custom", every: 0, unit: "week", weekdays: ["TU"], monthly: "date", ends: { kind: "never" } },
        }),
      ).rejects.toBeInstanceOf(events.UnknownRepeatError);
    });

    it("keeps a series with a rule nexo cannot read on its days: its times change, its days do not", async () => {
      const event = await events.addStored({
        title: "Review",
        day: "2026-12-29",
        start: "10:00",
        end: "11:00",
        rule: "FREQ=MONTHLY;BYDAY=TU;BYSETPOS=-1",
        exceptions: [],
      });
      const id = event.series!.id;

      await events.reschedule(`${id}/2026-12-29`, { day: "2026-12-29", start: "12:00", end: "13:00" }, "all");
      expect((await shown("2026-12-28", "2027-01-03")).map((shown) => shown.start)).toEqual(["12:00"]);
      await expect(
        events.reschedule(`${id}/2026-12-29`, { day: "2026-12-30", start: "12:00", end: "13:00" }, "all"),
      ).rejects.toBeInstanceOf(events.CannotMoveSeriesError);
    });
  });
});
