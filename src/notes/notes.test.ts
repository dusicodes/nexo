import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearNotes, useTestDatabase } from "@/test/test-database";

type Notes = typeof import("./notes");

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

describe("Notes", () => {
  let notes: Notes;

  useTestDatabase();

  beforeAll(async () => {
    notes = await import("./notes");
  });
  beforeEach(async () => {
    await clearNotes();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-18T09:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const later = () => vi.setSystemTime(Date.now() + 60_000);

  it("starts a Note the first time something is written in it", async () => {
    await notes.write(A, { body: "Ask **Dad** first" });

    expect(await notes.get(A)).toMatchObject({ id: A, title: "", body: "Ask **Dad** first" });
    expect((await notes.list()).map((note) => note.firstLine)).toEqual(["Ask Dad first"]);
  });

  it("starts nothing when nothing is written", async () => {
    await notes.write(A, { body: " \n" });

    expect(await notes.list()).toEqual([]);
  });

  it("keeps a body exactly as it was written", async () => {
    const body = "- [ ] a\n\n| b |\n\n  [[C]]  \n";
    await notes.write(A, { body });

    expect((await notes.get(A)).body).toBe(body);
  });

  it("changes the title and the body apart from each other", async () => {
    await notes.write(A, { title: " Plans ", body: "one" });
    await notes.write(A, { body: "two" });
    expect(await notes.get(A)).toMatchObject({ title: "Plans", body: "two" });

    await notes.write(A, { title: "Trip" });
    expect(await notes.get(A)).toMatchObject({ title: "Trip", body: "two" });
  });

  it("lists the most recently edited Note first", async () => {
    await notes.write(A, { title: "A" });
    later();
    await notes.write(B, { title: "B" });
    later();
    await notes.write(C, { title: "C" });
    later();
    await notes.write(A, { body: "changed" });

    expect((await notes.list()).map((note) => note.title)).toEqual(["A", "C", "B"]);
    expect((await notes.list(2)).map((note) => note.title)).toEqual(["A", "C"]);
  });

  it("does not count a save that changes nothing as an edit", async () => {
    await notes.write(A, { title: "A", body: "a" });
    later();
    await notes.write(B, { title: "B" });
    later();
    await notes.write(A, { title: "A", body: "a" });

    expect((await notes.list()).map((note) => note.title)).toEqual(["B", "A"]);
  });

  it("refuses a title another Note has, ignoring case, and offers a free one", async () => {
    await notes.write(A, { title: "Meeting" });
    await notes.write(B, { title: "Plans", body: "b" });

    await expect(notes.write(B, { title: "MEETING" })).rejects.toMatchObject({
      name: "TitleTakenError",
      title: "MEETING",
      free: "MEETING 2",
    });
    expect(await notes.get(B)).toMatchObject({ title: "Plans", body: "b" });
  });

  it("lets a Note change the case of its own title", async () => {
    await notes.write(A, { title: "meeting" });
    await notes.write(A, { title: "Meeting" });

    expect((await notes.get(A)).title).toBe("Meeting");
  });

  it("allows any number of untitled Notes", async () => {
    await notes.write(A, { body: "a" });
    await notes.write(B, { title: "B", body: "b" });
    await notes.write(B, { title: "" });

    expect((await notes.list()).map((note) => note.title)).toEqual(["", ""]);
  });

  it("puts a deleted Note back as it was", async () => {
    await notes.write(A, { title: "A", body: "a" });
    later();
    await notes.write(B, { title: "B" });
    const before = await notes.list();

    const snapshot = await notes.delete(A);
    expect((await notes.list()).map((note) => note.title)).toEqual(["B"]);

    later();
    await notes.restore(snapshot);
    expect(await notes.list()).toEqual(before);
    expect((await notes.get(A)).body).toBe("a");
  });

  it("gives a restored Note a free title if its own was taken meanwhile", async () => {
    await notes.write(A, { title: "Meeting", body: "a" });
    const snapshot = await notes.delete(A);
    await notes.write(B, { title: "meeting" });

    expect(await notes.restore(snapshot)).toMatchObject({ title: "Meeting 2", body: "a" });
  });

  it("throws away a Note only if nothing is left in it", async () => {
    await notes.write(A, { title: "A", body: "a" });
    await notes.discardIfEmpty(A);
    expect(await notes.list()).toHaveLength(1);

    await notes.write(A, { title: "", body: "" });
    await notes.discardIfEmpty(A);
    expect(await notes.list()).toEqual([]);
  });

  it("does not list a Note nothing is left in, nor count it against the limit", async () => {
    await notes.write(A, { title: "Kept" });
    later();
    await notes.write(B, { body: "gone soon" });
    await notes.write(B, { body: " " });

    expect((await notes.list(1)).map((note) => note.id)).toEqual([A]);
  });

  it("rewrites the Links to a Note when it is renamed, without calling that an edit", async () => {
    await notes.write(A, { title: "Atlas", body: "I am [[Atlas]]" });
    later();
    await notes.write(B, { title: "Plans", body: "See [[atlas]], not `[[Atlas]]`" });
    later();
    await notes.write(C, { body: "[[Plans]]" });
    const before = await notes.list();
    later();

    const { renamed } = await notes.write(A, { title: "Map" });

    expect((await notes.get(A)).body).toBe("I am [[Map]]");
    expect((await notes.get(B)).body).toBe("See [[Map]], not `[[Atlas]]`");
    expect((await notes.get(C)).body).toBe("[[Plans]]");
    expect(renamed).toMatchObject({ id: A, from: "Atlas", to: "Map" });
    expect(renamed?.linking.map((note) => note.id).sort()).toEqual([A, B]);
    const order = (listed: typeof before) => listed.filter((note) => note.id !== A);
    expect(order(await notes.list()).map((note) => note.editedAt)).toEqual(
      order(before).map((note) => note.editedAt),
    );
  });

  it("leaves Links alone when a Note gets its first title, loses it, or is refused one", async () => {
    await notes.write(A, { title: "Atlas" });
    await notes.write(B, { body: "[[Atlas]] [[Map]]" });
    await notes.write(C, { title: "Plans" });

    await expect(notes.write(A, { title: "plans" })).rejects.toThrow(notes.TitleTakenError);
    expect((await notes.write(A, { title: "" })).renamed).toBeNull();
    expect((await notes.write(A, { title: "Map" })).renamed).toBeNull();
    expect((await notes.get(B)).body).toBe("[[Atlas]] [[Map]]");
  });

  it("undoes a rename, keeping what was written since", async () => {
    await notes.write(A, { title: "Atlas" });
    await notes.write(B, { body: "[[Atlas]], and [[Map]] was here before" });
    await notes.write(C, { body: "[[Atlas]]" });
    const { renamed } = await notes.write(A, { title: "Map" });
    await notes.write(C, { body: "[[Map]] and more" });

    await notes.undoRename(renamed!);

    expect((await notes.get(A)).title).toBe("Atlas");
    expect((await notes.get(B)).body).toBe("[[Atlas]], and [[Map]] was here before");
    expect((await notes.get(C)).body).toBe("[[Atlas]] and more");
  });

  it("does not undo a rename once another Note has the old title", async () => {
    await notes.write(A, { title: "Atlas" });
    await notes.write(B, { body: "[[Atlas]]" });
    const { renamed } = await notes.write(A, { title: "Map" });
    await notes.write(C, { title: "ATLAS" });

    await expect(notes.undoRename(renamed!)).rejects.toThrow(notes.TitleTakenError);
    expect((await notes.get(B)).body).toBe("[[Map]]");
  });

  it("lists the Notes that link to one, with the line the Link is in", async () => {
    await notes.write(A, { title: "Atlas", body: "myself: [[Atlas]]" });
    await notes.write(B, { title: "Plans", body: "# Week\n\n- [ ] read **[[atlas]]** again" });
    later();
    await notes.write(C, { body: "[[Atlas]] first" });

    expect(await notes.backlinks(A)).toEqual([
      { id: C, title: "", firstLine: "Atlas first", line: "Atlas first" },
      { id: B, title: "Plans", firstLine: "Week", line: "read atlas again" },
    ]);
    expect(await notes.backlinks(C)).toEqual([]);
  });

  it("leaves the Links to a deleted Note, which point at the next one with its title", async () => {
    await notes.write(A, { title: "Atlas" });
    await notes.write(B, { body: "[[Atlas]]" });
    await notes.delete(A);
    expect((await notes.get(B)).body).toBe("[[Atlas]]");

    await notes.write(C, { title: "atlas" });
    expect((await notes.backlinks(C)).map((note) => note.id)).toEqual([B]);
  });

  it("says when there is no such Note", async () => {
    await expect(notes.get(A)).rejects.toBeInstanceOf(notes.NoteNotFoundError);
    await expect(notes.delete(A)).rejects.toBeInstanceOf(notes.NoteNotFoundError);
  });

  it("refuses an id or a snapshot that is not one", async () => {
    await expect(notes.write("nope", { body: "a" })).rejects.toThrow("Not a Note id");
    await expect(
      notes.restore({ id: A } as Parameters<Notes["restore"]>[0]),
    ).rejects.toThrow("Not a Note snapshot");
  });
});
