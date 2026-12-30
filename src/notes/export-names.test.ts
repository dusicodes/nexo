import { describe, expect, it } from "vitest";
import { exportFiles, safeName, type ExportedNote } from "./export-names";

const at = new Date("2026-12-28T12:00:00Z");
const note = (title: string, notebook: string | null = null, body = "text"): ExportedNote => ({
  title,
  body,
  notebook,
  editedAt: at,
});
const paths = (notes: ExportedNote[]) => exportFiles(notes).map((file) => file.path);

describe("exporting Notes as files", () => {
  it("names each file by its title, in a folder named after its Notebook", () => {
    expect(paths([note("Raft"), note("Paxos", "Uni")])).toEqual(["Raft.md", "Uni/Paxos.md"]);
  });

  it("keeps the body exactly as stored, and when it was edited", () => {
    const body = "# Heading\n\n- [ ] a [[Link]]\n";
    expect(exportFiles([note("Raft", null, body)])).toEqual([
      { path: "Raft.md", body, editedAt: at },
    ]);
  });

  it("numbers untitled Notes across the export", () => {
    expect(paths([note(""), note("", "Uni"), note("  ")])).toEqual([
      "Untitled 1.md",
      "Uni/Untitled 2.md",
      "Untitled 3.md",
    ]);
  });

  it("replaces characters file names can't hold", () => {
    expect(paths([note('a/b\\c:d*e?f"g<h>i|j\tk'), note("x", "2026/27")])).toEqual([
      "a-b-c-d-e-f-g-h-i-j-k.md",
      "2026-27/x.md",
    ]);
  });

  it("gives a name that clashes, even by case alone, a number", () => {
    expect(paths([note("a/b"), note("a:b"), note("A-B"), note("Untitled 1"), note("")])).toEqual([
      "a-b.md",
      "a-b 2.md",
      "A-B 3.md",
      "Untitled 1.md",
      "Untitled 1 2.md",
    ]);
  });

  it("lets the same name sit in different folders", () => {
    expect(paths([note("Plan"), note("Plan", "Uni"), note("Plan", "Work")])).toEqual([
      "Plan.md",
      "Uni/Plan.md",
      "Work/Plan.md",
    ]);
  });

  it("keeps Notebooks whose names clash once made safe in folders of their own", () => {
    expect(paths([note("x", "a/b"), note("y", "a:b"), note("z", "a/b")])).toEqual([
      "a-b/x.md",
      "a-b 2/y.md",
      "a-b/z.md",
    ]);
  });

  it("makes names every system can open", () => {
    expect(safeName("..hidden")).toBe("hidden");
    expect(safeName("ends with dots... ")).toBe("ends with dots");
    expect(safeName("CON")).toBe("CON-");
    expect(safeName("...")).toBe("");
    expect(paths([note("..."), note("?", "..")])).toEqual(["Untitled 1.md", "Notebook/-.md"]);
  });

  it("cuts long names within what file systems allow", () => {
    const name = safeName("é".repeat(300));
    expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(200);
    expect(name).toBe("é".repeat(100));
  });
});
