import { describe, expect, it } from "vitest";
import { cleanTitle, freeTitle } from "./titles";

describe("a Note's title", () => {
  it("is one trimmed line without square brackets", () => {
    expect(cleanTitle("  Plans\n for [[2027]]  ")).toBe("Plans for 2027");
  });

  it("is free as it is when no other Note has it", () => {
    expect(freeTitle("Atlas", ["Meeting"])).toBe("Atlas");
  });

  it("gets the first free number when taken, ignoring case", () => {
    expect(freeTitle("Meeting", ["meeting", "MEETING 2", "Meeting 4"])).toBe("Meeting 3");
  });
});
