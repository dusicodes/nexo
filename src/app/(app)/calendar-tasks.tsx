"use client";

import { cn } from "cn";
import { placeTasks } from "@/calendar/task-times";
import type { CalendarColour } from "@/calendar/colours";
import { toMinutes, type Placement } from "@/calendar/times";
import type { LocalDate } from "@/tasks/local-date";
import { writePlannedTime, type PlannedTime } from "@/tasks/planned-time";
import type { TaskPlan, TodayTask } from "@/tasks/tasks";

/**
 * Tasks on the Calendar (issue #42). A Task with a Planned time sits in its
 * day's hours, drawn unlike an Event: an outlined block with the Task's own
 * ink ring. One without sits in its day's top strip. Both can be dragged
 * (calendar-events.tsx carries the drag) and ticked done in place; a done
 * Task is struck through.
 */

/** A day's Tasks as the grid shows them, with the one being dragged where the drag has it. */
export function tasksOfDay(
  day: LocalDate,
  tasks: TodayTask[],
  held: { id: string; plan: TaskPlan } | null,
) {
  return placeTasks(
    tasks.map((task) => (task.id === held?.id ? { ...task, ...held.plan } : task)),
    day,
  );
}

type TaskProps = {
  heldId: string | null;
  onPress: (event: React.PointerEvent, task: TodayTask, edge: boolean) => void;
  onDone: (task: TodayTask, done: boolean) => void;
};

/** The ring a Task is ticked with, as on Today but smaller. */
function TaskRing({ task, onDone }: { task: TodayTask; onDone: TaskProps["onDone"] }) {
  const done = task.completedDay !== null;
  return (
    <input
      type="checkbox"
      checked={done}
      aria-label={`${done ? "Reopen" : "Complete"} Task: ${task.title}`}
      className="mt-[3px] size-[10px] shrink-0 cursor-pointer appearance-none rounded-full border-[1.25px] border-mark checked:border-foreground checked:bg-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      onPointerDown={(pointer) => pointer.stopPropagation()}
      onChange={(change) => onDone(task, change.target.checked)}
    />
  );
}

/**
 * The Task being dragged out of `day`'s strip, if any. Its strip keeps an
 * empty place for it while the drag lasts, so the strip keeps its height and
 * the hours below do not jump under the pointer.
 */
export function leavingStrip(
  day: LocalDate,
  tasks: TodayTask[],
  held: { id: string; plan: TaskPlan } | null,
): TodayTask | null {
  if (held === null || (held.plan.plannedDay === day && held.plan.plannedTime === null)) {
    return null;
  }
  return (
    tasks.find(
      (task) => task.id === held.id && task.plannedDay === day && task.plannedTime === null,
    ) ?? null
  );
}

/** A day's Tasks without a time, in its top strip, and the empty place of one being dragged out. */
export function StripTasks({
  tasks,
  leaving,
  heldId,
  onPress,
  onDone,
}: TaskProps & { tasks: TodayTask[]; leaving: TodayTask | null }) {
  return (
    <>
      {tasks.map((task) => (
        <StripTask key={task.id} task={task} held={heldId === task.id} onPress={onPress} onDone={onDone} />
      ))}
      {leaving !== null && (
        <div aria-hidden="true" className="invisible">
          <StripTask task={leaving} held={false} onPress={() => {}} onDone={() => {}} />
        </div>
      )}
    </>
  );
}

function StripTask({
  task,
  held,
  onPress,
  onDone,
}: Omit<TaskProps, "heldId"> & { task: TodayTask; held: boolean }) {
  const done = task.completedDay !== null;
  return (
    <div
      role="group"
      aria-label={`Task without a time: ${task.title}`}
      title="Drag into the hours to give it a time"
      className={cn(
        "flex min-w-0 cursor-grab touch-none items-start gap-1.5 rounded-[7px] bg-muted px-[7px] py-[3px] text-[12.5px] leading-[1.3] select-none",
        held && "cursor-grabbing shadow-[0_10px_26px_var(--panel-shadow)]",
      )}
      onPointerDown={(pointer) => onPress(pointer, task, false)}
    >
      <TaskRing task={task} onDone={onDone} />
      <span className={cn("min-w-0 truncate", done && "text-faint")}>
        <span className={cn(done && "ink-strike")}>{task.title}</span>
      </span>
    </div>
  );
}

/** A day's Tasks with a time, placed in its hours beside its Events. */
export function DayTasks({
  tasks,
  placed,
  hourPx,
  heldId,
  isPast,
  onPress,
  onDone,
  colourOf,
  pushTarget,
  pendingId,
  onPush,
}: TaskProps & {
  tasks: (TodayTask & { plannedTime: PlannedTime })[];
  placed: Map<string, Placement>;
  hourPx: number;
  isPast: (task: TodayTask & { plannedTime: PlannedTime }) => boolean;
  /** The colour of the Google Calendar a Pushed Task was pushed to; null for one that is only in nexo. */
  colourOf: (task: TodayTask) => CalendarColour | null;
  /** Where "Add to Google" would put a timed Task that is only in nexo; null when it is pushed already or nothing qualifies. */
  pushTarget: (task: TodayTask) => { name: string } | null;
  /** The Pushed Task whose change waits for the owner to confirm it in Google; drawn pencilled in. */
  pendingId: string | null;
  onPush: (task: TodayTask) => void;
}) {
  return tasks.map((task) => {
    const { start, end } = task.plannedTime;
    const { column, columns } = placed.get(task.id) ?? { column: 0, columns: 1 };
    const top = (toMinutes(start) / 60) * hourPx;
    const height = Math.max(((toMinutes(end) - toMinutes(start)) / 60) * hourPx, 18) - 2;
    const done = task.completedDay !== null;
    const time = writePlannedTime(task.plannedTime);
    const colour = colourOf(task);
    const target = pushTarget(task);
    return (
      <div
        key={task.id}
        role="group"
        aria-label={`Task: ${task.title}, ${time}`}
        title="Task · drag to move, drag the bottom edge to change its length"
        data-calendar-colour={colour ?? undefined}
        className={cn(
          "group/task absolute flex cursor-grab touch-none items-start gap-1.5 overflow-hidden rounded-lg border-[1.5px] bg-background px-[7px] py-[3px] text-[12.5px] leading-[1.3] select-none",
          colour === null ? "border-foreground/35" : "border-(--calendar)",
          heldId === task.id && "z-20 cursor-grabbing shadow-[0_10px_26px_var(--panel-shadow)]",
          heldId !== task.id && isPast(task) && "opacity-55",
          pendingId === task.id && "opacity-70 outline-1 outline-dashed outline-foreground",
        )}
        style={{
          top,
          height,
          left: `calc(${column} * 100% / ${columns} + 2px)`,
          width: `calc(100% / ${columns} - 4px)`,
        }}
        onPointerDown={(pointer) => onPress(pointer, task, false)}
      >
        <TaskRing task={task} onDone={onDone} />
        <div className={cn("min-w-0", done && "text-faint")}>
          <span className="block truncate">
            <span className={cn(done && "ink-strike")}>{task.title}</span>
          </span>
          {height > 34 && (
            <span className="block truncate font-serif text-[11.5px] italic tabular-nums">{time}</span>
          )}
        </div>
        {target !== null && (
          <button
            type="button"
            aria-label={`Add ${task.title} to Google · ${target.name}`}
            title={`Add to Google · ${target.name}`}
            className="absolute top-px right-[5px] text-sm text-foreground opacity-0 transition-opacity group-hover/task:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 focus-visible:outline-none"
            onPointerDown={(pointer) => pointer.stopPropagation()}
            onClick={() => onPush(task)}
          >
            ↗
          </button>
        )}
        <span
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-[7px] cursor-ns-resize"
          onPointerDown={(pointer) => onPress(pointer, task, true)}
        />
      </div>
    );
  });
}
