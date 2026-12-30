"use client";

import { noteDrafts } from "./note-drafts";
import { suggestTitle } from "./notes-actions";

/** How long after typing stops a Suggested title is asked for (issue #64). */
export const SUGGEST_AFTER_MS = 2_000;

/**
 * Asks the server for a Note's Suggested title once what was typed in it is
 * saved, so the text the server sends is the text on the page. Never while
 * offline; a failed call is silent (issue #64). `wanted` is asked again
 * before the answer is used, as the owner may have titled the Note meanwhile.
 * Null when there is no suggestion to show.
 */
export async function askForTitle(id: string, wanted: () => boolean): Promise<string | null> {
  if (!navigator.onLine || !wanted() || !(await noteDrafts.settle(id)) || !wanted()) {
    return null;
  }
  try {
    const suggestion = await suggestTitle(id);
    return wanted() ? suggestion : null;
  } catch {
    return null;
  }
}
