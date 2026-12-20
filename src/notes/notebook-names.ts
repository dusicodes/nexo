/**
 * The rules for a Notebook's name (GLOSSARY.md), shared by the Notes module
 * and the page. A name is one short line, and no two Notebooks share one,
 * ignoring case.
 */

/** The longest a name may be: they sit side by side in one row. */
export const NOTEBOOK_NAME_LIMIT = 24;

/** Names nexo keeps for itself: all the Notes, and the Journal. */
const RESERVED = ["All", "Journal"].map(notebookNameKey);

export function cleanNotebookName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

/** What makes two names the same one: their words, ignoring case. */
export function notebookNameKey(name: string): string {
  return cleanNotebookName(name).normalize("NFC").toLowerCase();
}

/** Why a Notebook can't have a name. */
export type NameProblem = "empty" | "long" | "reserved" | "taken";

/** What is wrong with `name` for a Notebook beside `others`, or null if it can have it. */
export function nameProblem(name: string, others: Iterable<string>): NameProblem | null {
  const key = notebookNameKey(name);
  if (key === "") {
    return "empty";
  }
  if (cleanNotebookName(name).length > NOTEBOOK_NAME_LIMIT) {
    return "long";
  }
  if (RESERVED.includes(key)) {
    return "reserved";
  }
  return [...others].some((other) => notebookNameKey(other) === key) ? "taken" : null;
}
