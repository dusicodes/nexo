import type { JSONContent } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { lineLinkingTo, linksIn, renameLinks } from "./links";
import { parseMarkdown } from "./markdown";

const FENCED = "```\n[[A]]\n```";

describe("finding the Links in a body", () => {
  it.each([
    ["one", "See [[Atlas]] first", ["Atlas"]],
    ["several, in lists and quotes", "- [[A]]\n- [ ] [[B]]\n\n> [[C]]", ["A", "B", "C"]],
    ["titles with marks in them", "[[a_b_c]], [[2 * 3]] and [[C# notes]]", ["a_b_c", "2 * 3", "C# notes"]],
    ["one in bold", "**see [[A]]**", ["A"]],
    ["none in code", "`[[A]]` and ``x ` [[B]]``", []],
    ["none in a code block", `${FENCED}\n\n[[B]]`, ["B"]],
    ["none in a code block within a list", "- a\n\n  ```\n  [[A]]\n  ```\n- [[B]]", ["B"]],
    ["none in a code block left open", "[[B]]\n\n```\n[[A]]", ["B"]],
    ["one after a lone backtick", "it`s [[A]]", ["A"]],
    ["no alias", "[[A|that one]]", []],
    ["no embedded Note", "![[A]]", []],
    ["nothing empty", "[[]] [[ ]]", []],
    ["nothing escaped", "\\[\\[A\\]\\]", []],
  ])("finds %s", (_, body, titles) => {
    expect(linksIn(body)).toEqual(titles);
    expect(shown(parseMarkdown(body))).toEqual(titles); // The editor shows the same ones.
  });
});

describe("renaming Links", () => {
  it("rewrites every Link to the title, ignoring case, and nothing else", () => {
    const body = "Atlas: [[Atlas]], [[ATLAS]], [[Atlas 2]], `[[Atlas]]`\n\n```\n[[Atlas]]\n```";

    expect(renameLinks(body, "atlas", "Map $1")).toBe(
      "Atlas: [[Map $1]], [[Map $1]], [[Atlas 2]], `[[Atlas]]`\n\n```\n[[Atlas]]\n```",
    );
  });
});

describe("the line a Link is in", () => {
  it("is the first one with it, without marks", () => {
    expect(lineLinkingTo("# Plans\n\nnot this\n- [ ] ask **Dad** about [[Atlas]]\n[[Atlas]]", "atlas")).toBe(
      "ask Dad about Atlas",
    );
  });

  it("is nothing when no Link points there", () => {
    expect(lineLinkingTo("`[[Atlas]]`", "Atlas")).toBeNull();
  });
});

function shown(node: JSONContent): string[] {
  return node.type === "noteLink" ? [node.attrs?.title] : (node.content ?? []).flatMap(shown);
}
