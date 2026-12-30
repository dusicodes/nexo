import type { JSONContent } from "@tiptap/core";
import { parseMarkdown } from "./markdown";

/** Longer than any list shows on one line. */
const MAX_LENGTH = 140;

/**
 * The words of a Note's body on one line, without Markdown marks: what stands
 * for an untitled Note in a list, and what shows under a titled one. Empty
 * for an empty body.
 */
export function firstLine(body: string): string {
  // Enough of the body for the line; the rest need not be read.
  for (const block of parseMarkdown(body.slice(0, 2000)).content ?? []) {
    const line = textOf(block).replace(/\s+/g, " ").trim();
    if (line !== "") {
      return line.slice(0, MAX_LENGTH);
    }
  }
  return "";
}

/** All the words of a Note's body on one line, without Markdown marks. */
export function plainText(body: string): string {
  return textOf(parseMarkdown(body)).replace(/\s+/g, " ").trim();
}

function textOf(node: JSONContent): string {
  if (node.type === "text") {
    return node.text ?? "";
  }
  if (node.type === "noteLink") {
    return node.attrs?.title ?? "";
  }
  // Only words within one line join up; blocks and line breaks keep a space between.
  const gap = node.content?.some((child) => child.type === "text" || child.type === "noteLink") ? "" : " ";
  return node.type === "hardBreak" ? " " : (node.content ?? []).map(textOf).join(gap);
}
