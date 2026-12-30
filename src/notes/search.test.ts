import { describe, expect, it } from "vitest";
import { searchIn } from "./search";

const note = (title: string, body = "") => ({ title, body });
const titles = (notes: ReturnType<typeof note>[], query: string) =>
  searchIn(notes, query).map((result) => result.note.title);
const snippet = (body: string, query: string) => searchIn([note("", body)], query)[0]?.found.body;

describe("searching Notes", () => {
  it("looks in titles and bodies, ignoring case", () => {
    const notes = [note("Raft"), note("B", "about RAFT"), note("C", "nothing")];
    expect(titles(notes, " raft ")).toEqual(["Raft", "B"]);
  });

  it("puts title matches first, keeping the order given within each group", () => {
    const notes = [note("A", "raft"), note("Raft 1"), note("B", "raft"), note("Raft 2", "raft")];
    expect(titles(notes, "raft")).toEqual(["Raft 1", "Raft 2", "A", "B"]);
  });

  it("finds nothing when there is nothing to look for", () => {
    expect(searchIn([note("A", "a b")], "  ")).toEqual([]);
  });

  it("marks the match in the title as it is written there", () => {
    expect(searchIn([note("My Raft notes")], "raft")[0].found.title).toEqual({
      before: "My ",
      match: "Raft",
      after: " notes",
    });
  });

  it("reads the body without its Markdown marks, across them too", () => {
    expect(snippet("# Week\n\n- [ ] read **La**mport on [[Clocks]]", "lamport on clocks")).toEqual({
      before: "Week read ",
      match: "Lamport on Clocks",
      after: "",
    });
    expect(snippet("- [ ] **one**", "**")).toBeUndefined();
  });

  it("shows only the words around a match deep in the body", () => {
    const found = snippet(`${"word ".repeat(800)}the needle is here ${"more ".repeat(100)}`, "needle");
    expect(found?.before).toBe("…word word the ");
    expect(found?.match).toBe("needle");
    expect(found?.after.startsWith(" is here more")).toBe(true);
    expect(found?.after.length).toBeLessThan(120);
  });

  it("takes every character as itself", () => {
    expect(titles([note("a.b (c)"), note("axb c")], "a.b (")).toEqual(["a.b (c)"]);
    expect(titles([note("C++ [x] \\ / - ^$|")], "++ [x] \\ / - ^$|")).toHaveLength(1);
  });

  it("finds accented letters however they are stored", () => {
    expect(titles([note("Cafe\u0301")], "CAFÉ")).toHaveLength(1);
  });
});
