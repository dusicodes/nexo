import { describe, expect, it } from "vitest";
import { firstLine } from "./first-line";

describe("a Note's first line", () => {
  it.each([
    ["a paragraph", "Buy the **blue** scarf.\n\nAsk Dad.", "Buy the blue scarf."],
    ["a heading", "# Plans\n\nText", "Plans"],
    ["checkboxes", "- [x] one\n- [ ] two", "one two"],
    ["a Link", "See [[Atlas]] first", "See Atlas first"],
    ["nothing", "", ""],
    ["blank lines", "\n\n", ""],
  ])("reads %s without its marks", (_, body, line) => {
    expect(firstLine(body)).toBe(line);
  });
});
