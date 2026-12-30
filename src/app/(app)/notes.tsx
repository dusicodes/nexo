"use client";

import { useRef, useState } from "react";
import { cn } from "cn";
import { editedLabel } from "@/notes/edited";
import { entryName, JOURNAL } from "@/notes/journal";
import type { Backlink, FoundNote, NoteListing } from "@/notes/notes";
import type { Marked } from "@/notes/search";
import { PROVIDER_NAME } from "@/ai/provider-name";
import { suggestionKey } from "@/notes/suggestion-key";
import { cleanTitle, freeTitle, SUGGESTION_SENDS, titleKey, type TitleClash } from "@/notes/titles";
import type { Mode } from "@/notes/vim";
import type { LocalDate } from "@/tasks/local-date";
import { useLocalDate } from "./clock";
import { noteDrafts, useSaveState } from "./note-drafts";
import { NoteEditor } from "./note-editor";
import { HeldNoteChip, NotebookRow, NoteNotebook, useNoteDrag } from "./notebooks";
import { UndoToast } from "./undo-toast";
import { useNoteSearch } from "./use-note-search";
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
    viewed,
    books,
    open,
    suggestion,
    suggesting,
    switchSuggestions,
    dismissSuggestion,
    vim,
    opening,
    clash,
    message,
    titledToday,
    undoable,
    openNote,
    startNote,
    todaysEntry,
    changeBody,
    changeTitle,
    saveNow,
    deleteOpen,
    undo,
    backlinks,
    followLink,
  } = useNotes(item);
  const [listShown, setListShown] = useState(true);
  // Narrow screens only: whether the Note has taken the list's place.
  const [reading, setReading] = useState(item !== null);
  // The Note just started here, whose editor takes the caret.
  const [started, setStarted] = useState(false);

  const search = useNoteSearch(books.viewing, viewed);
  const { held, press, swallowClick } = useNoteDrag((id, notebookId) =>
    books.move(id, books.notebooks.find((notebook) => notebook.id === notebookId) ?? null),
  );

  const titles = (notes ?? []).flatMap((note) => (note.title === "" ? [] : [note.title]));

  const choose = (id: string) => {
    setStarted(false);
    setReading(true);
    void openNote(id);
  };
  const start = (entry: boolean) => {
    if (day === null) {
      return;
    }
    search.clear();
    setStarted(true);
    setReading(true);
    if (entry) {
      todaysEntry(day);
    } else {
      startNote(day);
    }
  };
  const inJournal = books.viewing === JOURNAL;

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
              <button type="button" className={quiet} onClick={() => start(false)}>
                New Note
              </button>
            </div>
            <NoteSearch
              search={search}
              where={
                inJournal
                  ? "the Journal"
                  : (books.notebooks.find((notebook) => notebook.id === books.viewing)?.name ??
                    "your Notes")
              }
              onOpen={choose}
            />
            {notes !== null && (
              <NotebookRow
                notebooks={books}
                over={held?.over}
                onChoose={search.clear}
                onToday={() => start(true)}
              />
            )}
            {search.shown !== null && day !== null && (
              <NoteList
                notes={search.shown}
                openId={open?.id ?? null}
                day={day}
                onChoose={choose}
                onPress={press}
                onClickCapture={swallowClick}
              />
            )}
            {(search.nothing || search.failed) && (
              <p role="status" className="font-serif text-[15px] text-muted-foreground italic">
                {search.failed ? "Couldn't search just now." : "Nothing matches that."}
              </p>
            )}
            {books.viewing !== null && viewed?.length === 0 && search.query.trim() === "" && (
              <p className="font-serif text-[15px] text-muted-foreground italic">
                {inJournal
                  ? "No Entries yet. Start with Today's Entry."
                  : "No Notes here yet. Write one, or move one here."}
              </p>
            )}
            {held !== null && <HeldNoteChip held={held}>{listedName(held.note)}</HeldNoteChip>}
            {suggesting !== null && (
              <SuggestedTitlesSwitch on={suggesting} onSwitch={switchSuggestions} />
            )}
            {notes !== null && notes.length > 0 && <ExportNotes />}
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
                    deleteOpen(search.shown);
                  }}
                >
                  Delete
                </button>
              )}
            </div>
            {open !== null && day !== null && (
              <OpenNoteView
                key={opening}
                note={open}
                editedAt={notes?.find((note) => note.id === open.id)?.editedAt ?? null}
                day={day}
                clash={clash}
                suggestion={suggestion}
                vim={vim}
                onDismissSuggestion={dismissSuggestion}
                autoFocus={started}
                notebook={
                  open.day === null ? (
                    <NoteNotebook
                      notebookId={open.notebookId}
                      notebooks={books}
                      onMove={(to) => books.move(open.id, to)}
                    />
                  ) : (
                    <span className="font-serif italic">in Journal</span>
                  )
                }
                onTitle={changeTitle}
                onTitleDone={saveNow}
                onBody={changeBody}
                titles={titles}
                backlinks={backlinks}
                onOpen={choose}
                onFollow={(title) => setStarted(followLink(title))}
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
        {titledToday !== null && (
          <p role="status" className="mt-6 text-base text-muted-foreground">
            <span className="font-serif italic">
              Another Note is already called “{titledToday.title}”, so today&apos;s Entry
              can&apos;t have that title yet.
            </span>{" "}
            <button
              type="button"
              className="text-link underline-offset-4 hover:text-link-hover hover:underline focus-visible:underline focus-visible:outline-none"
              onClick={() => choose(titledToday.id)}
            >
              Open it
            </button>
          </p>
        )}

        {/* Only keys for features that exist; add one when its feature ships. */}
        <footer className="mt-auto flex flex-wrap justify-center gap-x-[22px] gap-y-1 pt-16 text-xs text-faint">
          <span>/ : headings, lists and more</span>
          <span>[] : checkbox</span>
          <span>[[ or @ : link to a Note</span>
          {suggesting === true && <span>Tab : take a Suggested title</span>}
          {vim && <span>Esc : Vim keys</span>}
        </footer>
      </div>

      <UndoToast label={undoable?.label ?? ""} shown={undoable !== null} onUndo={undo} />
    </main>
  );
}

/** Where the owner types what to look for; Enter opens the first Note found. */
function NoteSearch({
  search: { query, search, first },
  where,
  onOpen,
}: {
  search: ReturnType<typeof useNoteSearch>;
  /** The name of what is searched. */
  where: string;
  onOpen: (id: string) => void;
}) {
  return (
    <input
      type="search"
      value={query}
      placeholder={`Search ${where}…`}
      aria-label={`Search ${where}`}
      className="mb-3 block w-full rounded-[10px] bg-muted px-[11px] py-[7px] text-base outline-none placeholder:font-serif placeholder:text-faint placeholder:italic focus-visible:ring-2 focus-visible:ring-ring md:text-sm"
      onChange={(event) => search(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          void first().then((id) => id !== null && onOpen(id));
        }
      }}
    />
  );
}

function MarkedText({ text: { before, match, after } }: { text: Marked }) {
  return (
    <>
      {before}
      <mark className="bg-transparent text-link">{match}</mark>
      {after}
    </>
  );
}

function NoteList({
  notes,
  openId,
  day,
  onChoose,
  onPress,
  onClickCapture,
}: {
  /** The Notes to list; those a search found show where. */
  notes: (NoteListing | FoundNote)[];
  openId: string | null;
  day: LocalDate;
  onChoose: (id: string) => void;
  /** A Note was pressed, which may be the start of dragging it. */
  onPress: (event: React.PointerEvent, note: NoteListing) => void;
  onClickCapture: (event: React.MouseEvent) => void;
}) {
  return (
    <ul className="-mx-2.5 flex flex-col gap-0.5" onClickCapture={onClickCapture}>
      {notes.map((note) => {
        const found = "found" in note ? note.found : null;
        return (
          <li key={note.id}>
            <button
              type="button"
              aria-current={note.id === openId ? "true" : undefined}
              className={cn(
                "block w-full rounded-[10px] px-2.5 py-1.5 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset",
                note.id === openId && "md:bg-muted",
              )}
              onPointerDown={(event) => onPress(event, note)}
              onClick={() => onChoose(note.id)}
            >
              <span className="flex items-baseline justify-between gap-2.5">
                <span className="truncate text-[15px]">
                  {found?.title ? <MarkedText text={found.title} /> : listedName(note)}
                </span>
                {note.day === null && (
                  <span className="shrink-0 text-[12.5px] text-muted-foreground tabular-nums">
                    {editedLabel(note.editedAt, day)}
                  </span>
                )}
              </span>
              <span className="block truncate text-[13px] text-muted-foreground">
                {found?.body ? (
                  <MarkedText text={found.body} />
                ) : note.title === "" ? (
                  <span className="font-serif italic">
                    {note.suggestedTitle === null ? "Untitled" : `${note.suggestedTitle}?`}
                  </span>
                ) : (
                  note.firstLine || " "
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * What a list calls a Note: its title, or its first line while it is
 * untitled. An Entry's day goes without its year.
 */
export function listedName(
  note: Pick<NoteListing, "title" | "firstLine"> & { day?: string | null },
) {
  if (note.day) {
    return entryName(note.day);
  }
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
  suggestion,
  onDismissSuggestion,
  vim,
  autoFocus,
  notebook,
  onTitle,
  onTitleDone,
  onBody,
  titles,
  backlinks,
  onOpen,
  onFollow,
}: {
  note: OpenNote;
  /** Null for a Note nothing has been written in yet. */
  editedAt: string | null;
  day: LocalDate;
  clash: TitleClash | null;
  /** The Suggested title on offer, or null. */
  suggestion: string | null;
  onDismissSuggestion: () => void;
  /** Whether the body takes Vim motions. */
  vim: boolean;
  autoFocus: boolean;
  /** Says which Notebook the Note is in, and moves it. */
  notebook: React.ReactNode;
  onTitle: (title: string) => void;
  /** The owner has finished with the title, so it need not wait to be saved. */
  onTitleDone: () => void;
  onBody: (body: string) => void;
  /** The titles Notes have, the latest first. */
  titles: string[];
  backlinks: Backlink[];
  onOpen: (id: string) => void;
  onFollow: (title: string) => void;
}) {
  const [title, setTitle] = useState(note.title);
  const [mode, setMode] = useState<Mode>("insert");
  const page = useRef<HTMLDivElement>(null);

  const toBody = () => page.current?.querySelector<HTMLElement>(".note-body")?.focus();
  const take = (free: string) => {
    setTitle(free);
    onTitle(free);
    onTitleDone();
  };
  // Shown only while nothing is typed in its place.
  const offered = suggestion !== null && title === "" && note.day === null ? suggestion : null;
  // Checked against the other titles again on accepting: one may have been taken since.
  const accept = (offered: string) => take(freeTitle(offered, titles));
  /** Acts on a key for a Suggested title, in the title or the body; true if the key was for one. */
  const forSuggestion = (event: React.KeyboardEvent, where: "title" | "body") => {
    const action = offered === null ? null : suggestionKey(event, where, vim);
    if (action === "accept") {
      accept(offered!);
    } else if (action === "dismiss") {
      onDismissSuggestion();
    }
    return action !== null;
  };

  return (
    <div ref={page}>
      <div className="relative">
        <textarea
          rows={1}
          value={title}
          aria-label="Note title"
          aria-describedby={offered === null ? undefined : "suggested-title"}
          readOnly={note.day !== null}
          placeholder={offered === null ? "Untitled" : ""}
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
            if (event.nativeEvent.isComposing) {
              return;
            }
            if (forSuggestion(event, "title")) {
              event.preventDefault();
            } else if (event.key === "Enter") {
              event.preventDefault();
              toBody();
            }
          }}
        />
        {offered !== null && (
          // Clicking through it reaches the title on a wide screen; tapping it accepts on a narrow one.
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            className="absolute top-0 left-0 max-w-full truncate text-left font-serif text-[30px] leading-[1.18] tracking-[-0.01em] text-faint italic motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500 sm:pointer-events-none sm:text-4xl"
            onClick={() => accept(offered)}
          >
            {offered}
          </button>
        )}
      </div>
      <div className="mt-2 flex min-h-5 flex-wrap items-baseline gap-x-2 text-sm leading-5 text-muted-foreground">
        <p role="status">
          {clash === null && offered !== null ? (
            <span id="suggested-title">
              <span className="font-serif italic">Suggested title “{offered}”.</span>{" "}
              <kbd className="font-sans text-xs">Tab</kbd>{" "}
              <button type="button" className={suggestionButton} onClick={() => accept(offered)}>
                use it
              </button>{" "}
              <kbd className="ml-1.5 font-sans text-xs">Esc</kbd>{" "}
              <button type="button" className={suggestionButton} onClick={onDismissSuggestion}>
                leave untitled
              </button>
            </span>
          ) : clash === null ? (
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
        {clash === null && notebook}
        {mode !== "insert" && (
          <span className="ml-auto font-serif italic">{mode === "normal" ? "Normal" : "Visual"}</span>
        )}
      </div>
      <div className="mt-5">
        <NoteEditor
          body={note.body}
          autoFocus={autoFocus}
          titles={titles}
          linkable={titles.filter((other) => titleKey(other) !== titleKey(title))}
          onChange={onBody}
          onFollow={onFollow}
          onKeyAfterMenu={(event) => forSuggestion(event, "body")}
          vim={vim}
          onMode={setMode}
        />
      </div>
      {backlinks.length > 0 && <Backlinks links={backlinks} onOpen={onOpen} />}
    </div>
  );
}

const suggestionButton =
  "text-link underline-offset-4 hover:text-link-hover hover:underline focus-visible:underline focus-visible:outline-none";

/**
 * "Suggested titles: off" (issue #64, ADR-0005): the switch for the first
 * background AI use, which says what is sent before it is switched on.
 */
function SuggestedTitlesSwitch({
  on,
  onSwitch,
}: {
  on: boolean;
  onSwitch: (on: boolean) => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <div className="mt-6">
      <button
        type="button"
        className={quiet}
        aria-expanded={asking}
        onClick={() => setAsking(!asking)}
      >
        Suggested titles: {on ? "on" : "off"}
      </button>
      {asking && (
        <div className="mt-2 rounded-[10px] bg-muted px-3 py-2.5 text-[13px] text-muted-foreground">
          <p className="font-serif italic">
            {on ? "On. " : ""}When a Note has no title, its text (up to{" "}
            {SUGGESTION_SENDS.toLocaleString("en-GB")} characters) and the titles of your other
            Notes go to {PROVIDER_NAME}, the AI provider. Nothing else does.
          </p>
          <div className="mt-2 flex gap-4">
            <button
              type="button"
              className={suggestionButton}
              onClick={() => void onSwitch(!on).then(() => setAsking(false))}
            >
              {on ? "Switch off" : "Switch on"}
            </button>
            <button type="button" className={quiet} onClick={() => setAsking(false)}>
              {on ? "Keep on" : "Leave off"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The other Notes that link to this one, each with the line its Link is in. */
function Backlinks({ links, onOpen }: { links: Backlink[]; onOpen: (id: string) => void }) {
  return (
    <section aria-labelledby="linked-from" className="mt-11">
      <h2 id="linked-from" className="mb-1 font-serif text-base text-muted-foreground italic">
        Linked from
      </h2>
      <ul className="-mx-2.5 flex flex-col gap-0.5">
        {links.map((link) => (
          <li key={link.id}>
            <button
              type="button"
              className="block w-full rounded-[10px] px-2.5 py-1.5 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
              onClick={() => onOpen(link.id)}
            >
              <span className="block truncate text-[15px]">{listedName(link)}</span>
              {link.line !== (link.title || link.firstLine) && (
                <span className="block text-[13px] text-muted-foreground">{link.line}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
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

/**
 * "Export all as .md" (issue #62): saves what is still being typed, then
 * downloads every Note as one zip. Fetched rather than followed, so a failed
 * export says so here instead of leaving the page.
 */
function ExportNotes() {
  const [state, setState] = useState<"idle" | "exporting" | "failed" | "partial">("idle");

  const exportAll = async () => {
    setState("exporting");
    const saved = await Promise.all(noteDrafts.ids().map((id) => noteDrafts.settle(id)));
    try {
      const response = await fetch("/api/notes/export", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Export answered HTTP ${response.status}`);
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = "nexo-notes.zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      setState(saved.every(Boolean) ? "idle" : "partial");
    } catch {
      setState("failed");
    }
  };

  return (
    <div className="mt-6 mb-2">
      <button
        type="button"
        className={quiet}
        disabled={state === "exporting"}
        onClick={() => void exportAll()}
      >
        {state === "exporting" ? "Exporting…" : "Export all as .md"}
      </button>
      {(state === "failed" || state === "partial") && (
        <p role="status" className="mt-1.5 font-serif text-[13px] text-muted-foreground italic">
          {state === "failed"
            ? "Couldn't export just now."
            : "Exported, but what couldn't be saved yet isn't in it."}
        </p>
      )}
    </div>
  );
}
