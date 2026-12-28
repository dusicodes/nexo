"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { Trash2 } from "lucide-react";
import {
  isCarriedOver,
  isOnToday,
  planFromToday,
  plannedDayHint,
  timeOnToday,
} from "@/tasks/carry-over";
import { normaliseDetails, readDetails, tickChecklistItem } from "@/tasks/details";
import { startOfLocalDate, type LocalDate } from "@/tasks/local-date";
import { readPlannedTime, writePlannedTime, type PlannedTime } from "@/tasks/planned-time";
import type { ChecklistItemRef, TaskSnapshot, TodayTask } from "@/tasks/tasks";
import { currentLocalDate, useLocalDate } from "./clock";
import { DetailsText } from "./details-text";
import { useSettingsKeys } from "./settings-sheet";
import { UndoToast } from "./undo-toast";
import {
  addTask,
  completeTask,
  deleteTask,
  loadToday,
  planTask,
  renameTask,
  reopenTask,
  restoreTask,
  setTaskChecklistItem,
  setTaskDetails,
} from "./today-actions";

/**
 * Today: a calm, Notion-style page where every line is a Task. The browser
 * owns "today": it works out the local day and sends it with every call, so
 * the page renders only once mounted and moves to the next day by itself at
 * local midnight.
 */

function formatDay(localDate: LocalDate, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(undefined, options).format(startOfLocalDate(localDate));
}

/** A Task on the page; `saving` until the server has confirmed it. */
type ShownTask = TodayTask & { saving?: boolean };

/** The Tasks on the page and the day they were loaded for. */
type ShownDay = { day: LocalDate; tasks: ShownTask[] };

/** How long the "Task deleted · Undo" toast stays up. */
const UNDO_MS = 5_000;

/** How long typing in a title or Details pauses before it is saved. */
const AUTOSAVE_MS = 500;

/** What the page says when a typed time cannot be read. */
const TIME_HINT = "Write a time like 14:00–15:00, or leave it blank for no time.";

/** A delete that can still be undone; the snapshot arrives once the server has deleted it. */
type Undoable = { snapshot: Promise<TaskSnapshot> };

export function Today() {
  const localDate = useLocalDate();
  const settingsKeys = useSettingsKeys();
  const [shown, setShown] = useState<ShownDay | null>(null);
  const [reloads, setReloads] = useState(0);
  const [draft, setDraft] = useState("");
  // The new line's Planned time, as typed in its time control.
  const [draftTime, setDraftTime] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [undoable, setUndoable] = useState<Undoable | null>(null);
  // A Task just added with Shift+Enter, whose Details open once it is saved.
  const [openDetailsOf, setOpenDetailsOf] = useState<string | null>(null);
  const newLine = useRef<HTMLInputElement>(null);
  const newLineTime = useRef<HTMLInputElement>(null);
  // Saves for one Task run one after another, so a delete always sees the
  // title typed just before it, and its snapshot is what the user last saw.
  const queues = useRef(new Map<string, Promise<unknown>>());

  useEffect(() => {
    if (undoable === null) {
      return;
    }
    const timer = window.setTimeout(() => setUndoable(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [undoable]);

  useEffect(() => {
    if (localDate === null) {
      return;
    }
    let current = true;
    loadToday(localDate).then(
      (tasks) => {
        if (current) {
          setShown({ day: localDate, tasks });
          setError(null);
        }
      },
      () => {
        if (current) {
          setError("Couldn't load Today. Reload to try again.");
        }
      },
    );
    return () => {
      current = false;
    };
  }, [localDate, reloads]);

  if (localDate === null) {
    return null;
  }

  // Changes the shown Tasks only if they are still the ones for `day`.
  const updateShownTasks = (day: LocalDate, change: (tasks: ShownTask[]) => ShownTask[]) =>
    setShown((previous) =>
      previous?.day === day ? { day, tasks: change(previous.tasks) } : previous,
    );

  const save = (title: string, { openDetails = false } = {}) => {
    if (title.trim() === "") {
      return;
    }
    const time = readPlannedTime(draftTime);
    if (time === "invalid") {
      setError(TIME_HINT);
      return;
    }
    // Read the clock now, not the last tick, so a Task written just after
    // midnight belongs to the new day.
    const day = currentLocalDate();
    const placeholderId = `saving-${crypto.randomUUID()}`;
    setDraft("");
    setDraftTime("");
    setError(null);
    updateShownTasks(day, (tasks) => [
      ...tasks,
      {
        id: placeholderId,
        title: title.trim(),
        details: "",
        plannedDay: day,
        plannedTime: time,
        completedDay: null,
        seq: Infinity,
        saving: true,
      },
    ]);
    addTask(title, day, time).then(
      (task) => {
        if (shown?.day !== day) {
          // The page was still showing another day; load the new one so the
          // Task appears.
          setReloads((count) => count + 1);
          return;
        }
        updateShownTasks(day, (tasks) =>
          tasks.map((shownTask) => (shownTask.id === placeholderId ? task : shownTask)),
        );
        // Shift+Enter asked for Details; open them unless the user has
        // already moved on to writing the next Task.
        if (
          openDetails &&
          document.activeElement === newLine.current &&
          newLine.current?.value === ""
        ) {
          setOpenDetailsOf(task.id);
        }
      },
      () => {
        updateShownTasks(day, (tasks) => tasks.filter((shownTask) => shownTask.id !== placeholderId));
        setDraft((current) => (current === "" ? title : current));
        setDraftTime((current) => (current === "" ? draftTime : current));
        setError("Couldn't save that Task. Try again.");
      },
    );
  };

  const enqueue = <T,>(id: string, run: () => Promise<T>): Promise<T> => {
    const next = (queues.current.get(id) ?? Promise.resolve()).catch(() => {}).then(run);
    queues.current.set(id, next);
    return next;
  };

  // Changes whichever Tasks are shown; ids are unique across days.
  const updateTasks = (change: (tasks: ShownTask[]) => ShownTask[]) =>
    setShown((previous) => previous && { ...previous, tasks: change(previous.tasks) });

  const insertAt = (index: number, task: ShownTask) =>
    updateTasks((tasks) => [...tasks.slice(0, index), task, ...tasks.slice(index)]);

  // Puts a Task back in Today's order (by seq); lines still saving stay last.
  const insertInOrder = (task: ShownTask) =>
    updateTasks((tasks) => {
      const after = tasks.findIndex((shownTask) => shownTask.saving || shownTask.seq > task.seq);
      const index = after === -1 ? tasks.length : after;
      return [...tasks.slice(0, index), task, ...tasks.slice(index)];
    });

  const saveTitle = (id: string, title: string) => {
    setError(null);
    updateTasks((tasks) => tasks.map((task) => (task.id === id ? { ...task, title } : task)));
    enqueue(id, () => renameTask(id, title)).catch(() =>
      setError("Couldn't save that title. Try again."),
    );
  };

  const saveDetails = (id: string, details: string) => {
    setError(null);
    updateTasks((tasks) => tasks.map((task) => (task.id === id ? { ...task, details } : task)));
    enqueue(id, () => setTaskDetails(id, details)).catch(() => {
      setError("Couldn't save those Details. Try again.");
      reloadAfterFailure();
    });
  };

  // After a failed save the page may no longer match what is stored, and
  // later clicks may have changed it again, so it reloads from the server
  // rather than guessing what to put back.
  const reloadAfterFailure = () => setReloads((count) => count + 1);

  // Ticks a Task done (or unticks it to reopen it) on the page at once, then
  // on the server. It is done on the day the page shows, which the Task
  // belongs to, even if the clock has just passed midnight.
  const setDone = (task: ShownTask, done: boolean) => {
    const completedDay = done ? (shown?.day ?? currentLocalDate()) : null;
    const mark = (to: LocalDate | null) =>
      updateTasks((tasks) =>
        tasks.map((shownTask) =>
          shownTask.id === task.id ? { ...shownTask, completedDay: to } : shownTask,
        ),
      );
    setError(null);
    mark(completedDay);
    enqueue(task.id, () =>
      completedDay === null ? reopenTask(task.id) : completeTask(task.id, completedDay),
    ).catch(() => {
      setError(`Couldn't ${done ? "complete" : "reopen"} that Task. Try again.`);
      reloadAfterFailure();
    });
  };

  // Gives a Task a Planned time, or clears it, on the page at once, then on
  // the server. A time set on Today is a time today (planFromToday).
  const setTime = (task: ShownTask, time: PlannedTime | null) => {
    if (shown === null) {
      return;
    }
    const plan = planFromToday(task, shown.day, time);
    setError(null);
    updateTasks((tasks) =>
      tasks.map((shownTask) => (shownTask.id === task.id ? { ...shownTask, ...plan } : shownTask)),
    );
    enqueue(task.id, () => planTask(task.id, plan)).catch(() => {
      setError("Couldn't save that time. Try again.");
      reloadAfterFailure();
    });
  };

  // Ticks or unticks a Checklist item on the page at once, then on the server.
  const tickItem = (id: string, item: ChecklistItemRef, ticked: boolean) => {
    setError(null);
    updateTasks((tasks) =>
      tasks.map((task) => {
        // The line was a Checklist item when clicked; if the Details changed
        // since, the page leaves them and the server decides.
        if (task.id !== id || readDetails(task.details)[item.lineIndex]?.text !== item.text) {
          return task;
        }
        return { ...task, details: tickChecklistItem(task.details, item, ticked) };
      }),
    );
    enqueue(id, () => setTaskChecklistItem(id, item, ticked)).catch(() => {
      setError("Couldn't save that Checklist item. Try again.");
      reloadAfterFailure();
    });
  };

  // Takes the Task off the page at once and deletes it on the server.
  const deleteFromPage = (task: ShownTask): Promise<TaskSnapshot> | null => {
    const index = shown?.tasks.findIndex((shownTask) => shownTask.id === task.id) ?? -1;
    if (index === -1) {
      return null;
    }
    setError(null);
    updateTasks((tasks) => tasks.filter((shownTask) => shownTask.id !== task.id));
    const deleted = enqueue(task.id, () => deleteTask(task.id));
    deleted.catch(() => {
      setUndoable(null);
      insertAt(index, task);
      setError("Couldn't delete that Task. Try again.");
    });
    return deleted;
  };

  // The delete icon: offers the "Task deleted · Undo" toast straight away.
  const deleteWithUndo = (task: ShownTask) => {
    const snapshot = deleteFromPage(task);
    if (snapshot !== null) {
      setUndoable({ snapshot });
    }
  };

  // Backspace on an emptied title: the Task goes silently, unless it still
  // has Details, which would be lost, so then it offers Undo.
  const deleteEmptied = (task: ShownTask) => {
    if (task.details.trim() === "") {
      deleteFromPage(task);
    } else {
      deleteWithUndo(task);
    }
  };

  const undoDelete = ({ snapshot }: Undoable) => {
    setUndoable(null);
    snapshot.then(restoreTask).then(
      (task) => {
        if (shown !== null && isOnToday(task, shown.day)) {
          insertInOrder(task);
        }
      },
      () => setError("Couldn't bring that Task back."),
    );
  };

  // Until the first load the list is not shown; after that the last loaded
  // Tasks stay on the page while a new day loads, so the new line keeps focus.
  const tasks = shown?.tasks ?? null;

  return (
    <main
      className="mx-auto flex w-full max-w-[calc(640px+3rem)] flex-1 cursor-text flex-col px-6 pt-8 pb-8 sm:pt-[72px]"
      aria-busy={shown?.day !== localDate}
      onClick={(event) => {
        // Clicking anywhere on the page that is not a control writes on the
        // new line.
        const target = event.target as HTMLElement;
        if (!target.closest("input, textarea, button, a, [data-details]")) {
          newLine.current?.focus();
        }
      }}
    >
      {/* nexo's own words (the weekday, hints, placeholder) are italic serif;
          the user's own words are sans. CODING_STANDARDS.md, "Design language". */}
      <p className="font-serif text-xl text-muted-foreground italic">
        {formatDay(localDate, { weekday: "long" })}
      </p>
      <h1 className="mt-1 text-[2.75rem] leading-[1.05] font-medium tracking-[-0.035em] sm:text-[56px]">
        {formatDay(localDate, { day: "numeric", month: "long" })}
      </h1>

      {tasks !== null && (
        <ul className="mt-11 flex flex-col gap-2.5" aria-label="Tasks">
          {tasks.map((task) => (
            <TaskLine
              key={task.id}
              task={task}
              // Worked out from the Task as it stands on the page rather than the
              // loaded `carriedOver` flag, so ticking it done drops the hint at once.
              carriedOverHint={
                shown !== null && isCarriedOver(task, shown.day)
                  ? plannedDayHint(task.plannedDay, shown.day)
                  : null
              }
              // A Carried-over Task's time was on an earlier day, so none shows.
              time={shown === null ? null : timeOnToday(task, shown.day)}
              onTimeChange={(time) => setTime(task, time)}
              onTimeUnreadable={() => setError(TIME_HINT)}
              openDetails={openDetailsOf === task.id}
              onDetailsOpened={() => setOpenDetailsOf(null)}
              onTitleChange={(title) => saveTitle(task.id, title)}
              onDetailsChange={(details) => saveDetails(task.id, details)}
              onChecklistItemTick={(item, ticked) => tickItem(task.id, item, ticked)}
              onDoneChange={(done) => setDone(task, done)}
              onDelete={() => deleteWithUndo(task)}
              onEmptied={() => {
                deleteEmptied(task);
                newLine.current?.focus();
              }}
            />
          ))}
          <li className="flex items-start gap-3.5 py-1">
            <TaskBox faint />
            <input
              ref={newLine}
              value={draft}
              aria-label="New Task"
              placeholder="Write a Task…"
              autoFocus={tasks.length === 0}
              className="min-w-0 flex-1 bg-transparent text-lg leading-[1.45] outline-none placeholder:font-serif placeholder:text-faint placeholder:italic sm:text-[19px]"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  save(draft, { openDetails: event.shiftKey });
                }
              }}
              // Autosave: text left on the new line is saved when it loses
              // focus (after a failed save this retries it), unless focus
              // moves to its time; a blank line is never saved.
              onBlur={(event) => {
                if (event.relatedTarget !== newLineTime.current) {
                  save(draft);
                }
              }}
            />
            <input
              ref={newLineTime}
              value={draftTime}
              aria-label="Planned time for the new Task"
              placeholder="add a time"
              className="mt-0.5 w-28 shrink-0 rounded-lg bg-muted px-2.5 py-0.5 text-[15px] tabular-nums outline-none placeholder:font-serif placeholder:text-faint placeholder:italic focus-visible:ring-2 focus-visible:ring-ring"
              onChange={(event) => setDraftTime(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  save(draft);
                  newLine.current?.focus();
                }
              }}
              onBlur={(event) => {
                if (event.relatedTarget !== newLine.current) {
                  save(draft);
                }
              }}
            />
          </li>
        </ul>
      )}

      {error !== null && (
        <p role="status" className="mt-4 font-serif text-base text-muted-foreground italic">
          {error}
        </p>
      )}

      {/* Only keys for features that exist; add one when its feature ships. */}
      <footer className="mt-auto flex flex-wrap justify-center gap-x-[22px] gap-y-1 pt-16 text-xs text-faint">
        <span>Enter: new Task</span>
        <span>Shift+Enter: Details</span>
        <span>[] : Checklist item</span>
        <span>{`${settingsKeys}: Settings`}</span>
      </footer>

      <UndoToast
        label="Task deleted"
        shown={undoable !== null}
        onUndo={() => undoable !== null && undoDelete(undoable)}
      />
    </main>
  );
}

/**
 * Saves a value after typing pauses, at once when asked, and on unmount if a
 * save is still waiting (the day changes, the page navigates), so nothing
 * typed is dropped. A value equal to the last one saved is not sent again.
 */
function useAutosave(commit: (value: string) => void, saved: string) {
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<(() => void) | null>(null);
  const lastSaved = useRef(saved);

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      pending.current?.();
    },
    [],
  );

  const cancel = () => {
    window.clearTimeout(timer.current);
    pending.current = null;
  };

  const saveNow = (value: string) => {
    cancel();
    if (value !== lastSaved.current) {
      lastSaved.current = value;
      commit(value);
    }
  };

  return {
    /** Starts an edit of a value currently saved as `saved`. */
    start: (saved: string) => {
      lastSaved.current = saved;
    },
    schedule: (value: string) => {
      cancel();
      const run = () => saveNow(value);
      pending.current = run;
      timer.current = window.setTimeout(run, AUTOSAVE_MS);
    },
    saveNow,
    cancel,
  };
}

/** An edit in progress: the text from before it, and the text now. */
type Edit = { original: string; value: string };

/**
 * Where in the Details text a click on one of its shown lines landed, so the
 * editor opens with the caret there. A Checklist item's marker is hidden, so
 * its length is added back. Undefined when the click is not on a line.
 */
function caretAtClick(event: React.MouseEvent, details: string): number | undefined {
  const lineElement = (event.target as HTMLElement).closest<HTMLElement>("[data-line]");
  if (lineElement === null) {
    return undefined;
  }
  const lineIndex = Number(lineElement.dataset.line);
  const lines = details.split("\n");
  const rawLine = lines[lineIndex] ?? "";
  const shownText = readDetails(rawLine)[0].text;
  const lineStart = lines.slice(0, lineIndex).reduce((sum, line) => sum + line.length + 1, 0);
  const textElement = lineElement.querySelector<HTMLElement>("[data-line-text]") ?? lineElement;
  // Beside the text (past its end, or on the checkbox gap) goes to the line's end.
  const within = offsetAtPoint(textElement, event.clientX, event.clientY) ?? shownText.length;
  return lineStart + (rawLine.length - shownText.length) + Math.min(within, shownText.length);
}

/** How many characters of `element`'s text lie before the point, if the point is in it. */
function offsetAtPoint(element: HTMLElement, x: number, y: number): number | undefined {
  let node: Node;
  let offset: number;
  if (typeof document.caretPositionFromPoint === "function") {
    const position = document.caretPositionFromPoint(x, y);
    if (position === null) {
      return undefined;
    }
    ({ offsetNode: node, offset } = position);
  } else {
    // WebKit (Safari, and Tauri on macOS) only has the older caretRangeFromPoint.
    const range = document.caretRangeFromPoint(x, y);
    if (range === null) {
      return undefined;
    }
    ({ startContainer: node, startOffset: offset } = range);
  }
  if (!element.contains(node)) {
    return undefined;
  }
  const before = document.createRange();
  before.setStart(element, 0);
  before.setEnd(node, offset);
  return before.toString().length;
}

/** Grows a textarea to fit its text, wrapped lines included. */
function fitHeight(textarea: HTMLTextAreaElement) {
  textarea.style.height = "auto";
  textarea.style.height = `${textarea.scrollHeight}px`;
}

/**
 * One Task line. Clicking the title edits it in place: typing autosaves after
 * a short pause and on leaving the line, Esc puts back the title from before
 * the edit, and Backspace on an emptied title removes the Task. A blank title
 * is never saved; leaving one blank restores the previous title.
 *
 * Shift+Enter in the title starts a new line of Details, shown muted under
 * the title. Details autosave the same way and are kept exactly as typed;
 * Shift+Enter in them starts another line, Enter or Esc ends the edit (Esc
 * putting back the Details from before it), and Backspace in empty Details
 * returns to the title.
 *
 * A Details line starting with "[] " (or "[ ] ") shows as a Checklist item
 * with its own checkbox once the edit ends; "[x] " is a ticked one. Ticking
 * one only rewrites that line; the Task itself stays open.
 */
function TaskLine({
  task,
  carriedOverHint,
  time,
  onTimeChange,
  onTimeUnreadable,
  openDetails,
  onDetailsOpened,
  onTitleChange,
  onDetailsChange,
  onChecklistItemTick,
  onDoneChange,
  onDelete,
  onEmptied,
}: {
  task: ShownTask;
  /** For a Carried-over Task, the hint of its Planned day ("from Tuesday"); else null. */
  carriedOverHint: string | null;
  /** The Planned time Today shows for the Task, if any. */
  time: PlannedTime | null;
  /** The owner set a new time, or cleared it (null). */
  onTimeChange: (time: PlannedTime | null) => void;
  /** The owner typed a time that cannot be read. */
  onTimeUnreadable: () => void;
  /** Opens the Details editor when the line first appears. */
  openDetails: boolean;
  onDetailsOpened: () => void;
  onTitleChange: (title: string) => void;
  onDetailsChange: (details: string) => void;
  onChecklistItemTick: (item: ChecklistItemRef, ticked: boolean) => void;
  onDoneChange: (done: boolean) => void;
  onDelete: () => void;
  onEmptied: () => void;
}) {
  const [titleEdit, setTitleEdit] = useState<Edit | null>(null);
  const [detailsEdit, setDetailsEdit] = useState<Edit | null>(() =>
    openDetails ? { original: task.details, value: task.details } : null,
  );
  const titleEditEnded = useRef(false);
  const detailsEditEnded = useRef(false);
  const detailsCaret = useRef<number | null>(null);
  const titleButton = useRef<HTMLButtonElement>(null);
  const titleSave = useAutosave(onTitleChange, task.title);
  const detailsSave = useAutosave(onDetailsChange, task.details);

  const startTitleEditing = () => {
    titleSave.start(task.title);
    titleEditEnded.current = false;
    setTitleEdit({ original: task.title, value: task.title });
  };

  // Ends the title edit once, keeping `value` (or the original title if it is blank).
  const endTitleEditing = (value: string, { refocus }: { refocus: boolean }) => {
    if (titleEdit === null || titleEditEnded.current) {
      return;
    }
    titleEditEnded.current = true;
    titleSave.saveNow(value.trim() === "" ? titleEdit.original : value.trim());
    setTitleEdit(null);
    if (refocus) {
      requestAnimationFrame(() => titleButton.current?.focus());
    }
  };

  // Opens Details for editing. The caret goes at `caret` (where a click on the
  // Details landed), else at the end, on a fresh line below what is already
  // there when `newLine` is set (Shift+Enter in the title).
  const startDetailsEditing = ({ newLine, caret }: { newLine: boolean; caret?: number }) => {
    const value = newLine && task.details !== "" ? `${task.details}\n` : task.details;
    detailsCaret.current = caret ?? null;
    detailsSave.start(task.details);
    detailsEditEnded.current = false;
    setDetailsEdit({ original: task.details, value });
  };

  // Ends the Details edit once. Empty lines left at the end (from Shift+Enter
  // with nothing typed after it) are dropped, and "[ ] " becomes "[] " as the
  // Tasks module saves it; everything else stays as typed.
  const endDetailsEditing = (value: string, { refocus }: { refocus: boolean }) => {
    if (detailsEdit === null || detailsEditEnded.current) {
      return;
    }
    detailsEditEnded.current = true;
    detailsSave.saveNow(normaliseDetails(value.replace(/\n+$/, "")));
    setDetailsEdit(null);
    if (refocus) {
      requestAnimationFrame(() => titleButton.current?.focus());
    }
  };

  // The Details as the page shows them: what is being typed, else what is saved.
  const details = detailsEdit?.value ?? task.details;
  const done = task.completedDay !== null;

  return (
    <li
      className={cn(
        "group flex items-start gap-3.5 py-1 transition-opacity",
        task.saving && "opacity-60",
      )}
    >
      {/* An ink mark, not a stock widget: a ring, filled in once the Task is done. */}
      <span className="mt-[7px] flex size-[15px] shrink-0 sm:mt-2">
        <input
          type="checkbox"
          checked={done}
          disabled={task.saving}
          aria-label={`${done ? "Reopen" : "Complete"} Task: ${task.title}`}
          className="size-[15px] cursor-pointer appearance-none rounded-full border-[1.5px] border-mark checked:border-foreground checked:bg-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none disabled:cursor-default"
          onChange={(event) => onDoneChange(event.target.checked)}
        />
      </span>
      {/* While the Task is done, everything under it reads as done: its text dims,
          its title and Details carry the ink strikethrough, and its Checklist items
          show ticked. Their saved ticks are kept, so reopening it shows them as
          they were. */}
      <div className={cn("min-w-0 flex-1", done && "text-faint")}>
        <div className="flex items-start gap-3">
          {titleEdit === null ? (
            <button
              ref={titleButton}
              type="button"
              disabled={task.saving}
              aria-label={`Edit Task: ${task.title}`}
              className="block min-w-0 flex-1 cursor-text text-left text-lg leading-[1.45] break-words outline-none sm:text-[19px]"
              onClick={startTitleEditing}
            >
              <span className={cn(done && "ink-strike")}>{task.title}</span>
              {carriedOverHint !== null && (
                <span className="ml-3 font-serif text-[15px] whitespace-nowrap text-muted-foreground italic">
                  {carriedOverHint}
                </span>
              )}
            </button>
          ) : (
            <input
              value={titleEdit.value}
              aria-label="Task title"
              autoFocus
              className="block min-w-0 flex-1 bg-transparent text-lg leading-[1.45] outline-none sm:text-[19px]"
              onFocus={(event) => {
                const end = event.target.value.length;
                event.target.setSelectionRange(end, end);
              }}
              onChange={(event) => {
                const value = event.target.value;
                setTitleEdit({ ...titleEdit, value });
                if (value.trim() === "") {
                  titleSave.cancel();
                } else {
                  titleSave.schedule(value.trim());
                }
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) {
                  return;
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  endTitleEditing(titleEdit.original, { refocus: true });
                } else if (event.key === "Enter" && event.shiftKey) {
                  event.preventDefault();
                  endTitleEditing(titleEdit.value, { refocus: false });
                  startDetailsEditing({ newLine: true });
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  endTitleEditing(titleEdit.value, { refocus: true });
                } else if (event.key === "Backspace" && titleEdit.value === "") {
                  event.preventDefault();
                  titleSave.cancel();
                  titleEditEnded.current = true;
                  onEmptied();
                }
              }}
              onBlur={() => endTitleEditing(titleEdit.value, { refocus: false })}
            />
          )}
          {!task.saving && (
            <TimeControl
              time={time}
              title={task.title}
              done={done}
              onChange={onTimeChange}
              onUnreadable={onTimeUnreadable}
            />
          )}
        </div>
        {detailsEdit !== null ? (
          <textarea
            value={detailsEdit.value}
            aria-label="Task Details"
            autoFocus
            rows={1}
            ref={(textarea) => {
              if (textarea !== null) {
                fitHeight(textarea);
              }
            }}
            className="mt-1 block w-full resize-none bg-transparent text-[15px] leading-[1.55] text-muted-foreground outline-none"
            onFocus={(event) => {
              const caret = detailsCaret.current ?? event.target.value.length;
              detailsCaret.current = null;
              event.target.setSelectionRange(caret, caret);
              onDetailsOpened();
            }}
            onChange={(event) => {
              const value = event.target.value;
              fitHeight(event.target);
              setDetailsEdit({ ...detailsEdit, value });
              detailsSave.schedule(value);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) {
                return;
              }
              if (event.key === "Escape") {
                event.preventDefault();
                endDetailsEditing(detailsEdit.original, { refocus: true });
              } else if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                endDetailsEditing(detailsEdit.value, { refocus: true });
              } else if (event.key === "Backspace" && detailsEdit.value === "") {
                event.preventDefault();
                endDetailsEditing("", { refocus: false });
                startTitleEditing();
              }
              // Shift+Enter is left to the textarea: it starts a new line.
            }}
            onBlur={() => endDetailsEditing(detailsEdit.value, { refocus: false })}
          />
        ) : (
          details !== "" && (
            <div
              data-details
              className={cn(
                "mt-1 cursor-text text-[15px] leading-[1.55] break-words whitespace-pre-wrap",
                done ? "text-faint" : "text-muted-foreground",
              )}
              onClick={(event) => {
                if (!task.saving && !(event.target as HTMLElement).closest("a, input")) {
                  startDetailsEditing({ newLine: false, caret: caretAtClick(event, details) });
                }
              }}
            >
              {readDetails(details).map((line, lineIndex) =>
                line.kind === "checklist" ? (
                  // Not a <label>: clicking the text edits the Details, only the box ticks.
                  <div
                    key={lineIndex}
                    data-line={lineIndex}
                    className={cn("flex items-start gap-2.5", !done && "text-checklist")}
                  >
                    <input
                      type="checkbox"
                      checked={done || line.ticked}
                      disabled={task.saving || done}
                      aria-label={`Checklist item: ${line.text}`}
                      className="mt-[7px] size-[11px] shrink-0 cursor-pointer appearance-none rounded-[3px] border-[1.2px] border-mark checked:border-checklist checked:bg-checklist focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-default"
                      onChange={(event) =>
                        onChecklistItemTick({ lineIndex, text: line.text }, event.target.checked)
                      }
                    />
                    <span
                      data-line-text
                      className={cn(
                        "min-w-0",
                        done
                          ? "ink-strike"
                          : line.ticked &&
                              "text-muted-foreground line-through decoration-mark",
                      )}
                    >
                      <DetailsText details={line.text} />
                    </span>
                  </div>
                ) : (
                  // An empty line keeps its height, as it did in the plain text.
                  <p key={lineIndex} data-line={lineIndex} className="min-h-6">
                    <span className={cn(done && line.text !== "" && "ink-strike")}>
                      <DetailsText details={line.text} />
                    </span>
                  </p>
                ),
              )}
            </div>
          )
        )}
      </div>
      {!task.saving && (
        <button
          type="button"
          aria-label={`Delete Task: ${task.title}`}
          className="mt-1 shrink-0 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none"
          onClick={onDelete}
        >
          <Trash2 aria-hidden="true" className="size-4" />
        </button>
      )}
    </li>
  );
}

/**
 * A Task's Planned time on Today: its start and end, or, on hover or focus,
 * "add a time". Clicking it opens a box to type a time in; Enter or leaving
 * keeps it, blank clears it, and Esc keeps the old one. A time that cannot be
 * read is not saved.
 */
function TimeControl({
  time,
  title,
  done,
  onChange,
  onUnreadable,
}: {
  time: PlannedTime | null;
  title: string;
  done: boolean;
  onChange: (time: PlannedTime | null) => void;
  onUnreadable: () => void;
}) {
  const shown = time === null ? "" : writePlannedTime(time);
  const [typed, setTyped] = useState<string | null>(null);
  const ended = useRef(false);
  const button = useRef<HTMLButtonElement>(null);

  const end = (value: string | null, { refocus }: { refocus: boolean }) => {
    if (ended.current) {
      return;
    }
    ended.current = true;
    setTyped(null);
    if (value !== null) {
      const read = readPlannedTime(value);
      if (read === "invalid") {
        onUnreadable();
      } else if ((read === null ? "" : writePlannedTime(read)) !== shown) {
        onChange(read);
      }
    }
    if (refocus) {
      requestAnimationFrame(() => button.current?.focus());
    }
  };

  if (typed !== null) {
    return (
      <input
        autoFocus
        value={typed}
        aria-label={`Planned time for ${title}`}
        placeholder="14:00–15:00"
        className="mt-1 w-28 shrink-0 rounded-lg bg-muted px-2.5 py-0.5 text-[15px] text-foreground tabular-nums outline-none placeholder:font-serif placeholder:text-faint placeholder:italic focus-visible:ring-2 focus-visible:ring-ring"
        onFocus={(event) => event.target.select()}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            end(typed, { refocus: true });
          } else if (event.key === "Escape") {
            event.preventDefault();
            end(null, { refocus: true });
          }
        }}
        onBlur={() => end(typed, { refocus: false })}
      />
    );
  }
  return (
    <button
      ref={button}
      type="button"
      aria-label={time === null ? `Add a time to ${title}` : `Change the time of ${title}: ${shown}`}
      className={cn(
        "mt-1.5 shrink-0 rounded font-serif text-[15px] whitespace-nowrap italic tabular-nums transition-opacity hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        done ? "text-faint" : "text-muted-foreground",
        // "add a time" only shows where the owner is looking, like the delete icon.
        time === null &&
          "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100",
      )}
      onClick={() => {
        ended.current = false;
        setTyped(shown);
      }}
    >
      {time === null ? "add a time" : shown}
    </button>
  );
}

/** The checkbox square in front of the new line, before it is a Task. */
function TaskBox({ faint = false }: { faint?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "mt-[7px] size-[15px] shrink-0 rounded-full border-[1.5px] border-mark sm:mt-2",
        faint && "border-dashed border-mark-faint",
      )}
    />
  );
}
