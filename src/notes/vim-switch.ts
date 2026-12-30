import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { settings } from "@/db/schema";

/**
 * Whether a Note's body takes Vim motions (issue #70). On unless the owner
 * switched it off; the Settings sheet (#67) is to get the toggle.
 */

const SWITCH_KEY = "notes.vimMotions";

export async function isOn(): Promise<boolean> {
  const [row] = await getDb().select().from(settings).where(eq(settings.key, SWITCH_KEY));
  return row?.value !== false;
}

export async function switchTo(on: boolean): Promise<void> {
  await getDb()
    .insert(settings)
    .values({ key: SWITCH_KEY, value: on })
    .onConflictDoUpdate({ target: settings.key, set: { value: on, updatedAt: new Date() } });
}
