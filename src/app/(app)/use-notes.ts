"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { isBlank } from "@/notes/blank";
import { entryTitle, JOURNAL } from "@/notes/journal";
import { firstLine } from "@/notes/first-line";
import { renameLinks } from "@/notes/links";
import type { Backlink, NoteListing, NoteSnapshot, Renamed } from "@/notes/notes";
import { cleanTitle, titleKey, type TitleClash } from "@/notes/titles";
import type { LocalDate } from "@/tasks/local-date";
import { noteDrafts, onNoteSaved } from "./note-drafts";
import {
  deleteNote,
  discardEmptyNote,
  dismissSuggestedTitle,
  loadBacklinks,
  loadNote,
  loadNotebooks,
  loadNotes,
  loadSuggestedTitles,
  loadVimMotions,
  restoreNote,
  switchSuggestedTitles,
  undoRename,
} from "./notes-actions";
import { askForTitle, SUGGEST_AFTER_MS } from "./suggest-title";
import { useNotebooks } from "./use-notebooks";

/** How long an "… · Undo" toast stays up. */
const UNDO_MS = 5_000;

/** The Note on the page, as it was opened; what is typed in it since is in `current`. */
export type OpenNote = {
  id: string;
  title: string;
  body: string;
  notebookId: string | null;
  /** The day it is the Entry for, or null for a Note that is none. */
  day: LocalDate | null;
};

/** Where a Note is shown: its Notebook, the Journal for an Entry, or null for none. */
const placeOf = (note: { notebookId: string | null; day: LocalDate | null }) =>
  note.day === null ? note.notebookId : JOURNAL;

/** What the owner just did, as the toast says it, and how to take it back. */
export type Undoable = { label: string; undo: () => Promise<void> };

/** The Notes that link to a Note. */
type LinkedFrom = { id: string; links: Backlink[] };

const notKept = (title: string) =>
  `Another Note is already called “${title}”, so that title wasn't kept.`;

/**
 * The list of Notes and the one that is open, for the Notes Focus. `first` is
 * the Note to open with (one clicked in the Panel); otherwise the latest one.
 */
export function useNotes(first: string | null) {
  const [notes, setNotes] = useState<NoteListing[] | null>(null);
  const [open, setOpen] = useState<OpenNote | null>(null);
  // Counts the times a Note was put on the page, each with an editor of its own.
  const [opening, setOpening] = useState(0);
  const [clash, setClash] = useState<TitleClash | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  // A Note that has the title today's Entry would have, offered in its place.
  const [titledToday, setTitledToday] = useState<NoteListing | null>(null);
  const [undoable, setUndoable] = useState<Undoable | null>(null);
  const [linkedFrom, setLinkedFrom] = useState<LinkedFrom | null>(null);
  // Counts the times a title changed, after which other Notes may link here.
  const [titlesSaved, setTitlesSaved] = useState(0);
  // The open Note as last typed; a refused title goes back to the one it has.
  const current = useRef<OpenNote | null>(null);
  // Counts what was asked to be shown, so a Note that loads late never replaces a later choice.
  const asked = useRef(0);
  // Whether Suggested titles are switched on; null until known.
  const [suggesting, setSuggesting] = useState<boolean | null>(null);
  // The same, for timers set before the last render.
  const suggestingNow = useRef(false);
  // Whether a Note's body takes Vim motions; on until known otherwise, as unset means on.
  const [vim, setVim] = useState(true);
  // Waits for typing in the open Note to stop before asking for a Suggested title.
  const suggestTimer = useRef<number | undefined>(undefined);

  const reload = () =>
    loadNotes().then(setNotes, () => setMessage("Couldn't load your Notes again."));

  const books = useNotebooks({
    openNote: () => current.current,
    notebookOf: (id) =>
      (current.current?.id === id ? current.current : notes?.find((note) => note.id === id))
        ?.notebookId ?? null,
    place: (ids, notebookId) => {
      const put = <T extends { id: string }>(note: T) =>
        ids.includes(note.id) ? { ...note, notebookId } : note;
      current.current = current.current && put(current.current);
      setOpen((shown) => shown && put(shown));
      setNotes((shown) => shown?.map(put) ?? null);
    },
    reload,
    say: setMessage,
    offerUndo: setUndoable,
    withdrawUndo: (undoable) => setUndoable((shown) => (shown === undoable ? null : shown)),
  });
  const { setNotebooks } = books;
  /** The Notes in the Notebook being viewed; in the Journal, by day, the latest first. */
  const viewed =
    books.viewing === null
      ? notes
      : books.viewing === JOURNAL
        ? (notes?.filter((note) => note.day !== null).sort(byDay) ?? null)
        : (notes?.filter((note) => note.notebookId === books.viewing) ?? null);

  const show = (note: OpenNote | null) => {
    asked.current += 1;
    setTitledToday(null);
    current.current = note;
    setOpen(note);
    setOpening((count) => count + 1);
    setClash(null);
  };

  useEffect(() => {
    let wanted = true;
    const start = async () => {
      const [loaded, notebooks, on, vimOn] = await Promise.all([
        loadNotes(),
        loadNotebooks(),
        loadSuggestedTitles(),
        loadVimMotions(),
      ]);
      if (!wanted) {
        return;
      }
      setVim(vimOn);
      setNotes(loaded);
      setNotebooks(notebooks);
      setSuggesting(on);
      suggestingNow.current = on;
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
      window.clearTimeout(suggestTimer.current);
      const left = current.current;
      current.current = null;
      if (left !== null) {
        void leave(left);
      }
    };
  }, [first, setNotebooks]);

  const openId = open?.id;
  useEffect(() => {
    if (openId === undefined) {
      return;
    }
    let wanted = true;
    loadBacklinks(openId).then(
      (links) => wanted && setLinkedFrom({ id: openId, links }),
      () => wanted && setMessage("Couldn't load the Notes that link here."),
    );
    return () => {
      wanted = false;
    };
  }, [openId, titlesSaved]);

  /** Opens the open Note anew, after its body or title changed on the server. */
  const reopen = async (id: string) => {
    if (current.current?.id !== id) {
      return;
    }
    const ask = asked.current;
    const note = await fetchNote(id).catch(() => null);
    if (note !== null && asked.current === ask) {
      show(note);
    }
  };

  /** Takes a rename back; the open Note may be the renamed one, or one that links to it. */
  const unrename = async (renamed: Renamed) => {
    const changed = [renamed.id, ...renamed.linking.map((note) => note.id)];
    const openId = current.current?.id;
    if (openId !== undefined) {
      await noteDrafts.settle(openId);
    }
    try {
      await undoRename(renamed);
    } catch {
      setMessage(`Couldn't change the title back to “${renamed.from}”.`);
      return;
    }
    if (openId !== undefined && changed.includes(openId)) {
      await reopen(openId);
    }
    setTitlesSaved((count) => count + 1);
    await reload();
  };

  const onRenamed = useEffectEvent((renamed: Renamed) => {
    const { id, from, to, linking } = renamed;
    // What is still unsaved elsewhere would bring the old title back.
    for (const other of noteDrafts.ids()) {
      const body = noteDrafts.unsaved(other)?.body;
      if (body !== undefined && renameLinks(body, from, to) !== body) {
        noteDrafts.write(other, { body: renameLinks(body, from, to) });
      }
    }
    if (linking.some((note) => note.id === id)) {
      void reopen(id);
    }
    const others = linking.length === 1 ? "1 Note now says" : `${linking.length} Notes now say`;
    setUndoable({ label: `Renamed. ${others} “${to}”`, undo: () => unrename(renamed) });
    void reload();
  });

  /** A Note started as today's Entry was kept as a plain Note instead, as another tab got there first. */
  const onNotEntry = useEffectEvent((id: string) => {
    setMessage(
      "Today already has an Entry, or a Note with its title, so this was kept as a Note of its own.",
    );
    void reopen(id);
    void reload();
  });

  useEffect(
    () =>
      onNoteSaved((id, saved, changes) => {
        if (changes.title !== undefined) {
          setTitlesSaved((count) => count + 1);
        }
        if (saved.renamed !== null) {
          onRenamed(saved.renamed);
        }
        if (saved.notEntry) {
          onNotEntry(id);
        }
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
  const list = ({ id, title, body, notebookId, day }: OpenNote) =>
    setNotes((shown) => [
      {
        id,
        title,
        firstLine: firstLine(body),
        notebookId,
        day,
        editedAt: new Date().toISOString(),
        // A title typed replaces the Suggested title, as saving it will on the server.
        suggestedTitle:
          title === "" ? (shown?.find((listed) => listed.id === id)?.suggestedTitle ?? null) : null,
      },
      ...(shown ?? []).filter((listed) => listed.id !== id),
    ]);

  const offer = (id: string, suggestedTitle: string | null) =>
    setNotes(
      (shown) =>
        shown?.map((listed) =>
          listed.id === id && listed.title === "" ? { ...listed, suggestedTitle } : listed,
        ) ?? null,
    );

  /**
   * Asks for a Suggested title for the open Note about two seconds after
   * typing in it stops, if it is untitled. The server decides the rest: the
   * switch, a few words, once per Note.
   */
  const suggestLater = () => {
    window.clearTimeout(suggestTimer.current);
    const note = current.current;
    if (note === null || note.title !== "" || note.day !== null || !suggestingNow.current) {
      return;
    }
    const { id } = note;
    suggestTimer.current = window.setTimeout(() => {
      void askForTitle(id, () => current.current?.id === id && current.current.title === "").then(
        (suggestion) => suggestion !== null && offer(id, suggestion),
      );
    }, SUGGEST_AFTER_MS);
  };

  /** Escape: the open Note's Suggested title goes, and no other is made for it. */
  const dismissSuggestion = () => {
    const id = current.current?.id;
    if (id !== undefined) {
      offer(id, null);
      void dismissSuggestedTitle(id).catch(() => {});
    }
  };

  /** Switches Suggested titles on or off; off takes away every one not yet accepted. */
  const switchSuggestions = async (on: boolean) => {
    try {
      await switchSuggestedTitles(on);
    } catch {
      setMessage(`Couldn't switch Suggested titles ${on ? "on" : "off"}.`);
      return;
    }
    setSuggesting(on);
    suggestingNow.current = on;
    if (on) {
      suggestLater();
    } else {
      window.clearTimeout(suggestTimer.current);
      setNotes((shown) => shown?.map((listed) => ({ ...listed, suggestedTitle: null })) ?? null);
    }
  };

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
        books.reveal(placeOf(note));
        show(note);
      }
    } catch {
      setMessage("Couldn't open that Note.");
    }
  };

  /** Starts a Note in the Notebook being viewed; in the Journal, today's Entry. */
  const startNote = (today: LocalDate) => {
    if (books.viewing === JOURNAL) {
      todaysEntry(today);
      return;
    }
    setMessage(null);
    const note = current.current;
    if (note !== null && isBlank(note) && note.day === null) {
      if (note.notebookId !== books.viewing) {
        void books.put(note.id, note.notebookId, books.viewing);
      }
      return;
    }
    close();
    show({
      id: crypto.randomUUID(),
      title: "",
      body: "",
      notebookId: books.viewing,
      day: null,
    });
  };

  /**
   * Opens today's Entry, or starts it, titled with the date. If another Note
   * already has that title, offers to open that one instead.
   */
  const todaysEntry = (today: LocalDate) => {
    setMessage(null);
    books.view(JOURNAL);
    if (current.current?.day === today) {
      return;
    }
    const entry = notes?.find((note) => note.day === today);
    if (entry !== undefined) {
      void openNote(entry.id);
      return;
    }
    const title = entryTitle(today);
    const titled = notes?.find((note) => titleKey(note.title) === titleKey(title));
    if (titled !== undefined) {
      setTitledToday(titled);
      return;
    }
    close();
    show({
      id: crypto.randomUUID(),
      title,
      body: "",
      notebookId: null,
      day: today,
    });
  };

  /**
   * Opens the Note a Link names. An Unresolved Link starts one with that title,
   * in the Notebook of the Note it was followed from; true if so.
   */
  const followLink = (linked: string): boolean => {
    const found = notes?.find((note) => titleKey(note.title) === titleKey(linked));
    if (found !== undefined) {
      void openNote(found.id);
      return false;
    }
    setMessage(null);
    const startIn = current.current?.notebookId ?? null;
    close();
    const note = {
      id: crypto.randomUUID(),
      title: cleanTitle(linked),
      body: "",
      notebookId: startIn,
      day: null,
    };
    books.reveal(startIn);
    show(note);
    noteDrafts.write(note.id, { title: note.title, startIn });
    void noteDrafts.settle(note.id);
    list(note);
    return true;
  };

  const changeBody = (body: string) => {
    if (current.current === null) {
      return;
    }
    const note = { ...current.current, body };
    current.current = note;
    noteDrafts.write(note.id, {
      body,
      ...(note.day === null ? { startIn: note.notebookId } : { startOn: note.day }),
    });
    list(note);
    suggestLater();
  };

  const changeTitle = (typed: string) => {
    setClash(null);
    const title = cleanTitle(typed);
    // An Entry's title is its day.
    if (current.current === null || current.current.day !== null || title === current.current.title) {
      return;
    }
    const note = { ...current.current, title };
    current.current = note;
    noteDrafts.write(note.id, { title, startIn: note.notebookId });
    list(note);
    // Not asked while the title is being typed: clearing it may be the start of a new one.
    window.clearTimeout(suggestTimer.current);
  };

  /** Saves the open Note without waiting for a pause, as when its title is done. */
  const saveNow = () => {
    if (current.current !== null) {
      void noteDrafts.settle(current.current.id);
      // A title left empty lets another Suggested title be made.
      suggestLater();
    }
  };

  /** Deletes the open Note and opens the next of `shown`, the Notes in the list. */
  const deleteOpen = (shown: NoteListing[] | null) => {
    const note = current.current;
    if (note === null) {
      return;
    }
    setMessage(null);
    const listed = notes?.find((other) => other.id === note.id);
    const next = shown?.find((other) => other.id !== note.id);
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
    const undo = { label: "Note deleted", undo: () => undelete(snapshot) };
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

  const undelete = async (deleted: Promise<NoteSnapshot>) => {
    let snapshot: NoteSnapshot;
    try {
      snapshot = await deleted;
    } catch {
      return; // It was never deleted, and the page already says so.
    }
    try {
      const restored = await restoreNote(snapshot);
      setMessage(null);
      close();
      books.reveal(placeOf(restored));
      show(restored);
    } catch {
      // The snapshot is all that is left of the Note, so it can be tried again.
      setMessage("Couldn't bring that Note back. Try Undo again.");
      const again = () => undelete(Promise.resolve(snapshot));
      setUndoable({ label: "Note deleted", undo: again });
      return;
    }
    await reload();
  };

  const undo = () => {
    setUndoable(null);
    void undoable?.undo();
  };

  return {
    notes,
    viewed,
    books,
    open,
    /** The open Note's Suggested title, or null while there is none. */
    suggestion:
      (open !== null && notes?.find((note) => note.id === open.id)?.suggestedTitle) || null,
    suggesting,
    switchSuggestions,
    dismissSuggestion,
    /** Whether a Note's body takes Vim motions. */
    vim,
    opening,
    clash,
    message,
    // Offered only while the Journal is viewed.
    titledToday: books.viewing === JOURNAL ? titledToday : null,
    undoable,
    backlinks: linkedFrom !== null && linkedFrom.id === open?.id ? linkedFrom.links : [],
    openNote,
    startNote,
    todaysEntry,
    followLink,
    changeBody,
    changeTitle,
    saveNow,
    deleteOpen,
    undo,
  };
}

/** A Note as last typed: text still waiting to be saved wins over what is stored. */
async function fetchNote(id: string): Promise<OpenNote> {
  try {
    const { title, body, notebookId, day } = await loadNote(id);
    const unsaved = noteDrafts.unsaved(id);
    return {
      id,
      title: unsaved?.title ?? title,
      body: unsaved?.body ?? body,
      notebookId,
      day,
    };
  } catch (error) {
    const unsaved = noteDrafts.unsaved(id);
    if (unsaved === undefined) {
      throw error;
    }
    // A new Note whose first save has not worked yet is only here.
    const { body = "", startIn = null, startOn = null } = unsaved;
    const title = startOn === null ? (unsaved.title ?? "") : entryTitle(startOn);
    return { id, title, body, notebookId: startIn, day: startOn };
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

/** Entries by day, the latest first. */
const byDay = (a: NoteListing, b: NoteListing) => (b.day ?? "").localeCompare(a.day ?? "");
