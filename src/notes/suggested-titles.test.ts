import { MockLanguageModelV4 } from "ai/test";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { clearNotes, useTestDatabase } from "@/test/test-database";

type Notes = typeof import("./notes");
type Suggested = typeof import("./suggested-titles");

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

/** A model that answers every call with `reply`, and keeps what it was sent. */
function replying(reply: string) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: reply }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: {
          total: 1,
          noCache: 1,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  });
}

/** Everything the model was sent in its one call, as text. */
const sent = (model: MockLanguageModelV4) => JSON.stringify(model.doGenerateCalls[0]?.prompt);

describe("Suggested titles", () => {
  let notes: Notes;
  let suggested: Suggested;

  useTestDatabase();

  beforeAll(async () => {
    notes = await import("./notes");
    suggested = await import("./suggested-titles");
  });
  beforeEach(async () => {
    await clearNotes();
    await suggested.switchTo(false);
  });

  it("are off until the owner switches them on, and then nothing is sent", async () => {
    await notes.write(A, { body: "Agenda for the standup with Sam" });
    const model = replying("Standup agenda");

    expect(await suggested.isOn()).toBe(false);
    expect(await suggested.suggest(A, model)).toBeNull();
    expect(model.doGenerateCalls).toHaveLength(0);
    expect((await notes.get(A)).suggestedTitle).toBeNull();
  });

  it("send only the untitled Note's text, up to 2,000 characters, and the other titles", async () => {
    await suggested.switchTo(true);
    await notes.write(B, { title: "Groceries", body: "Milk" });
    await notes.write("00000000-0000-4000-8000-00000000000c", {
      body: "Secret plans nobody sees",
    });
    await notes.write(A, {
      body: `Agenda for the standup ${"x".repeat(2_000)}TAIL`,
    });
    const model = replying("Standup agenda");

    expect(await suggested.suggest(A, model)).toBe("Standup agenda");

    expect(model.doGenerateCalls).toHaveLength(1);
    expect(model.doGenerateCalls[0].tools ?? []).toEqual([]);
    expect(sent(model)).toContain("Agenda for the standup");
    expect(sent(model)).toContain("Groceries");
    expect(sent(model)).not.toContain("TAIL");
    expect(sent(model)).not.toContain("Milk");
    expect(sent(model)).not.toContain("Secret plans");
    expect(await notes.get(A)).toMatchObject({
      title: "",
      suggestedTitle: "Standup agenda",
    });
    expect((await notes.list()).find((note) => note.id === A)?.suggestedTitle).toBe(
      "Standup agenda",
    );
  });

  it("never suggest a title another Note has: a clash becomes the next free one", async () => {
    await suggested.switchTo(true);
    await notes.write(B, { title: "Meeting", body: "Tuesday" });
    await notes.write(A, { body: "Notes from the meeting with Sam" });

    expect(await suggested.suggest(A, replying("meeting"))).toBe("meeting 2");
  });

  it("make no suggestion from an empty or overlong reply", async () => {
    await suggested.switchTo(true);
    await notes.write(A, { body: "Notes from the meeting with Sam" });

    expect(await suggested.suggest(A, replying("  \n"))).toBeNull();
    expect((await notes.get(A)).suggestedTitle).toBeNull();

    await notes.write(B, { body: "Notes from the meeting with Sam" });
    expect(await suggested.suggest(B, replying("A".repeat(61)))).toBeNull();
    expect((await notes.get(B)).suggestedTitle).toBeNull();
  });

  it("take only the first line of a reply, as plain text", () => {
    expect(suggested.titleIn('Title: **"Mum\'s birthday."**\nBecause it is about...')).toBe(
      "Mum's birthday",
    );
    expect(suggested.titleIn("# [[Plans]] | later")).toBe("Plans later");
  });

  it("are made once per untitled Note", async () => {
    await suggested.switchTo(true);
    await notes.write(A, { body: "Notes from the meeting with Sam" });
    await suggested.suggest(A, replying("Meeting with Sam"));
    const again = replying("Something else");

    expect(await suggested.suggest(A, again)).toBe("Meeting with Sam");
    expect(again.doGenerateCalls).toHaveLength(0);
  });

  it("wait for a Note to have a few words", async () => {
    await suggested.switchTo(true);
    await notes.write(A, { body: "Sam" });
    const model = replying("Sam");

    expect(await suggested.suggest(A, model)).toBeNull();
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  describe("once one is on offer", () => {
    beforeEach(async () => {
      await suggested.switchTo(true);
      await notes.write(A, { body: "Notes from the meeting with Sam" });
      await suggested.suggest(A, replying("Meeting"));
    });

    it("leave the Note untitled until it is accepted", async () => {
      expect((await notes.get(A)).title).toBe("");
    });

    it("go when dismissed, and are not made again", async () => {
      await suggested.dismiss(A);
      const again = replying("Meeting");

      expect((await notes.get(A)).suggestedTitle).toBeNull();
      expect(await suggested.suggest(A, again)).toBeNull();
      expect(again.doGenerateCalls).toHaveLength(0);
    });

    it("become the title when accepted", async () => {
      expect(await suggested.accept(A)).toBe("Meeting");
      expect(await notes.get(A)).toMatchObject({
        title: "Meeting",
        suggestedTitle: null,
      });
    });

    it("are checked again on accepting, for a Note that took the title meanwhile", async () => {
      await notes.write(B, { title: "Meeting", body: "Tuesday" });

      expect(await suggested.accept(A)).toBe("Meeting 2");
      expect((await notes.get(A)).title).toBe("Meeting 2");
    });

    it("go when the owner types a title", async () => {
      await notes.write(A, { title: "Sam" });

      expect((await notes.get(A)).suggestedTitle).toBeNull();
    });

    it("are made again once the owner clears the title", async () => {
      await notes.write(A, { title: "Sam" });
      await notes.write(A, { title: "" });

      expect(await suggested.suggest(A, replying("Talk with Sam"))).toBe("Talk with Sam");
    });

    it("go when Suggested titles are switched off, and come again once switched on", async () => {
      await suggested.switchTo(false);

      expect((await notes.get(A)).suggestedTitle).toBeNull();
      expect(await suggested.accept(A)).toBeNull();

      await suggested.switchTo(true);
      expect(await suggested.suggest(A, replying("Talk with Sam"))).toBe("Talk with Sam");
    });

    it("stay dismissed through switching off and on", async () => {
      await suggested.dismiss(A);
      await suggested.switchTo(false);
      await suggested.switchTo(true);
      const again = replying("Meeting");

      expect(await suggested.suggest(A, again)).toBeNull();
      expect(again.doGenerateCalls).toHaveLength(0);
    });
  });
});
