import { firstLine } from "./first-line";
import { LINK, titleKey } from "./titles";

/**
 * Links between Notes (GLOSSARY.md), as they stand in a body: `[[Title]]`.
 * `[[Title|text]]` and `![[Title]]` are not Links, and nothing in code is.
 */

/**
 * What to step over, then a Link. In order: a code block, inside a list or a
 * quote too, up to its closing fence or the end; code in a line, within one
 * paragraph; an escaped character; an embedded Note.
 */
const LINK_OR_SKIP = new RegExp(
  [
    String.raw`^[ \t>]*(?:(?:[-*+]|\d+[.)]) +)*(\`{3,}|~{3,})[^\n\`]*(?:\n(?![ \t>]*\1)[^\n]*)*(?:\n[ \t>]*\1[\`~]*)?`,
    String.raw`(?<!\`)(\`+)(?!\`)(?:(?!\n[ \t]*\n)[^])*?(?<!\`)\2(?!\`)`,
    String.raw`\\[^]`,
    String.raw`!\[\[[^[\]\n]+\]\]`,
    LINK,
  ].join("|"),
  "gm",
);

/** The titles a body links to, as written and in order. */
export function linksIn(body: string): string[] {
  return [...body.matchAll(LINK_OR_SKIP)].flatMap((match) => match[3] ?? []);
}

/** The body with every Link to `from` pointing at `to` instead. */
export function renameLinks(body: string, from: string, to: string): string {
  const key = titleKey(from);
  return body.replace(LINK_OR_SKIP, (match: string, _fence, _ticks, title?: string) =>
    title !== undefined && titleKey(title) === key ? `[[${to}]]` : match,
  );
}

/** The words of the first line of a body that links to `title`, or null if none does. */
export function lineLinkingTo(body: string, title: string): string | null {
  const key = titleKey(title);
  for (const match of body.matchAll(LINK_OR_SKIP)) {
    if (match[3] !== undefined && titleKey(match[3]) === key) {
      const start = body.lastIndexOf("\n", match.index) + 1;
      const end = body.indexOf("\n", match.index);
      return firstLine(body.slice(start, end === -1 ? undefined : end));
    }
  }
  return null;
}
