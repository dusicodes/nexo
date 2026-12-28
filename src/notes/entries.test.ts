import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearNotes, useTestDatabase } from "@/test/test-database";
import { JOURNAL } from "./journal";

type Notes = typeof import("./notes");
type Notebooks = typeof import("./notebooks");

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const DAY = "2026-12-18";

describe("Entries in the Journal", () => {
  let notes: Notes;
  let notebooks: Notebooks;

  useTestDatabase();

  beforeAll(async () => {
    notes = await import("./notes");
    notebooks = await import("./notebooks");
  });
  beforeEach(async () => {
    await clearNotes();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-18T09:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts the day's Entry, titled with the date, the first time something is written in it", async () => {
    await notes.write(A, { body: "Quiet day.", startOn: DAY });

    expect(await notes.get(A)).toMatchObject({
      title: "Friday 18 December 2026",
      body: "Quiet day.",
      notebookId: null,
      day: DAY,
    });
  });

  it("keeps an Entry's title", async () => {
    await notes.write(A, { body: "Quiet day.", startOn: DAY });

    await expect(notes.write(A, { title: "Something else" })).rejects.toThrow();

    expect(await notes.get(A)).toMatchObject({ title: "Friday 18 December 2026" });
  });

  it("starts no Entry when nothing is written", async () => {
    await notes.write(A, { body: " \n", startOn: DAY });

    expect(await notes.list()).toEqual([]);
  });

  it("throws an Entry away once it is left empty, though it has a title", async () => {
    await notes.write(A, { body: "Quiet day.", startOn: DAY });
    await notes.write(A, { body: "" });

    expect(await notes.list()).toEqual([]);
    await notes.discardIfEmpty(A);
    await expect(notes.get(A)).rejects.toThrow(notes.NoteNotFoundError);
  });

  it("searches the Journal for Entries only", async () => {
    await notes.write(A, { body: "Walked to the river.", startOn: DAY });
    await notes.write(B, { body: "River trip packing list" });

    expect((await notes.search("river", JOURNAL)).map((note) => note.id)).toEqual([A]);
    expect((await notes.search("river", null)).map((note) => note.id)).toEqual([B, A]);
  });

  it("exports Entries in the Journal", async () => {
    await notes.write(A, { body: "Quiet day.", startOn: DAY });

    expect(await notes.everyNote()).toMatchObject([
      { title: "Friday 18 December 2026", notebook: "Journal" },
    ]);
  });

  it("keeps an Entry in the Journal", async () => {
    await notes.write(A, { body: "Quiet day.", startOn: DAY });
    const work = await notebooks.make("Work");

    await expect(notebooks.moveNote(A, work.id)).rejects.toThrow();

    expect(await notes.get(A)).toMatchObject({ notebookId: null, day: DAY });
  });

  it("moves no other Note into the Journal", async () => {
    await notes.write(B, { body: "Packing list" });

    await expect(notebooks.moveNote(B, JOURNAL)).rejects.toThrow();

    expect(await notes.get(B)).toMatchObject({ notebookId: null, day: null });
  });

  it("keeps what is written as a plain Note when the day has its Entry already", async () => {
    await notes.write(A, { body: "Quiet day.", startOn: DAY });

    await notes.write(B, { body: "Written in another window", startOn: DAY });

    expect(await notes.get(B)).toMatchObject({ title: "", day: null, notebookId: null });
    expect(await notes.get(A)).toMatchObject({ body: "Quiet day.", day: DAY });
  });

  it("keeps what is written as a plain Note when another Note has the date as its title", async () => {
    await notes.write(B, { title: "Friday 18 December 2026", body: "Plans" });

    await notes.write(A, { body: "Quiet day.", startOn: DAY });

    expect(await notes.get(A)).toMatchObject({ title: "", body: "Quiet day.", day: null });
    expect(await notes.get(B)).toMatchObject({ title: "Friday 18 December 2026", day: null });
  });

  it("puts a deleted Entry back in the Journal", async () => {
    await notes.write(A, { body: "Quiet day.", startOn: DAY });

    await notes.restore(await notes.delete(A));

    expect(await notes.get(A)).toMatchObject({ title: "Friday 18 December 2026", day: DAY });
  });

  it("puts a deleted Entry back as a plain Note when its day has another Entry by then", async () => {
    await notes.write(A, { body: "Quiet day.", startOn: DAY });
    const deleted = await notes.delete(A);
    await notes.write(B, { body: "Started again", startOn: DAY });

    await notes.restore(deleted);

    expect(await notes.get(A)).toMatchObject({
      title: "Friday 18 December 2026 2",
      body: "Quiet day.",
      day: null,
    });
  });

  it("lists what a search of the Journal finds by day, the latest first", async () => {
    await notes.write(A, { body: "Rain again.", startOn: "2026-12-19" });
    vi.setSystemTime(Date.now() + 60_000);
    await notes.write(B, { body: "Rain all day.", startOn: DAY });

    expect((await notes.search("rain", JOURNAL)).map((note) => note.day)).toEqual([
      "2026-12-19",
      DAY,
    ]);
  });
});
