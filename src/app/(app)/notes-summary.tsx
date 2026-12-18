"use client";

import { useEffect, useState } from "react";
import type { NoteListing } from "@/notes/notes";
import { listedName } from "./notes";
import { loadNotes } from "./notes-actions";

/** How many Notes the Notes Panel lists. */
const PANEL_NOTE_LIMIT = 4;

/**
 * Notes as a Panel (ADR-0001): the latest Notes, each opening in the Focus.
 * Notes is either the Focus or a Panel, never both, so this loads its own.
 */
export function NotesSummary({ onOpen }: { onOpen: (item?: string) => void }) {
  const [notes, setNotes] = useState<NoteListing[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    loadNotes(PANEL_NOTE_LIMIT).then(
      (loaded) => current && setNotes(loaded),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, []);

  if (failed || notes?.length === 0) {
    return (
      <p className="font-serif text-sm text-muted-foreground italic">
        {failed ? "Couldn't load your Notes." : "Nothing written yet."}
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-1.5 text-sm">
      {notes?.map((note) => (
        <li key={note.id}>
          <button
            type="button"
            className="block w-full truncate text-left underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            onClick={() => onOpen(note.id)}
          >
            {listedName(note)}
          </button>
        </li>
      ))}
    </ul>
  );
}
