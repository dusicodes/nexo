"use client";

import { useRef, useState } from "react";
import { cn } from "cn";
import { editedLabel } from "@/notes/edited";
import type { NoteListing } from "@/notes/notes";
import { cleanTitle, type TitleClash } from "@/notes/titles";
import type { LocalDate } from "@/tasks/local-date";
import { useLocalDate } from "./clock";
import { useSaveState } from "./note-drafts";
import { NoteEditor } from "./note-editor";
import { UndoToast } from "./undo-toast";
import { useNotes, type OpenNote } from "./use-notes";

const quiet =
  "text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Notes as the Focus (docs/design/notes.html): the list of Notes beside the
 * one that is open. Hiding the list leaves the Note alone in the middle.
 * While the list shows, the two sit clear of the Panels on the right. On a
 * narrow screen the list and the Note are two steps.
 */
export function Notes({ item }: { item: string | null }) {
  const day = useLocalDate();
  const {
    notes,
    open,
    clash,
    message,
    undoable,
    openNote,
    startNote,
    changeBody,
    changeTitle,
    saveNow,
    deleteOpen,
    undoDelete,
  } = useNotes(item);
  const [listShown, setListShown] = useState(true);
  // Narrow screens only: whether the Note has taken the list's place.
  const [reading, setReading] = useState(item !== null);
  // The Note just started here, whose editor takes the caret.
  const [started, setStarted] = useState(false);

  const choose = (id: string) => {
    setStarted(false);
    setReading(true);
    void openNote(id);
  };
  const start = () => {
    setStarted(true);
    setReading(true);
    startNote();
  };

  return (
    <main className={cn("flex flex-1 flex-col", listShown && "xl:pr-[336px]")}>
      <div
        className={cn(
          "mx-auto flex w-full flex-1 flex-col px-6 pt-8 pb-8 sm:pt-[72px]",
          listShown ? "max-w-[calc(922px+3rem)]" : "max-w-[calc(640px+3rem)]",
        )}
      >
        <div
          className={cn(
            "grid items-start",
            listShown && "md:grid-cols-[230px_minmax(0,1fr)] md:gap-x-[clamp(44px,6.5vw,92px)]",
          )}
        >
          <aside
            aria-label="Your Notes"
            className={cn(
              "-mx-2.5 min-w-0 px-2.5 md:sticky md:top-6 md:max-h-[calc(100vh-3rem)] md:overflow-y-auto",
              reading && "hidden",
              listShown ? "md:block" : "md:hidden",
            )}
          >
            <div className="mb-3 flex items-baseline justify-between gap-4">
              <h1 className="font-serif text-xl text-muted-foreground italic">Notes</h1>
              <button type="button" className={quiet} onClick={start}>
                New Note
              </button>
            </div>
            {notes !== null && day !== null && (
              <NoteList notes={notes} openId={open?.id ?? null} day={day} onChoose={choose} />
            )}
          </aside>

          <div className={cn("min-w-0 md:block", !reading && "hidden")}>
            <div className="mb-2 flex min-h-[22px] items-baseline justify-between gap-4">
              <span>
                <button
                  type="button"
                  className={cn(quiet, "md:hidden")}
                  onClick={() => setReading(false)}
                >
                  ‹ Notes
                </button>
                <button
                  type="button"
                  className={cn(quiet, "hidden md:inline")}
                  onClick={() => setListShown(!listShown)}
                >
                  {listShown ? "Hide list" : "Show list"}
                </button>
              </span>
              {open !== null && (
                <button
                  type="button"
                  className={quiet}
                  onClick={() => {
                    setStarted(false);
                    setReading(false);
                    deleteOpen();
                  }}
                >
                  Delete
                </button>
              )}
            </div>
            {open !== null && day !== null && (
              <OpenNoteView
                key={open.id}
                note={open}
                editedAt={notes?.find((note) => note.id === open.id)?.editedAt ?? null}
                day={day}
                clash={clash}
                autoFocus={started}
                onTitle={changeTitle}
                onTitleDone={saveNow}
                onBody={changeBody}
              />
            )}
            {open === null && notes?.length === 0 && (
              <p className="font-serif text-lg text-muted-foreground italic">
                Nothing written yet. Start with New Note.
              </p>
            )}
          </div>
        </div>

        {message !== null && (
          <p role="status" className="mt-6 font-serif text-base text-muted-foreground italic">
            {message}
          </p>
        )}

        {/* Only keys for features that exist; add one when its feature ships. */}
        <footer className="mt-auto flex flex-wrap justify-center gap-x-[22px] gap-y-1 pt-16 text-xs text-faint">
          <span>/ : headings, lists and more</span>
          <span>[] : checkbox</span>
        </footer>
      </div>

      <UndoToast label="Note deleted" shown={undoable} onUndo={() => void undoDelete()} />
    </main>
  );
}

function NoteList({
  notes,
  openId,
  day,
  onChoose,
}: {
  notes: NoteListing[];
  openId: string | null;
  day: LocalDate;
  onChoose: (id: string) => void;
}) {
  return (
    <ul className="-mx-2.5 flex flex-col gap-0.5">
      {notes.map((note) => (
        <li key={note.id}>
          <button
            type="button"
            aria-current={note.id === openId ? "true" : undefined}
            className={cn(
              "block w-full rounded-[10px] px-2.5 py-1.5 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset",
              note.id === openId && "md:bg-muted",
            )}
            onClick={() => onChoose(note.id)}
          >
            <span className="flex items-baseline justify-between gap-2.5">
              <span className="truncate text-[15px]">{listedName(note)}</span>
              <span className="shrink-0 text-[12.5px] text-muted-foreground tabular-nums">
                {editedLabel(note.editedAt, day)}
              </span>
            </span>
            <span className="block truncate text-[13px] text-muted-foreground">
              {note.title === "" ? (
                <span className="font-serif italic">Untitled</span>
              ) : (
                note.firstLine || " "
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What a list calls a Note: its title, or its first line while it is untitled. */
export function listedName(note: NoteListing) {
  return (
    note.title ||
    note.firstLine || <span className="font-serif text-muted-foreground italic">New Note</span>
  );
}

function OpenNoteView({
  note,
  editedAt,
  day,
  clash,
  autoFocus,
  onTitle,
  onTitleDone,
  onBody,
}: {
  note: OpenNote;
  /** Null for a Note nothing has been written in yet. */
  editedAt: string | null;
  day: LocalDate;
  clash: TitleClash | null;
  autoFocus: boolean;
  onTitle: (title: string) => void;
  /** The owner has finished with the title, so it need not wait to be saved. */
  onTitleDone: () => void;
  onBody: (body: string) => void;
}) {
  const [title, setTitle] = useState(note.title);
  const page = useRef<HTMLDivElement>(null);

  const toBody = () => page.current?.querySelector<HTMLElement>(".note-body")?.focus();
  const take = (free: string) => {
    setTitle(free);
    onTitle(free);
    onTitleDone();
  };

  return (
    <div ref={page}>
      <textarea
        rows={1}
        value={title}
        aria-label="Note title"
        placeholder="Untitled"
        className="block field-sizing-content w-full resize-none bg-transparent text-[30px] leading-[1.18] font-medium tracking-[-0.02em] outline-none placeholder:font-serif placeholder:font-normal placeholder:text-faint placeholder:italic sm:text-4xl"
        onChange={(event) => {
          setTitle(event.target.value);
          onTitle(event.target.value);
        }}
        onBlur={() => {
          setTitle(cleanTitle(title));
          onTitleDone();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            toBody();
          }
        }}
      />
      <p role="status" className="mt-2 min-h-5 text-sm leading-5 text-muted-foreground">
        {clash === null ? (
          <SaveLine id={note.id} editedAt={editedAt} day={day} />
        ) : (
          <>
            <span className="font-serif italic">
              Another Note is already called “{clash.title}”.
            </span>{" "}
            <button
              type="button"
              className="text-link underline-offset-4 hover:text-link-hover hover:underline focus-visible:underline focus-visible:outline-none"
              onClick={() => take(clash.free)}
            >
              Use “{clash.free}”
            </button>
          </>
        )}
      </p>
      <div className="mt-5">
        <NoteEditor body={note.body} autoFocus={autoFocus} onChange={onBody} />
      </div>
    </div>
  );
}

function SaveLine({ id, editedAt, day }: { id: string; editedAt: string | null; day: LocalDate }) {
  const state = useSaveState(id);
  if (state === "failed") {
    return (
      <span className="font-serif italic">
        Couldn&apos;t save yet. Your text is safe here, and nexo keeps trying.
      </span>
    );
  }
  if (editedAt === null) {
    return null;
  }
  const label = editedLabel(editedAt, day);
  return (
    <span className="font-serif italic">
      Edited {label === "Yesterday" ? "yesterday" : label}
    </span>
  );
}
