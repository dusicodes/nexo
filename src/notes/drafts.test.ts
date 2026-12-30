import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Drafts } from "./drafts";
import type { NoteChanges } from "./notes";

describe("what the owner has typed but not yet saved", () => {
  const saved: [string, NoteChanges][] = [];
  let working = true;
  let drafts: Drafts;

  beforeEach(() => {
    vi.useFakeTimers();
    saved.length = 0;
    working = true;
    drafts = new Drafts(
      async (id, changes) => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        if (!working) {
          throw new Error("offline");
        }
        saved.push([id, changes]);
      },
      { pause: 600, retry: 5000 },
    );
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is saved once, after a pause in typing", async () => {
    drafts.write("a", { body: "H" });
    await vi.advanceTimersByTimeAsync(500);
    drafts.write("a", { body: "Hello" });
    await vi.advanceTimersByTimeAsync(500);
    expect(saved).toEqual([]);
    expect(drafts.unsaved("a")).toEqual({ body: "Hello" });

    await vi.advanceTimersByTimeAsync(300);
    expect(saved).toEqual([["a", { body: "Hello" }]]);
    expect(drafts.unsaved("a")).toBeUndefined();
    expect(drafts.state("a")).toBe("saved");
  });

  it("is saved again when typing went on during a save, never two saves at once", async () => {
    drafts.write("a", { body: "one" });
    await vi.advanceTimersByTimeAsync(650);
    drafts.write("a", { body: "two" });
    expect(drafts.state("a")).toBe("saving");

    await vi.advanceTimersByTimeAsync(1000);
    expect(saved).toEqual([
      ["a", { body: "one" }],
      ["a", { body: "two" }],
    ]);
  });

  it("is saved again after a save slower than the pause in typing", async () => {
    const slow = new Drafts(
      async (id, changes) => {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        saved.push([id, changes]);
      },
      { pause: 600, retry: 5000 },
    );
    slow.write("a", { body: "one" });
    await vi.advanceTimersByTimeAsync(700);
    slow.write("a", { body: "two" });
    await vi.advanceTimersByTimeAsync(10_000);

    expect(saved).toEqual([
      ["a", { body: "one" }],
      ["a", { body: "two" }],
    ]);
    expect(slow.anyUnsaved()).toBe(false);
  });

  it("is kept when a save fails, and tried again until it works", async () => {
    working = false;
    drafts.write("a", { body: "kept" });
    await vi.advanceTimersByTimeAsync(800);
    expect(drafts.state("a")).toBe("failed");
    expect(drafts.unsaved("a")).toEqual({ body: "kept" });

    working = true;
    await vi.advanceTimersByTimeAsync(5200);
    expect(saved).toEqual([["a", { body: "kept" }]]);
    expect(drafts.state("a")).toBe("saved");
  });

  it("can be saved at once, for each Note apart", async () => {
    drafts.write("a", { body: "A" });
    drafts.write("b", { body: "B" });
    const settled = drafts.settle("a");
    await vi.advanceTimersByTimeAsync(150);

    expect(await settled).toBe(true);
    expect(saved).toEqual([["a", { body: "A" }]]);
    expect(drafts.anyUnsaved()).toBe(true);
  });

  it("says when saving at once did not work", async () => {
    working = false;
    drafts.write("a", { body: "A" });
    const settled = drafts.settle("a");
    await vi.advanceTimersByTimeAsync(150);

    expect(await settled).toBe(false);
  });

  it("is never saved after its Note was deleted", async () => {
    drafts.write("a", { body: "one" });
    await vi.advanceTimersByTimeAsync(650);
    drafts.write("a", { body: "two" });
    const dropped = drafts.drop("a");
    await vi.advanceTimersByTimeAsync(10_000);
    await dropped;

    expect(saved).toEqual([["a", { body: "one" }]]);
    expect(drafts.anyUnsaved()).toBe(false);
  });

  it("holds a Note's title and body together, each as last typed", async () => {
    drafts.write("a", { title: "Meet" });
    drafts.write("a", { body: "with Dad" });
    drafts.write("a", { title: "Meeting" });
    expect(drafts.unsaved("a")).toEqual({ title: "Meeting", body: "with Dad" });

    await vi.advanceTimersByTimeAsync(800);
    expect(saved).toEqual([["a", { title: "Meeting", body: "with Dad" }]]);
  });

  it("keeps a title back until the owner is done with it", async () => {
    drafts.write("a", { body: "one" });
    await vi.advanceTimersByTimeAsync(650);
    drafts.write("a", { title: "Mee" });
    await vi.advanceTimersByTimeAsync(5000);
    expect(saved).toEqual([["a", { body: "one" }]]);
    expect(drafts.anyUnsaved()).toBe(true);

    drafts.write("a", { title: "Meeting" });
    void drafts.settle("a");
    await vi.advanceTimersByTimeAsync(150);
    expect(saved[1]).toEqual(["a", { title: "Meeting" }]);
  });

  it("saves again only what changed during a save", async () => {
    drafts.write("a", { title: "Meeting", body: "one" });
    await vi.advanceTimersByTimeAsync(650);
    drafts.write("a", { body: "two" });
    await vi.advanceTimersByTimeAsync(1000);

    expect(saved[1]).toEqual(["a", { body: "two" }]);
  });

  it("keeps saying where a Note starts until nothing typed is left to save", async () => {
    drafts.write("a", { body: " ", startIn: "uni" });
    await vi.advanceTimersByTimeAsync(650);
    drafts.write("a", { body: " one" });
    await vi.advanceTimersByTimeAsync(1000);

    expect(saved[1]).toEqual(["a", { body: " one", startIn: "uni" }]);
    expect(drafts.anyUnsaved()).toBe(false);
  });

  it("keeps saying which day's Entry a Note starts until nothing typed is left to save", async () => {
    drafts.write("a", { body: " ", startOn: "2026-12-18" });
    await vi.advanceTimersByTimeAsync(650);
    drafts.write("a", { body: " one" });
    await vi.advanceTimersByTimeAsync(1000);

    expect(saved[1]).toEqual(["a", { body: " one", startOn: "2026-12-18" }]);
  });

  it("says when everything typed is stored at last, after failures too", async () => {
    working = false;
    let stored = false;
    drafts.write("a", { body: "" });
    void drafts.stored("a").then(() => {
      stored = true;
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(stored).toBe(false);

    working = true;
    await vi.advanceTimersByTimeAsync(6000);
    expect(stored).toBe(true);
    await drafts.stored("a");
  });

  it("tells the page when a Note's state changes", async () => {
    const states: string[] = [];
    const stop = drafts.subscribe(() => states.push(drafts.state("a")));
    drafts.write("a", { body: "A" });
    await vi.advanceTimersByTimeAsync(1000);
    stop();
    drafts.write("a", { body: "B" });

    expect(states).toEqual(["saving", "saved"]);
  });
});
