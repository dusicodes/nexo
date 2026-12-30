import { describe, expect, it } from "vitest";
import { parseMarkdown, writeMarkdown } from "./markdown";

const roundTrip = (markdown: string) => writeMarkdown(parseMarkdown(markdown));

/** A document of one paragraph holding exactly this text, as if typed. */
const typed = (text: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

describe("a Note's Markdown", () => {
  it.each([
    ["nothing", ""],
    ["paragraphs", "One.\n\nTwo."],
    ["a gap the owner left between paragraphs", "a\n\n\n\nb"],
    ["a line break inside a paragraph", "a\nb"],
    ["headings", "# A\n\n## B"],
    ["a bullet list", "- a\n- b"],
    ["a nested list", "- a\n  - b\n  - c\n- d"],
    ["a numbered list", "1. a\n2. b"],
    ["a numbered list that starts later", "3. a\n4. b"],
    ["bullets inside a numbered list", "1. a\n   - b\n2. c"],
    ["checkboxes", "- [ ] a\n- [x] b"],
    ["nested checkboxes", "- [ ] a\n  - [x] b"],
    ["checkboxes after bullets", "- a\n- b\n\n- [ ] c"],
    ["an empty list item", "- a\n- "],
    ["a quote", "> a\n> b"],
    ["a quote of two paragraphs", "> a\n>\n> b"],
    ["a list inside a quote", "> - a\n> - b"],
    ["a code block", "```\nx < 1 && y\n\n  z\n```"],
    ["a code block in a language", "```ts\nlet a = 1\n```"],
    ["a code block holding a fence", "````\n```\n````"],
    ["bold, italic and code", "a **b** *c* `d` ***e***"],
    ["italic inside bold", "**a *b* c** d"],
    ["Markdown marks inside code", "use `a*b` and `[[c]]`"],
    ["a web link", "[t](https://a.b/c?d=1&e=2)"],
    ["a bare web address", "see https://a.b/c_d now"],
    ["a rule between paragraphs", "a\n\n---\n\nb"],
  ])("returns %s unchanged", (_, markdown) => {
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it.each([
    ["a Link to a Note", "Part of [[Distributed systems]]."],
    ["Links with marks in their titles", "[[a_b_c]] and [[2 * 3]]"],
    ["a Link in bold", "**see [[A]]**"],
    ["Links side by side", "[[A]][[A]][[B]]"],
    ["a deeper heading", "### Deep"],
    ["a table", "| a | b |\n| - | - |\n| 1 | 2 |"],
    ["inline HTML", "a <b>c</b> &amp; d"],
    ["an HTML block", "<div>hi</div>"],
    ["an image", "![alt](https://a.b/c.png)"],
    ["a strikethrough", "~~gone~~"],
    ["a footnote", "a[^1]\n\n[^1]: note"],
    ["an email address", "<a@b.c>"],
    ["an underlined heading", "a\n==="],
    ["a link that is not to the web", "[x](notes/a.md)"],
    ["loose stars, underscores and angle brackets", "2 * 3 * 4, a_b_c, a < b > c & d"],
    ["a Windows path", "C:\\dir\\new"],
    ["an alias", "see [[A|that one]] *now*"],
    ["an embedded Note", "![[A]]"],
  ])("keeps %s as the text it is", (_, markdown) => {
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it("reads a Link as one piece, and writes one typed by hand the same way", () => {
    const { content } = parseMarkdown("to [[A *b* c]]").content![0];
    expect(content).toEqual([
      { type: "text", text: "to " },
      { type: "noteLink", attrs: { title: "A *b* c" } },
    ]);
    expect(writeMarkdown(typed("2 * [[A]] * 3"))).toBe("2 * [[A]] * 3");
  });

  it.each(["mailto:me@a.b", "/page", "page.html"])(
    "writes only the text of a link to %s, which it could not read back",
    (href) => {
      const doc = typed("see me");
      Object.assign(doc.content[0].content[0], { marks: [{ type: "link", attrs: { href } }] });

      expect(writeMarkdown(doc)).toBe("see me");
    },
  );

  it.each([
    ["bold ending in a space", [["a ", ""], ["b ", "bold"], ["c", ""]], "a **b** c"],
    ["italic starting with a space", [["a", ""], [" b", "italic"]], "a *b*"],
    ["nothing but a space in bold", [["a", ""], [" ", "bold"], ["b", ""]], "a b"],
    // Markdown has no way to say this, so the words win over the bold.
    ["bold that Markdown cannot say", [["x", ""], ["(b)", "bold"], ["y", ""]], "x(b)y"],
  ])("never stores %s as stray asterisks", (_, parts, markdown) => {
    const content = parts.map(([text, mark]) => ({
      type: "text",
      text,
      ...(mark === "" ? {} : { marks: [{ type: mark }] }),
    }));
    const doc = { type: "doc", content: [{ type: "paragraph", content }] };

    expect(writeMarkdown(doc)).toBe(markdown);
  });

  it("shows an image as its Markdown, not as a link", () => {
    expect(parseMarkdown("![pic](https://a.b/c.png) x")).toEqual(
      typed("![pic](https://a.b/c.png) x"),
    );
  });

  it.each([
    "# hi",
    "- hi",
    "1. hi",
    "> hi",
    "[ ] hi",
    "*hi*",
    "**hi**",
    "`hi`",
    "[A] and *b*",
    "a\\*b",
    "```",
    "---",
    "&amp;",
    "<b>hi</b>",
  ])("brings typed text back as text: %s", (text) => {
    expect(parseMarkdown(writeMarkdown(typed(text)))).toEqual(typed(text));
  });

  // A web address is a link wherever it is read, so these do not come back as bare text.
  it.each([
    ["an address typed without becoming a link", "see https://a.b/c_d now", "see https://a.b/c_d now"],
    ["a web link typed out by hand", "[a](https://b.c)", "\\[a\\](https://b.c)"],
  ])("stores %s without changing the address", (_, text, stored) => {
    expect(writeMarkdown(typed(text))).toBe(stored);
  });

  it("reads Windows line endings", () => {
    expect(roundTrip("a\r\n\r\nb")).toBe("a\n\nb");
  });

  it("stores no trailing blank lines from an empty last paragraph", () => {
    expect(
      writeMarkdown({ type: "doc", content: [...typed("a").content, { type: "paragraph" }] }),
    ).toBe("a");
  });

  it("keeps a web address with brackets in it working", () => {
    const link = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Raft",
              marks: [{ type: "link", attrs: { href: "https://a.b/Raft_(algorithm)" } }],
            },
          ],
        },
      ],
    };

    expect(writeMarkdown(link)).toBe("[Raft](https://a.b/Raft_%28algorithm%29)");
  });
});
