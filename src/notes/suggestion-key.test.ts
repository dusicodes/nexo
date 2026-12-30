import { describe, expect, it } from "vitest";
import { suggestionKey } from "./suggestion-key";

const key = (name: string, held: Partial<Record<"shiftKey" | "altKey" | "metaKey" | "ctrlKey", boolean>> = {}) => ({
  key: name,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ctrlKey: false,
  ...held,
});

describe("the keys for a Suggested title", () => {
  it.each([
    ["title", false],
    ["title", true],
    ["body", false],
    ["body", true],
  ] as const)("Tab takes it in the %s, Vim on: %s", (where, vim) => {
    expect(suggestionKey(key("Tab"), where, vim)).toBe("accept");
  });

  it("Escape in the title leaves the Note untitled, Vim on or off", () => {
    expect(suggestionKey(key("Escape"), "title", true)).toBe("dismiss");
    expect(suggestionKey(key("Escape"), "title", false)).toBe("dismiss");
  });

  it("Escape in the body leaves it untitled only with Vim off", () => {
    expect(suggestionKey(key("Escape"), "body", false)).toBe("dismiss");
    expect(suggestionKey(key("Escape"), "body", true)).toBeNull();
  });

  it("leaves other keys, and keys with Shift or another key held", () => {
    expect(suggestionKey(key("a"), "body", false)).toBeNull();
    expect(suggestionKey(key("Tab", { shiftKey: true }), "title", false)).toBeNull();
    expect(suggestionKey(key("Escape", { metaKey: true }), "body", false)).toBeNull();
  });
});
