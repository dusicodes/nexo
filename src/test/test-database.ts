import { afterAll, beforeAll, vi } from "vitest";

/**
 * Points the database at in-memory PGlite and applies the real migrations.
 * Call it at the top of a describe block, before any beforeAll that imports
 * code using the database. Each test file gets its own database, because
 * Vitest isolates modules per file.
 */
export function useTestDatabase() {
  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", "memory");

    const { runMigrations } = await import("@/db/migrate");
    await runMigrations();
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });
}

/**
 * Removes every Task, so a test starts from an empty Today. Open Tasks carry
 * over to later days (GLOSSARY.md, Carried-over Task), so tests that share a
 * database cannot stay apart by using different days. Test setup only: outside
 * tests, Tasks are read and written only through the Tasks module.
 */
export async function clearTasks() {
  const { getDb } = await import("@/db/client");
  const { tasks } = await import("@/db/schema");
  await getDb().delete(tasks);
}

/** Removes every Event, so a test starts from an empty Calendar. Test setup only. */
export async function clearEvents() {
  const { getDb } = await import("@/db/client");
  const { events } = await import("@/db/schema");
  await getDb().delete(events);
}

/** Removes every Subscription, Calendar account and the nexo Calendar's on/off switch, so a test starts with only nexo's own Calendar. Test setup only. */
export async function clearCalendars() {
  const { getDb } = await import("@/db/client");
  const { calendarAccounts, settings, subscriptions } = await import("@/db/schema");
  await getDb().delete(subscriptions);
  await getDb().delete(calendarAccounts);
  await getDb().delete(settings);
}

/** Removes every Note and Notebook, so a test starts with none. Test setup only. */
export async function clearNotes() {
  const { getDb } = await import("@/db/client");
  const { notebooks, notes } = await import("@/db/schema");
  await getDb().delete(notes);
  await getDb().delete(notebooks);
}
