"use server";

import * as settings from "@/settings/settings";
import { requireSession } from "./require-session";

/**
 * Server Functions behind the Settings sheet (issue #67). Each one checks the
 * signed-in session itself (require-session.ts); every rule lives in the
 * Settings module.
 */

/** The Settings, and the signed-in email the sheet shows under Account. */
export async function loadSettings(): Promise<{ settings: settings.Settings; email: string }> {
  const session = await requireSession();
  return { settings: await settings.read(), email: session.user.email };
}

export async function changeSetting(change: settings.SettingChange): Promise<void> {
  await requireSession();
  await settings.change(change);
}
