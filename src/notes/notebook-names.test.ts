import { describe, expect, it } from "vitest";
import { nameProblem } from "./notebook-names";

describe("Notebook names", () => {
  it("allows a name no other Notebook has", () => {
    expect(nameProblem("Job hunt", ["Uni"])).toBeNull();
  });

  it("refuses a name another Notebook has, ignoring case and spacing", () => {
    expect(nameProblem("  job   HUNT ", ["Uni", "Job hunt"])).toBe("taken");
  });

  it("keeps All and Journal for nexo", () => {
    expect(nameProblem("all", [])).toBe("reserved");
    expect(nameProblem(" Journal", [])).toBe("reserved");
    expect(nameProblem("Journals", [])).toBeNull();
  });

  it("refuses no name at all, and one too long for the row", () => {
    expect(nameProblem("  ", [])).toBe("empty");
    expect(nameProblem("a".repeat(24), [])).toBeNull();
    expect(nameProblem("a".repeat(25), [])).toBe("long");
  });
});
