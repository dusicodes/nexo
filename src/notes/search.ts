import { plainText } from "./first-line";

/**
 * Finding Notes by their words (issue #60). Text is searched as it reads,
 * without its Markdown marks, ignoring case.
 */

/** Text with the part that matched set apart. */
export type Marked = { before: string; match: string; after: string };

/** Where the words were found in a Note: in its title, its body or both. */
export type Found = { title: Marked | null; body: Marked | null };

/** How much of a body shows before the match; what follows is cut to fit the line. */
const LEAD = 18;
const FOLLOW = 110;

/**
 * The Notes that hold `query`, those with it in the title first; each group
 * stays in the order given. None when there is nothing to look for.
 */
export function searchIn<T extends { title: string; body: string }>(
  notes: T[],
  query: string,
): { note: T; found: Found }[] {
  const words = query.normalize("NFC").trim().split(/\s+/);
  if (words[0] === "") {
    return [];
  }
  const wanted = new RegExp(words.map((word) => word.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&")).join("\\s+"), "i");
  const results = notes.flatMap((note) => {
    const title = mark(note.title, wanted);
    const body = mark(plainText(note.body), wanted);
    return title === null && body === null
      ? []
      : [{ note, found: { title, body: body && shorten(body) } }];
  });
  return [
    ...results.filter(({ found }) => found.title !== null),
    ...results.filter(({ found }) => found.title === null),
  ];
}

function mark(text: string, wanted: RegExp): Marked | null {
  const composed = text.normalize("NFC");
  const at = wanted.exec(composed);
  return at === null
    ? null
    : {
        before: composed.slice(0, at.index),
        match: at[0],
        after: composed.slice(at.index + at[0].length),
      };
}

/** Only the words around the match, starting at a whole one where there is one. */
function shorten({ before, match, after }: Marked): Marked {
  const near = before.slice(-LEAD);
  const whole = near.slice(near.indexOf(" ") + 1);
  return {
    before: before.length > LEAD ? `…${whole}` : before,
    match,
    after: after.slice(0, FOLLOW),
  };
}
