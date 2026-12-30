"use client";

import { useEffect, useState } from "react";
import type { FoundNote, NoteListing } from "@/notes/notes";
import { onNoteSaved } from "./note-drafts";
import { searchNotes } from "./notes-actions";

/** How long typing pauses before the search runs. */
const PAUSE_MS = 120;

/**
 * Searching the Notes in the Notebook being viewed, or all of them for null.
 * `viewed` is what the list shows without a search.
 */
export function useNoteSearch(viewing: string | null, viewed: NoteListing[] | null) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<FoundNote[] | null>(null);
  const [failed, setFailed] = useState(false);
  // Counts saves, after which other Notes may match.
  const [saves, setSaves] = useState(0);
  const searching = query.trim() !== "";

  useEffect(() => onNoteSaved(() => setSaves((count) => count + 1)), []);

  useEffect(() => {
    if (!searching) {
      return;
    }
    let wanted = true;
    const timer = window.setTimeout(() => {
      searchNotes(query, viewing).then(
        (found) => {
          if (wanted) {
            setResults(found);
            setFailed(false);
          }
        },
        () => wanted && setFailed(true),
      );
    }, PAUSE_MS);
    return () => {
      wanted = false;
      window.clearTimeout(timer);
    };
  }, [searching, query, viewing, viewed, saves]);

  const search = (typed: string) => {
    setQuery(typed);
    if (typed.trim() === "") {
      setResults(null);
      setFailed(false);
    }
  };

  // A Note deleted or moved away since is no longer one of the results.
  const shown: (NoteListing | FoundNote)[] | null =
    searching && results !== null
      ? results.filter((result) => viewed?.some((note) => note.id === result.id))
      : viewed;

  /** The first result for what is typed now, even if the list has not caught up. */
  const first = async (): Promise<string | null> => {
    if (!searching) {
      return null;
    }
    try {
      return (await searchNotes(query, viewing))[0]?.id ?? null;
    } catch {
      setFailed(true);
      return null;
    }
  };

  return {
    query,
    search,
    clear: () => search(""),
    first,
    shown,
    failed,
    nothing: searching && !failed && results !== null && shown?.length === 0,
  };
}
