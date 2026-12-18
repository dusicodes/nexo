import { describe, expect, it } from "vitest";
import { isWebAddress } from "./extensions";

describe("what becomes a web link as it is typed or pasted", () => {
  it.each(["https://a.b/c", "HTTP://a.b", "example.com", "example.com/a?b=1"])(
    "takes %s",
    (address) => {
      expect(isWebAddress(address)).toBe(true);
    },
  );

  it.each(["me@example.com", "mailto:me@example.com", "ftp://a.b", "javascript:alert(1)", "/page", ""])(
    "leaves %s as text",
    (address) => {
      expect(isWebAddress(address)).toBe(false);
    },
  );
});
