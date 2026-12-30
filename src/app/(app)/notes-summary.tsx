"use client";

import { useEffect, useRef, useState } from "react";
import { firstLine } from "@/notes/first-line";
import type { NoteListing } from "@/notes/notes";
import { listedName } from "./notes";
import { acceptSuggestedTitle, dismissSuggestedTitle, loadNotes, saveNote } from "./notes-actions";
import { askForTitle, SUGGEST_AFTER_MS } from "./suggest-title";

/** How many Notes the Notes Panel lists. */
const PANEL_NOTE_LIMIT = 4;

/**
 * Notes as a Panel (ADR-0001): the latest Notes, each opening in the Focus,
 * and a line for a quick Note. Notes is either the Focus or a Panel, never
 * both, so this loads its own.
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

  const change = (id: string, to: Partial<NoteListing>) =>
    setNotes((shown) => shown?.map((note) => (note.id === id ? { ...note, ...to } : note)) ?? null);

  // Waiting quick Notes' Suggested titles; cleared when the Panel goes.
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const waiting = timers.current;
    return () => waiting.forEach((timer) => window.clearTimeout(timer));
  }, []);

  const suggestLater = (id: string) => {
    const timer = window.setTimeout(() => {
      timers.current.delete(timer);
      void askForTitle(id, () => true).then(
        (suggestedTitle) =>
          suggestedTitle !== null &&
          setNotes(
            (shown) =>
              shown?.map((note) =>
                note.id === id && note.title === "" ? { ...note, suggestedTitle } : note,
              ) ?? null,
          ),
      );
    }, SUGGEST_AFTER_MS);
    timers.current.add(timer);
  };

  const accept = async ({ id, suggestedTitle }: NoteListing) => {
    change(id, { title: suggestedTitle ?? "", suggestedTitle: null });
    try {
      const title = await acceptSuggestedTitle(id);
      change(id, title === null ? { title: "" } : { title });
    } catch {
      change(id, { title: "", suggestedTitle });
    }
  };

  const dismiss = (id: string) => {
    change(id, { suggestedTitle: null });
    void dismissSuggestedTitle(id).catch(() => {});
  };

  // The one Tab and Escape in the quick-capture line are for.
  const offered = notes?.find((note) => note.title === "" && note.suggestedTitle !== null) ?? null;

  return (
    <>
      {failed || notes?.length === 0 ? (
        <p className="font-serif text-sm text-muted-foreground italic">
          {failed ? "Couldn't load your Notes." : "Nothing written yet."}
        </p>
      ) : (
        <NoteList notes={notes} onOpen={onOpen} onAccept={(note) => void accept(note)} />
      )}
      <QuickNote
        onWritten={(note) => {
          setNotes((shown) => [note, ...(shown ?? [])].slice(0, PANEL_NOTE_LIMIT));
          suggestLater(note.id);
        }}
        onSuggestionKey={(key) => {
          if (offered === null) {
            return false;
          }
          if (key === "Tab") {
            void accept(offered);
          } else {
            dismiss(offered.id);
          }
          return true;
        }}
      />
    </>
  );
}

function NoteList({
  notes,
  onOpen,
  onAccept,
}: {
  notes: NoteListing[] | null;
  onOpen: (item?: string) => void;
  /** Makes a Note's Suggested title its title. */
  onAccept: (note: NoteListing) => void;
}) {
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
          {note.title === "" && note.suggestedTitle !== null && (
            <button
              type="button"
              className="block w-full truncate text-left font-serif text-[13.5px] text-muted-foreground italic hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              onClick={() => onAccept(note)}
            >
              {note.suggestedTitle}? <kbd className="font-sans text-xs not-italic">Tab</kbd>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * A line for writing a quick Note without leaving the Focus: Enter makes an
 * untitled Note in no Notebook with the line as its body, and clears the line
 * for the next. A Note that couldn't be saved keeps its text in the line.
 */
function QuickNote({
  onWritten,
  onSuggestionKey,
}: {
  onWritten: (note: NoteListing) => void;
  /** Tab accepts a Suggested title on offer and Escape dismisses it; true if one was. */
  onSuggestionKey: (key: "Tab" | "Escape") => boolean;
}) {
  const [line, setLine] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  // A retry keeps the id, so a save that landed but went unanswered isn't made twice.
  const pending = useRef<{ id: string; body: string } | null>(null);

  const write = async () => {
    const body = line.trim();
    if (body === "" || saving) {
      return;
    }
    if (pending.current?.body !== body) {
      pending.current = { id: crypto.randomUUID(), body };
    }
    const { id } = pending.current;
    setSaving(true);
    try {
      await saveNote(id, { body });
      pending.current = null;
      onWritten({
        id,
        title: "",
        firstLine: firstLine(body),
        notebookId: null,
        day: null,
        editedAt: new Date().toISOString(),
        suggestedTitle: null,
      });
      // Text typed while it saved is the next Note, so only the saved line goes.
      setLine((typed) => (typed.trim() === body ? "" : typed));
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {/* A textarea so a long Note wraps onto more lines; Enter still saves it. */}
      <textarea
        rows={1}
        value={line}
        placeholder="Write a quick Note…"
        aria-label="Write a quick Note"
        className="mt-3 block field-sizing-content w-full resize-none rounded-[10px] bg-muted px-2.5 py-[7px] text-base outline-none placeholder:font-serif placeholder:text-faint placeholder:italic focus-visible:ring-2 focus-visible:ring-ring md:text-sm"
        onChange={(event) => setLine(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            void write();
          } else if (
            (event.key === "Tab" || event.key === "Escape") &&
            !(event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) &&
            onSuggestionKey(event.key)
          ) {
            event.preventDefault();
          }
        }}
      />
      {failed && (
        <p role="alert" className="mt-1.5 font-serif text-[13px] text-muted-foreground italic">
          Couldn&apos;t save that Note. Press Enter to try again.
        </p>
      )}
    </>
  );
}
