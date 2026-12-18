"use client";

import { useEffect, useRef, useState } from "react";
import { isBlank } from "@/notes/blank";
import { firstLine } from "@/notes/first-line";
import type { NoteListing, NoteSnapshot } from "@/notes/notes";
import { cleanTitle, type TitleClash } from "@/notes/titles";
import { noteDrafts, onNoteSaved } from "./note-drafts";
import { deleteNote, discardEmptyNote, loadNote, loadNotes, restoreNote } from "./notes-actions";

/** How long the "Note deleted · Undo" toast stays up. */
const UNDO_MS = 5_000;

/** The Note on the page, as it was opened; what is typed in it since is in `current`. */
export type OpenNote = { id: string; title: string; body: string };

/** A delete that can still be undone; the snapshot arrives once the server has deleted it. */
type Undoable = { snapshot: Promise<NoteSnapshot> };

const notKept = (title: string) =>
  `Another Note is already called “${title}”, so that title wasn't kept.`;

/**
 * The list of Notes and the one that is open, for the Notes Focus. `first` is
 * the Note to open with (one clicked in the Panel); otherwise the latest one.
 */
export function useNotes(first: string | null) {
  const [notes, setNotes] = useState<NoteListing[] | null>(null);
  const [open, setOpen] = useState<OpenNote | null>(null);
  const [clash, setClash] = useState<TitleClash | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [undoable, setUndoable] = useState<Undoable | null>(null);
  // The open Note as last typed; a refused title goes back to the one it has.
  const current = useRef<OpenNote | null>(null);
  // Counts what was asked to be shown, so a Note that loads late never replaces a later choice.
  const asked = useRef(0);

  const show = (note: OpenNote | null) => {
    asked.current += 1;
    current.current = note;
    setOpen(note);
    setClash(null);
  };

  useEffect(() => {
    let wanted = true;
    const start = async () => {
      const loaded = await loadNotes();
      if (!wanted) {
        return;
      }
      setNotes(loaded);
      const id = first ?? loaded[0]?.id;
      if (id === undefined) {
        return;
      }
      const note = await fetchNote(id).catch(() => null);
      if (!wanted || asked.current > 0) {
        return;
      }
      if (note === null) {
        setMessage("Couldn't open that Note.");
        return;
      }
      current.current = note;
      setOpen(note);
    };
    start().catch(() => wanted && setMessage("Couldn't load your Notes. Reload to try again."));
    return () => {
      wanted = false;
      const left = current.current;
      current.current = null;
      if (left !== null) {
        void leave(left);
      }
    };
  }, [first]);

  useEffect(
    () =>
      onNoteSaved((id, saved) => {
        if (saved.clash === null) {
          return;
        }
        const refused = saved.clash;
        const note = current.current;
        if (note?.id === id) {
          if (note.title !== refused.title) {
            return; // Typed over since; the next save will tell.
          }
          current.current = { ...note, title: saved.title };
          setClash(refused);
        } else {
          setMessage(notKept(refused.title));
        }
        setNotes(
          (shown) =>
            shown?.map((listed) => (listed.id === id ? { ...listed, title: saved.title } : listed)) ??
            null,
        );
      }),
    [],
  );

  useEffect(() => {
    if (undoable === null) {
      return;
    }
    const timer = window.setTimeout(() => setUndoable(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [undoable]);

  /** Puts the open Note at the top of the list as last typed. */
  const list = ({ id, title, body }: OpenNote) =>
    setNotes((shown) => [
      { id, title, firstLine: firstLine(body), editedAt: new Date().toISOString() },
      ...(shown ?? []).filter((listed) => listed.id !== id),
    ]);

  const unlist = (id: string) =>
    setNotes((shown) => shown?.filter((listed) => listed.id !== id) ?? null);

  /** Lets go of the open Note: saves it, or throws it away if nothing is left in it. */
  const close = () => {
    const note = current.current;
    if (note === null) {
      return;
    }
    current.current = null;
    void leave(note);
    if (isBlank(note)) {
      unlist(note.id);
    }
    if (clash !== null) {
      setMessage(notKept(clash.title));
    }
  };

  const openNote = async (id: string) => {
    if (id === current.current?.id) {
      return;
    }
    setMessage(null);
    close();
    show(null);
    const ask = asked.current;
    try {
      const note = await fetchNote(id);
      if (asked.current === ask) {
        show(note);
      }
    } catch {
      setMessage("Couldn't open that Note.");
    }
  };

  const startNote = () => {
    setMessage(null);
    if (current.current !== null && isBlank(current.current)) {
      return;
    }
    close();
    show({ id: crypto.randomUUID(), title: "", body: "" });
  };

  const changeBody = (body: string) => {
    if (current.current === null) {
      return;
    }
    const note = { ...current.current, body };
    current.current = note;
    noteDrafts.write(note.id, { body });
    list(note);
  };

  const changeTitle = (typed: string) => {
    setClash(null);
    const title = cleanTitle(typed);
    if (current.current === null || title === current.current.title) {
      return;
    }
    const note = { ...current.current, title };
    current.current = note;
    noteDrafts.write(note.id, { title });
    list(note);
  };

  /** Saves the open Note without waiting for a pause, as when its title is done. */
  const saveNow = () => {
    if (current.current !== null) {
      void noteDrafts.settle(current.current.id);
    }
  };

  const deleteOpen = () => {
    const note = current.current;
    if (note === null) {
      return;
    }
    setMessage(null);
    const listed = notes?.find((shown) => shown.id === note.id);
    const next = notes?.find((shown) => shown.id !== note.id);
    unlist(note.id);
    show(null);
    if (next !== undefined) {
      void openNote(next.id);
    }
    if (isBlank(note)) {
      void leave(note);
      return;
    }
    // Saved first, so undoing brings back everything typed.
    const snapshot = noteDrafts.settle(note.id).then((saved) => {
      if (!saved) {
        throw new Error("The Note could not be saved before deleting it.");
      }
      return deleteNote(note.id);
    });
    const undo = { snapshot };
    setUndoable(undo);
    snapshot.catch(() => {
      setUndoable((shown) => (shown === undo ? null : shown));
      setMessage("Couldn't delete that Note.");
      if (listed !== undefined) {
        setNotes((shown) =>
          [...(shown ?? []), listed].sort((a, b) => b.editedAt.localeCompare(a.editedAt)),
        );
      }
    });
  };

  const undoDelete = async () => {
    if (undoable === null) {
      return;
    }
    setUndoable(null);
    let snapshot: NoteSnapshot;
    try {
      snapshot = await undoable.snapshot;
    } catch {
      return; // It was never deleted, and the page already says so.
    }
    try {
      const restored = await restoreNote(snapshot);
      setMessage(null);
      close();
      show(restored);
    } catch {
      // The snapshot is all that is left of the Note, so it can be tried again.
      setMessage("Couldn't bring that Note back. Try Undo again.");
      setUndoable({ snapshot: Promise.resolve(snapshot) });
      return;
    }
    await loadNotes().then(setNotes, () =>
      setMessage("The Note is back, but the list couldn't be loaded again."),
    );
  };

  return {
    notes,
    open,
    clash,
    message,
    undoable: undoable !== null,
    openNote,
    startNote,
    changeBody,
    changeTitle,
    saveNow,
    deleteOpen,
    undoDelete,
  };
}

/** A Note as last typed: text still waiting to be saved wins over what is stored. */
async function fetchNote(id: string): Promise<OpenNote> {
  const unsaved = noteDrafts.unsaved(id);
  try {
    const { title, body } = await loadNote(id);
    return { id, title, body, ...unsaved };
  } catch (error) {
    if (unsaved === undefined) {
      throw error;
    }
    // A new Note whose first save has not worked yet is only here.
    return { id, title: "", body: "", ...unsaved };
  }
}

/**
 * Saves a Note the owner has left, and throws it away if nothing is left in it
 * once that save is in. The server decides, so a title typed last still keeps it.
 */
async function leave({ id, body }: OpenNote): Promise<void> {
  void noteDrafts.settle(id);
  if (body.trim() === "") {
    await noteDrafts.stored(id);
    await discardEmptyNote(id).catch(() => {});
  }
}
