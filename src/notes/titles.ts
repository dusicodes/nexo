/**
 * The rules for a Note's title (GLOSSARY.md), shared by the Notes module and
 * the page. A title is one line. It holds no square brackets and no `|`, because
 * a Link names a Note as `[[Title]]` (ADR-0004), so they are dropped. An empty title
 * means the Note is untitled.
 */
export function cleanTitle(title: string): string {
  return title.replace(/[[\]|]/g, "").replace(/\s+/g, " ").trim();
}

/** What makes two titles the same one: their words, ignoring case. */
export function titleKey(title: string): string {
  return cleanTitle(title).normalize("NFC").toLowerCase();
}

/** `title` itself if none of `taken` is the same, else the first free "title 2", "title 3"… */
export function freeTitle(title: string, taken: Iterable<string>): string {
  const wanted = cleanTitle(title);
  const keys = new Set([...taken].map(titleKey));
  let free = wanted;
  for (let n = 2; keys.has(titleKey(free)); n += 1) {
    free = `${wanted} ${n}`;
  }
  return free;
}

/** A title refused because another Note has it, and one the Note could have instead. */
export type TitleClash = { title: string; free: string };

/** A Link as a pattern, its title in the one group. A title is never empty and holds no `|`. */
export const LINK = String.raw`\[\[([^[\]|\n]*[^[\]|\s][^[\]|\n]*)\]\]`;

/** How much of an untitled Note's text is sent to make a Suggested title (ADR-0005). */
export const SUGGESTION_SENDS = 2_000;
