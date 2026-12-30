"use client";

import { useState } from "react";
import type { NameProblem } from "@/notes/notebook-names";
import type { Notebook, NotebookSnapshot } from "@/notes/notebooks";
import { noteDrafts } from "./note-drafts";
import {
  deleteNotebook,
  loadNotebooks,
  makeNotebook,
  moveNote,
  renameNotebook,
  restoreNotebook,
} from "./notes-actions";
import type { OpenNote, Undoable } from "./use-notes";

/** What the Notebooks need of the Notes on the page. */
type NotesOnPage = {
  /** The Note on the page as last typed. */
  openNote: () => OpenNote | null;
  /** The Notebook a Note is in as the page knows it, or null for none. */
  notebookOf: (id: string) => string | null;
  /** Shows Notes as being in a Notebook, or in none. */
  place: (ids: string[], notebookId: string | null) => void;
  reload: () => Promise<void>;
  say: (message: string | null) => void;
  offerUndo: (undoable: Undoable) => void;
  withdrawUndo: (undoable: Undoable) => void;
};

/** What naming a Notebook came to: the Notebook, or why it can't have that name. */
type Named = { notebook: Notebook } | { refusal: string };

const refusal = (problem: NameProblem, name: string): string =>
  ({
    empty: "A Notebook needs a name.",
    long: "That name is too long.",
    reserved: `nexo keeps the name “${name}” for itself.`,
    taken: `There is already a Notebook called “${name}”.`,
  })[problem];

/** The owner's Notebooks, the one being viewed, and which Note is in which. */
export function useNotebooks({
  openNote,
  notebookOf,
  place,
  reload,
  say,
  offerUndo,
  withdrawUndo,
}: NotesOnPage) {
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  /** The id of the Notebook being viewed; null is All. */
  const [viewing, setViewing] = useState<string | null>(null);

  const make = async (name: string): Promise<Named> => {
    const { notebook, problem } = await makeNotebook(name);
    if (notebook === null) {
      return { refusal: refusal(problem, name) };
    }
    setNotebooks((shown) => [...shown, notebook]);
    return { notebook };
  };

  const rename = async (id: string, name: string): Promise<Named> => {
    const { notebook, problem } = await renameNotebook(id, name);
    if (notebook === null) {
      return { refusal: refusal(problem, name) };
    }
    setNotebooks((shown) => shown.map((other) => (other.id === id ? notebook : other)));
    return { notebook };
  };

  /** Deletes a Notebook; its Notes stay, in none. */
  const remove = async ({ id, name }: Notebook) => {
    say(null);
    const note = openNote();
    if (note !== null) {
      // Saved first, so a Note just started counts as one of its Notes.
      await noteDrafts.settle(note.id);
    }
    let snapshot: NotebookSnapshot;
    try {
      snapshot = await deleteNotebook(id);
    } catch {
      say(`Couldn't delete the Notebook “${name}”.`);
      return;
    }
    const now = openNote();
    const noteIds = [...snapshot.noteIds];
    if (now !== null && now.notebookId === id && !noteIds.includes(now.id)) {
      noteIds.push(now.id); // Nothing is written in it yet, so only the page knows it.
    }
    place(noteIds, null);
    setNotebooks((shown) => shown.filter((other) => other.id !== id));
    setViewing((shown) => (shown === id ? null : shown));
    const count = snapshot.noteIds.length;
    const kept = count === 0 ? "" : count === 1 ? ". Its Note is kept" : ". Its Notes are kept";
    offerUndo({
      label: `Deleted the Notebook “${name}”${kept}`,
      undo: () => bringBack({ ...snapshot, noteIds }),
    });
  };

  const bringBack = async (snapshot: NotebookSnapshot) => {
    const { id, name } = snapshot.notebook;
    try {
      await restoreNotebook(snapshot);
    } catch {
      // The snapshot is all that is left of the Notebook, so it can be tried again.
      say(`Couldn't bring the Notebook “${name}” back. Try Undo again.`);
      offerUndo({ label: `Deleted the Notebook “${name}”`, undo: () => bringBack(snapshot) });
      return;
    }
    say(null);
    const note = openNote();
    if (note !== null && note.notebookId === null && snapshot.noteIds.includes(note.id)) {
      place([note.id], id);
    }
    setViewing(id);
    await Promise.all([
      loadNotebooks().then(setNotebooks, () => say("Couldn't load your Notebooks again.")),
      reload(),
    ]);
  };

  /** Puts a Note in a Notebook at once, and takes it back if that can't be stored. */
  const put = async (id: string, from: string | null, to: string | null): Promise<boolean> => {
    place([id], to);
    try {
      // A Note just started has to be stored before it can be moved.
      if (!(await noteDrafts.settle(id))) {
        throw new Error("The Note could not be saved before moving it.");
      }
      await moveNote(id, to);
      return true;
    } catch {
      place([id], from);
      say("Couldn't move that Note.");
      return false;
    }
  };

  /** Moves a Note to a Notebook, or out of its own for null. */
  const move = (id: string, to: Notebook | null) => {
    const from = notebookOf(id);
    const toId = to?.id ?? null;
    if (from === toId) {
      return;
    }
    say(null);
    const moved = put(id, from, toId);
    const was = notebooks.find((notebook) => notebook.id === from);
    const undoable: Undoable = {
      label: to === null ? `Taken out of ${was?.name ?? "its Notebook"}` : `Moved to ${to.name}`,
      undo: async () => {
        if (await moved) {
          await put(id, toId, from);
        }
      },
    };
    offerUndo(undoable);
    void moved.then((stored) => {
      if (!stored) {
        withdrawUndo(undoable);
      }
    });
  };

  /** Goes to All if a Note now on the page isn't in the Notebook being viewed. */
  const reveal = (notebookId: string | null) =>
    setViewing((shown) => (shown === null || shown === notebookId ? shown : null));

  return {
    notebooks,
    setNotebooks,
    viewing,
    view: setViewing,
    reveal,
    make,
    rename,
    remove,
    put,
    move,
  };
}
