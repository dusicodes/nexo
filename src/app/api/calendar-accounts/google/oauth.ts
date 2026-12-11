import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";

/**
 * Shared by the two routes that connect a Google Calendar account. Both are
 * under /api, which the proxy leaves open, so each checks the session itself.
 * The state cookie ties Google's answer to the browser and session that asked.
 */

export const STATE_COOKIE = "nexo.calendar-account-state";
export const STATE_PATH = "/api/calendar-accounts/google";

const baseURL = () => process.env.BETTER_AUTH_URL ?? "http://localhost:3000";

/** The redirect URI to register in the Google Cloud console. */
export const redirectUri = () => new URL(`${STATE_PATH}/callback`, baseURL()).toString();

export const redirectTo = (path: string) => NextResponse.redirect(new URL(path, baseURL()));

export async function sessionId(request: NextRequest): Promise<string | null> {
  const found = await auth.api.getSession({ headers: request.headers });
  return found?.session.id ?? null;
}
