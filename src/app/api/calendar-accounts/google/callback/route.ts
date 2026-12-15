import type { NextRequest } from "next/server";
import { ConnectAccountError, connectAccount } from "@/calendars/calendars";
import type { ConnectOutcome } from "@/calendar/connect-outcome";
import { redirectTo, redirectUri, sessionId, STATE_COOKIE, STATE_PATH } from "../oauth";

/**
 * Where Google sends the owner back. Connects the account only when the state
 * matches the one this session asked with, then returns to nexo saying how it
 * went.
 */
export async function GET(request: NextRequest) {
  const session = await sessionId(request);
  if (session === null) {
    return redirectTo("/login");
  }
  const response = redirectTo(`/?calendar-account=${await answer(request, session)}`);
  response.cookies.set(STATE_COOKIE, "", { path: STATE_PATH, maxAge: 0 });
  return response;
}

async function answer(request: NextRequest, session: string): Promise<ConnectOutcome> {
  const query = request.nextUrl.searchParams;
  if (request.cookies.get(STATE_COOKIE)?.value !== `${query.get("state")}.${session}`) {
    return "failed";
  }
  const code = query.get("code");
  if (code === null) {
    return query.get("error") === "access_denied" ? "denied" : "failed";
  }
  try {
    const { canWrite } = await connectAccount({ code, redirectUri: redirectUri() });
    return canWrite ? "connected" : "connected-read-only";
  } catch (error) {
    console.error("Couldn't connect a Calendar account:", error);
    return error instanceof ConnectAccountError ? error.reason : "failed";
  }
}
