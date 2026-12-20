import { toLocalDate, type LocalDate } from "@/tasks/local-date";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When a Note was last edited, as its list says it: a clock time today, then
 * "Yesterday", a weekday within the week, and a date before that. `editedAt`
 * is an instant and `today` the owner's local day, so both are read in the
 * browser's own time zone.
 */
export function editedLabel(editedAt: string, today: LocalDate): string {
  const edited = new Date(editedAt);
  const day = toLocalDate(edited);
  const daysAgo = Math.round((Date.parse(today) - Date.parse(day)) / DAY_MS);
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", options).format(edited);
  if (daysAgo <= 0) {
    return format({ hour: "2-digit", minute: "2-digit" });
  }
  if (daysAgo === 1) {
    return "Yesterday";
  }
  if (daysAgo < 7) {
    return format({ weekday: "long" });
  }
  return format({
    day: "numeric",
    month: "short",
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
  });
}
