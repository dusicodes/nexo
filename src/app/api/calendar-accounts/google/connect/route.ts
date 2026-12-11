import { NextResponse, type NextRequest } from "next/server";
import { consentUrl } from "@/calendars/google";
import { redirectTo, redirectUri, sessionId, STATE_COOKIE, STATE_PATH } from "../oauth";

/** Sends the signed-in owner to Google to let nexo read an account's calendars. */
export async function GET(request: NextRequest) {
  const session = await sessionId(request);
  if (session === null) {
    return redirectTo("/login");
  }
  const state = crypto.randomUUID();
  const response = NextResponse.redirect(consentUrl({ state, redirectUri: redirectUri() }));
  response.cookies.set(STATE_COOKIE, `${state}.${session}`, {
    path: STATE_PATH,
    httpOnly: true,
    sameSite: "lax",
    secure: redirectUri().startsWith("https:"),
    maxAge: 10 * 60,
  });
  return response;
}
