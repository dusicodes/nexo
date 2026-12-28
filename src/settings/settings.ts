import { inArray } from "drizzle-orm";
import { DEFAULT_WEEK_START, WEEK_STARTS, type WeekStart } from "@/calendar/days";
import { getDb } from "@/db/client";
import { settings } from "@/db/schema";
import type { Theme } from "@/lib/theme";

/**
 * Settings (GLOSSARY.md): the user's choices about nexo as a whole, kept in
 * the `settings` store so they follow the user to every device. Read and
 * written only through this module (issue #67). A choice never made reads as
 * its starting value, except light or dark: that reads as null, so the page
 * can take the one this browser already has and save it (issue #67,
 * "Starting values").
 */

export type Settings = {
  theme: Theme | null;
  weekStart: WeekStart;
};

/** One Setting and its new value. */
export type SettingChange =
  | { name: "theme"; value: Theme }
  | { name: "weekStart"; value: WeekStart };

const KEYS = {
  theme: "appearance.theme",
  weekStart: "calendar.weekStart",
} as const;

const THEMES: readonly Theme[] = ["dark", "light"];

const isTheme = (value: unknown): value is Theme => THEMES.includes(value as Theme);
const isWeekStart = (value: unknown): value is WeekStart => WEEK_STARTS.includes(value as WeekStart);

export class InvalidSettingError extends Error {
  constructor(name: string) {
    super(`That is not a value for ${name}.`);
    this.name = "InvalidSettingError";
  }
}

export async function read(): Promise<Settings> {
  const rows = await getDb()
    .select()
    .from(settings)
    .where(inArray(settings.key, Object.values(KEYS)));
  const stored = (key: string) => rows.find((row) => row.key === key)?.value;
  const theme = stored(KEYS.theme);
  const weekStart = stored(KEYS.weekStart);
  return {
    theme: isTheme(theme) ? theme : null,
    weekStart: isWeekStart(weekStart) ? weekStart : DEFAULT_WEEK_START,
  };
}

/** Saves one Setting; refuses a value it does not have. */
export async function change(change: SettingChange): Promise<void> {
  const valid = change.name === "theme" ? isTheme(change.value) : isWeekStart(change.value);
  if (!valid || !(change.name in KEYS)) {
    throw new InvalidSettingError(String(change.name));
  }
  const key = KEYS[change.name];
  const { value } = change;
  await getDb()
    .insert(settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

