import type { LocalDate } from "@/tasks/local-date";

/**
 * The Journal (GLOSSARY.md): the one Notebook nexo provides itself, holding
 * an Entry for each day written in. It is no row in the notebooks table; an
 * Entry is a Note with its day (D11). Free of the database, so the page and
 * the Notes module share it.
 */

/** Stands for the Journal where a Notebook's id would go; Notebook ids are UUIDs, so never one. */
export const JOURNAL = "journal";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The title of the Entry for `day`, as "Friday 18 December 2026". */
export function entryTitle(day: LocalDate): string {
  return `${entryName(day)} ${Number(day.slice(0, 4))}`;
}

/** What a list calls the Entry for `day`: its title without the year, as "Friday 18 December". */
export function entryName(day: LocalDate): string {
  const [year, month, date] = day.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
  return `${DAYS[weekday]} ${date} ${MONTHS[month - 1]}`;
}
