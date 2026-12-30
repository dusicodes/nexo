import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearNotes, useTestDatabase } from "@/test/test-database";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

describe("Notebooks", () => {
  let notes: typeof import("./notes");
  let notebooks: typeof import("./notebooks");

  useTestDatabase();

  beforeAll(async () => {
    notes = await import("./notes");
    notebooks = await import("./notebooks");
  });
  beforeEach(clearNotes);

  const names = async () => (await notebooks.list()).map((notebook) => notebook.name);
  const notebookOf = async (id: string) => (await notes.get(id)).notebookId;

  it("lists Notebooks in the order they were made", async () => {
    await notebooks.make(" Uni ");
    await notebooks.make("Job  hunt");

    expect(await names()).toEqual(["Uni", "Job hunt"]);
  });

  it("refuses a name that is taken or kept for nexo", async () => {
    await notebooks.make("Uni");
    const other = await notebooks.make("Job hunt");

    await expect(notebooks.make("UNI")).rejects.toMatchObject({ problem: "taken" });
    await expect(notebooks.rename(other.id, "uni")).rejects.toMatchObject({ problem: "taken" });
    await expect(notebooks.make("journal")).rejects.toMatchObject({ problem: "reserved" });
    expect(await names()).toEqual(["Uni", "Job hunt"]);
  });

  it("renames a Notebook, also to its own name in another case", async () => {
    const { id } = await notebooks.make("uni");

    expect(await notebooks.rename(id, "Uni")).toEqual({ id, name: "Uni" });
    expect(await notebooks.rename(id, "Year 3")).toEqual({ id, name: "Year 3" });
    expect(await names()).toEqual(["Year 3"]);
  });

  it("starts a Note in a Notebook, and leaves it there as it is written", async () => {
    const uni = await notebooks.make("Uni");
    const job = await notebooks.make("Job hunt");
    await notes.write(A, { body: "a", startIn: uni.id });
    await notes.write(A, { body: "b", startIn: job.id });
    await notes.write(B, { body: "c" });

    expect(await notebookOf(A)).toBe(uni.id);
    expect(await notebookOf(B)).toBeNull();
  });

  it("starts a Note in none if the Notebook was deleted meanwhile", async () => {
    const uni = await notebooks.make("Uni");
    await notebooks.remove(uni.id);
    await notes.write(A, { body: "a", startIn: uni.id });

    expect(await notes.get(A)).toMatchObject({ body: "a", notebookId: null });
  });

  it("searches one Notebook, or every Note", async () => {
    const uni = await notebooks.make("Uni");
    await notes.write(A, { title: "Raft", startIn: uni.id });
    await notes.write(B, { body: "**raft** again" });
    await notes.write(C, { title: "Other" });

    expect((await notes.search("raft", null)).map((note) => note.id)).toEqual([A, B]);
    expect((await notes.search("raft", uni.id)).map((note) => note.id)).toEqual([A]);
    expect((await notes.search("raft", null))[1].found).toEqual({
      title: null,
      body: { before: "", match: "raft", after: " again" },
    });
  });

  it("moves a Note without calling that an edit", async () => {
    const uni = await notebooks.make("Uni");
    await notes.write(A, { title: "A" });
    await notes.write(B, { title: "B" });
    const before = await notes.list();

    await notebooks.moveNote(A, uni.id);
    expect(await notes.list()).toEqual(
      before.map((note) => (note.id === A ? { ...note, notebookId: uni.id } : note)),
    );

    await notebooks.moveNote(A, null);
    expect(await notes.list()).toEqual(before);
  });

  it("refuses to move a Note to a Notebook there is not", async () => {
    await notes.write(A, { title: "A" });

    await expect(notebooks.moveNote(A, B)).rejects.toThrow(notebooks.NotebookNotFoundError);
  });

  it("keeps the Notes of a deleted Notebook, and puts them back with it", async () => {
    const uni = await notebooks.make("Uni");
    const job = await notebooks.make("Job hunt");
    for (const id of [A, B, C]) {
      await notes.write(id, { title: id, startIn: uni.id });
    }

    const snapshot = await notebooks.remove(uni.id);
    expect(await names()).toEqual(["Job hunt"]);
    expect((await notes.list()).map((note) => note.notebookId)).toEqual([null, null, null]);

    await notebooks.moveNote(B, job.id);
    await notes.delete(C);
    await notebooks.restore(snapshot);
    expect(await names()).toEqual(["Uni", "Job hunt"]);
    expect(await notebookOf(A)).toBe(uni.id);
    expect(await notebookOf(B)).toBe(job.id);
  });

  it("puts back a Notebook that had no Notes", async () => {
    const uni = await notebooks.make("Uni");
    await notebooks.restore(await notebooks.remove(uni.id));

    expect(await names()).toEqual(["Uni"]);
  });

  it("puts a deleted Note back in its Notebook, or in none if that is gone", async () => {
    const uni = await notebooks.make("Uni");
    await notes.write(A, { title: "A", startIn: uni.id });

    expect((await notes.restore(await notes.delete(A))).notebookId).toBe(uni.id);

    const snapshot = await notes.delete(A);
    await notebooks.remove(uni.id);
    expect((await notes.restore(snapshot)).notebookId).toBeNull();
  });

  it("refuses a snapshot that is not one", async () => {
    await expect(
      notebooks.restore({ noteIds: [] } as unknown as Parameters<typeof notebooks.restore>[0]),
    ).rejects.toThrow("Not a Notebook snapshot");
  });
});
