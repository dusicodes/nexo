"use client";

import { useEffect, useRef, useState } from "react";
import { Menu } from "@base-ui/react/menu";
import { cn } from "cn";
import { cleanNotebookName, NOTEBOOK_NAME_LIMIT } from "@/notes/notebook-names";
import { JOURNAL } from "@/notes/journal";
import type { Notebook } from "@/notes/notebooks";
import type { NoteListing } from "@/notes/notes";
import type { useNotebooks } from "./use-notebooks";

/**
 * Notebooks on the Notes page (issue #58): the row of names above the list,
 * dragging a Note from the list onto one, and the same choice on the Note
 * itself, which is the only way on a touch screen.
 */

type Notebooks = ReturnType<typeof useNotebooks>;

/** Marks a name a Note can be dropped on, with the Notebook's id, or nothing for All. */
const DROP = "data-drop-notebook";

/** A name in the row, and the one being viewed. */
const name =
  "border-b-[1.5px] border-transparent text-[15px] leading-8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:leading-6";
const chosen = "border-foreground text-foreground";

const tool =
  "text-[13.5px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * All, then the owner's Notebooks, then the Journal and "+"; under them, what
 * can be done to the one being viewed. The Journal can't be renamed, deleted
 * or dropped on.
 */
export function NotebookRow({
  notebooks: { notebooks, viewing, view, make, rename, remove },
  over,
  onChoose,
  onToday,
}: {
  notebooks: Notebooks;
  /** Where a Note held over the row would be dropped; undefined when none would. */
  over: string | null | undefined;
  /** Another Notebook, or All, was picked. */
  onChoose: () => void;
  /** "Today's Entry" was pressed. */
  onToday: () => void;
}) {
  const [naming, setNaming] = useState<"new" | "viewed" | null>(null);
  const viewed = notebooks.find((notebook) => notebook.id === viewing);

  const choose = (id: string | null) => {
    setNaming(null);
    view(id);
    onChoose();
  };

  return (
    <div className="mb-2.5">
      <div
        role="group"
        aria-label="Notebooks"
        className="flex flex-wrap items-baseline gap-x-[15px] gap-y-1"
      >
        {[null, ...notebooks].map((notebook) => {
          const id = notebook?.id ?? null;
          if (naming === "viewed" && notebook !== null && id === viewing) {
            return (
              <NameField
                key={id}
                name={notebook.name}
                onName={async (name) => {
                  const named = await rename(notebook.id, name);
                  return "refusal" in named ? named.refusal : null;
                }}
                onDone={() => setNaming(null)}
              />
            );
          }
          return (
            <button
              key={id ?? "all"}
              type="button"
              aria-pressed={id === viewing}
              {...{ [DROP]: id ?? "" }}
              className={cn(
                name,
                notebook === null && "font-serif text-base italic",
                id === viewing ? chosen : "text-muted-foreground",
                id === over && "border-link text-link",
              )}
              onClick={() => choose(id)}
            >
              {notebook?.name ?? "All"}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={viewing === JOURNAL}
          className={cn(name, viewing === JOURNAL ? chosen : "text-muted-foreground")}
          onClick={() => choose(JOURNAL)}
        >
          Journal
        </button>
        {naming === "new" ? (
          <NameField
            name=""
            onName={async (name) => {
              const named = await make(name);
              if ("refusal" in named) {
                return named.refusal;
              }
              choose(named.notebook.id);
              return null;
            }}
            onDone={() => setNaming(null)}
          />
        ) : (
          <button
            type="button"
            aria-label="New Notebook"
            title="New Notebook"
            className="px-1 text-base leading-8 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:leading-6"
            onClick={() => setNaming("new")}
          >
            +
          </button>
        )}
      </div>
      {viewing === JOURNAL && naming === null && (
        <div className="mt-1.5 flex gap-4">
          <button type="button" className={cn(tool, "text-link")} onClick={onToday}>
            Today&apos;s Entry
          </button>
        </div>
      )}
      {viewed !== undefined && naming === null && (
        <div className="mt-1.5 flex gap-4">
          <button type="button" className={tool} onClick={() => setNaming("viewed")}>
            Rename
          </button>
          <button type="button" className={tool} onClick={() => void remove(viewed)}>
            Delete Notebook
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Where a Notebook's name is typed. Enter or leaving keeps it, Escape or
 * nothing typed does not. A name it can't have stays in the field, with why.
 */
function NameField({
  name,
  onName,
  onDone,
}: {
  name: string;
  /** Gives the name; resolves to why it was refused, or null once it is kept. */
  onName: (name: string) => Promise<string | null>;
  onDone: () => void;
}) {
  const [typed, setTyped] = useState(name);
  const [problem, setProblem] = useState<string | null>(null);
  // Set while a name is being kept and once the field is done, so leaving it does nothing more.
  const settled = useRef(false);

  const done = () => {
    settled.current = true;
    onDone();
  };
  const keep = async () => {
    if (settled.current) {
      return;
    }
    const wanted = cleanNotebookName(typed);
    if (wanted === "" || wanted === name) {
      done();
      return;
    }
    settled.current = true;
    const refused = await onName(wanted).catch(() => "Couldn't keep that name. Try again.");
    if (refused === null) {
      onDone();
    } else {
      settled.current = false;
      setProblem(refused);
    }
  };

  return (
    <span className="min-w-0">
      <input
        autoFocus
        value={typed}
        maxLength={NOTEBOOK_NAME_LIMIT}
        placeholder="Notebook name"
        aria-label="Notebook name"
        aria-invalid={problem !== null}
        className="w-[150px] rounded-lg bg-muted px-2.5 py-0.5 text-base outline-none placeholder:font-serif placeholder:text-muted-foreground placeholder:italic focus-visible:ring-2 focus-visible:ring-ring md:w-[130px] md:text-sm"
        onFocus={(event) => event.target.select()}
        onChange={(event) => {
          setTyped(event.target.value);
          setProblem(null);
        }}
        onBlur={() => void keep()}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            void keep();
          } else if (event.key === "Escape") {
            done();
          }
        }}
      />
      {problem !== null && (
        <span role="alert" className="block font-serif text-sm text-muted-foreground italic">
          {problem}
        </span>
      )}
    </span>
  );
}

/** Which Notebook the open Note is in, and the way to move it to another. */
export function NoteNotebook({
  notebookId,
  notebooks: { notebooks, make },
  onMove,
}: {
  notebookId: string | null;
  notebooks: Notebooks;
  onMove: (to: Notebook | null) => void;
}) {
  const [naming, setNaming] = useState(false);
  const own = notebooks.find((notebook) => notebook.id === notebookId);
  const others = notebooks.filter((notebook) => notebook !== own);

  if (naming) {
    return (
      <NameField
        name=""
        onName={async (name) => {
          const named = await make(name);
          if ("refusal" in named) {
            return named.refusal;
          }
          onMove(named.notebook);
          return null;
        }}
        onDone={() => setNaming(false)}
      />
    );
  }

  const add = <span className="font-serif italic">add to a Notebook</span>;
  if (notebooks.length === 0) {
    return (
      <button type="button" className={cn(tool, "text-sm")} onClick={() => setNaming(true)}>
        {add}
      </button>
    );
  }
  const item =
    "cursor-default truncate rounded-[9px] px-2.5 py-1.5 text-[15px] outline-none data-highlighted:bg-muted";
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        className={cn(tool, "text-sm")}
        aria-label={own === undefined ? undefined : `In ${own.name}. Move to another Notebook`}
      >
        {own === undefined ? (
          add
        ) : (
          <>
            <span className="font-serif italic">in</span> {own.name}
          </>
        )}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="start" sideOffset={6} className="z-40">
          <Menu.Popup className="max-h-(--available-height) w-[220px] overflow-y-auto rounded-[14px] bg-popover p-1.5 text-popover-foreground shadow-[0_14px_44px_var(--panel-shadow)] outline-none">
            {others.map((notebook) => (
              <Menu.Item key={notebook.id} className={item} onClick={() => onMove(notebook)}>
                {notebook.name}
              </Menu.Item>
            ))}
            {own !== undefined && (
              <Menu.Item
                className={cn(item, "font-serif text-muted-foreground italic")}
                onClick={() => onMove(null)}
              >
                No Notebook
              </Menu.Item>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** A Note being dragged from the list, and the name it is over. */
export type HeldNote = {
  note: NoteListing;
  x: number;
  y: number;
  /** The Notebook it would go to, null for out of its own, undefined when dropping does nothing. */
  over: string | null | undefined;
};

/** How far the mouse moves with a Note pressed before that is a drag, not a click. */
const DRAG_FROM = 5;

/**
 * Dragging a Note from the list onto a Notebook's name. With a mouse or pen
 * only: a finger on the list scrolls it. Escape lets go of the Note.
 */
export function useNoteDrag(onDrop: (id: string, notebookId: string | null) => void) {
  const [held, setHeld] = useState<HeldNote | null>(null);
  const stop = useRef<(() => void) | null>(null);
  // The click that ends a drag must not open the Note.
  const dragged = useRef(false);

  useEffect(() => () => stop.current?.(), []);

  const press = (event: React.PointerEvent, note: NoteListing) => {
    dragged.current = false;
    // An Entry stays in the Journal.
    if (event.pointerType === "touch" || event.button !== 0 || note.day !== null) {
      return;
    }
    stop.current?.();
    const { clientX, clientY, pointerId } = event;
    const listening = new AbortController();
    const { signal } = listening;
    let over: string | null | undefined;

    const end = () => {
      listening.abort();
      stop.current = null;
      setHeld(null);
    };
    stop.current = end;

    window.addEventListener(
      "pointermove",
      (move) => {
        const far = Math.hypot(move.clientX - clientX, move.clientY - clientY) >= DRAG_FROM;
        if (move.pointerId !== pointerId || (!dragged.current && !far)) {
          return;
        }
        dragged.current = true;
        const name = document.elementFromPoint(move.clientX, move.clientY)?.closest(`[${DROP}]`);
        const id = name?.getAttribute(DROP);
        const to = id === "" ? null : (id ?? undefined);
        over = to === note.notebookId ? undefined : to;
        setHeld({ note, x: move.clientX, y: move.clientY, over });
      },
      { signal },
    );
    window.addEventListener(
      "pointerup",
      (up) => {
        if (up.pointerId !== pointerId) {
          return;
        }
        end();
        if (dragged.current && over !== undefined) {
          onDrop(note.id, over);
        }
      },
      { signal },
    );
    window.addEventListener("pointercancel", end, { signal });
    window.addEventListener("keydown", (key) => key.key === "Escape" && end(), { signal });
  };

  /** For the list's `onClickCapture`. */
  const swallowClick = (event: React.MouseEvent) => {
    // A click from the keyboard has no press before it, so it counts as no drag.
    if (dragged.current && event.detail > 0) {
      event.preventDefault();
      event.stopPropagation();
    }
    dragged.current = false;
  };

  return { held, press, swallowClick };
}

/** The Note being dragged, beside the pointer. */
export function HeldNoteChip({ held, children }: { held: HeldNote; children: React.ReactNode }) {
  return (
    <div
      aria-hidden="true"
      style={{ left: held.x + 12, top: held.y + 8 }}
      className="pointer-events-none fixed z-50 max-w-[200px] truncate rounded-[10px] bg-popover px-[11px] py-1.5 text-sm text-popover-foreground shadow-[0_10px_26px_var(--panel-shadow)]"
    >
      {children}
    </div>
  );
}
