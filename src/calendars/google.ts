import type { GoogleWallTime } from "@/calendar/targets";
import { readAuthConfig } from "@/lib/auth-config";

/**
 * The Google adapter for Calendar accounts: the OAuth steps and the two
 * Calendar API calls nexo makes. It runs only on the server, with the same
 * OAuth client as sign-in. Connecting is separate from signing in: it does not go through
 * Better Auth, whose allowlist would refuse a school account.
 */

/** Reading the owner's calendars and their Events. Without it an account cannot be connected. */
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
/**
 * Creating, changing and deleting Events (not calendars themselves). The
 * owner may leave it unticked on the consent screen: the account then
 * connects read-only.
 */
export const WRITE_SCOPE = "https://www.googleapis.com/auth/calendar.events";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API = "https://www.googleapis.com/calendar/v3";

const TIMEOUT_MS = 15_000;
/** Stops a paging answer that never ends. */
const MAX_PAGES = 20;

/** Google no longer takes the refresh token: the owner has to connect the account again. */
export class GoogleAccessRevokedError extends Error {
  constructor() {
    super("Google no longer allows access to this account.");
    this.name = "GoogleAccessRevokedError";
  }
}

/** Google answered a write with an error; `status` is its HTTP status. */
export class GoogleRequestError extends Error {
  constructor(readonly status: number, path: string) {
    super(`Google Calendar answered HTTP ${status} for ${path}`);
    this.name = "GoogleRequestError";
  }
}

/** True when Google says the Event is not there any more. */
export const isGone = (error: unknown) =>
  error instanceof GoogleRequestError && (error.status === 404 || error.status === 410);

/** One entry of an account's calendar list. */
export type GoogleCalendar = {
  id: string;
  summary?: string;
  summaryOverride?: string;
  backgroundColor?: string;
  primary?: boolean;
  /** What the owner may do in it; "owner" and "writer" may change its Events. */
  accessRole?: string;
};

type GoogleTime = { date?: string; dateTime?: string; timeZone?: string };

/** One occurrence from a calendar; repeating Events arrive already expanded. */
export type GoogleEvent = {
  id: string;
  status?: string;
  eventType?: string;
  summary?: string;
  location?: string;
  start?: GoogleTime;
  end?: GoogleTime;
  organizer?: { self?: boolean };
  creator?: { self?: boolean };
  /** Everyone invited; an Event with no one but the owner may have just their own entry. */
  attendees?: { self?: boolean; email?: string }[];
  /** On a repeating Event itself: its RRULE, EXDATE and RDATE lines. */
  recurrence?: string[];
  /** Set on one occurrence of a repeating Event: the repeating Event's id. */
  recurringEventId?: string;
  /** Set on one occurrence of a repeating Event: when it falls by the rule. */
  originalStartTime?: GoogleTime;
};

/** Where to send the owner to let nexo read, and write Events to, an account's calendars. */
export function consentUrl({ state, redirectUri }: { state: string; redirectUri: string }): string {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: readAuthConfig().googleClientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: `${CALENDAR_SCOPE} ${WRITE_SCOPE}`,
    // A refresh token, so the Calendars keep refreshing on later days; Google
    // gives one only when it shows the consent screen.
    access_type: "offline",
    prompt: "consent select_account",
    state,
  }).toString();
  return url.toString();
}

const send = (url: string, init: RequestInit = {}) =>
  fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });

type Tokens = { access_token: string; refresh_token?: string; scope?: string };

async function token(grant: Record<string, string>): Promise<Tokens> {
  const { googleClientId, googleClientSecret } = readAuthConfig();
  const response = await send(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({ client_id: googleClientId, client_secret: googleClientSecret, ...grant }),
  });
  if (!response.ok) {
    const { error } = (await response.json().catch(() => ({}))) as { error?: string };
    if (error === "invalid_grant") {
      throw new GoogleAccessRevokedError();
    }
    throw new Error(`Google refused a token: HTTP ${response.status} ${error ?? ""}`);
  }
  return response.json() as Promise<Tokens>;
}

/** Turns the code Google sends back into tokens and the scopes the owner granted. */
export async function exchangeCode({ code, redirectUri }: { code: string; redirectUri: string }) {
  const tokens = await token({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? null,
    scopes: (tokens.scope ?? "").split(" "),
  };
}

/** A short-lived access token from the account's refresh token. */
export async function accessToken(refreshToken: string): Promise<string> {
  return (await token({ grant_type: "refresh_token", refresh_token: refreshToken })).access_token;
}

/** Gives up nexo's access to an account. */
export async function revoke(refreshToken: string): Promise<void> {
  const response = await send(REVOKE_URL, { method: "POST", body: new URLSearchParams({ token: refreshToken }) });
  if (!response.ok) {
    throw new Error(`Google refused to revoke a token: HTTP ${response.status}`);
  }
}

async function allPages<T>(path: string, params: Record<string, string>, bearer: string): Promise<T[]> {
  const items: T[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ ...params, ...(pageToken ? { pageToken } : {}) });
    const response = await send(`${API}${path}?${query}`, {
      headers: { authorization: `Bearer ${bearer}` },
    });
    if (!response.ok) {
      throw new Error(`Google Calendar answered HTTP ${response.status} for ${path}`);
    }
    const body = (await response.json()) as { items?: T[]; nextPageToken?: string };
    items.push(...(body.items ?? []));
    pageToken = body.nextPageToken;
    if (!pageToken) {
      return items;
    }
  }
  throw new Error(`Google Calendar gave too many pages for ${path}`);
}

/** Every calendar in the account's list, shared and subscribed ones included. */
export function listCalendars(bearer: string): Promise<GoogleCalendar[]> {
  return allPages<GoogleCalendar>("/users/me/calendarList", { maxResults: "250", showHidden: "true" }, bearer);
}

/** A calendar's Events between two instants, repeating ones expanded. */
export function listEvents(bearer: string, calendarId: string, from: Date, to: Date): Promise<GoogleEvent[]> {
  return allPages<GoogleEvent>(
    `/calendars/${encodeURIComponent(calendarId)}/events`,
    { singleEvents: "true", maxResults: "2500", timeMin: from.toISOString(), timeMax: to.toISOString() },
    bearer,
  );
}

/**
 * The repeating Events among a calendar's Events between two instants, each
 * once, with its rule (`recurrence`), as nexo needs them to show how an
 * occurrence repeats.
 */
export async function listRepeating(bearer: string, calendarId: string, from: Date, to: Date): Promise<GoogleEvent[]> {
  const all = await allPages<GoogleEvent>(
    `/calendars/${encodeURIComponent(calendarId)}/events`,
    { singleEvents: "false", maxResults: "2500", timeMin: from.toISOString(), timeMax: to.toISOString() },
    bearer,
  );
  return all.filter((event) => event.recurrence !== undefined && event.status !== "cancelled");
}

/** The occurrences of one repeating Event between two instants. */
export function listInstances(
  bearer: string,
  calendarId: string,
  eventId: string,
  from: Date,
  to: Date,
): Promise<GoogleEvent[]> {
  return allPages<GoogleEvent>(
    `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}/instances`,
    { maxResults: "2500", timeMin: from.toISOString(), timeMax: to.toISOString() },
    bearer,
  );
}

/** One Event, a repeating one as itself with its rule. */
export async function getEvent(bearer: string, calendarId: string, eventId: string): Promise<GoogleEvent> {
  const path = `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`;
  const response = await send(`${API}${path}`, { headers: { authorization: `Bearer ${bearer}` } });
  if (!response.ok) {
    throw new GoogleRequestError(response.status, path);
  }
  return (await response.json()) as GoogleEvent;
}

/**
 * An Event nexo writes: its title and when, in the owner's zone, and for a
 * repeating one its rule lines ("RRULE:FREQ=WEEKLY;BYDAY=TU"); an empty
 * list makes a repeating Event stop repeating.
 */
export type NewGoogleEvent = { summary: string; start: GoogleWallTime; end: GoogleWallTime; recurrence?: string[] };

/**
 * Creates an Event in a calendar. Google is told not to send anyone an update:
 * what nexo writes is the owner's own Event, with no guests.
 */
export async function insertEvent(bearer: string, calendarId: string, event: NewGoogleEvent): Promise<GoogleEvent> {
  const path = `/calendars/${encodeURIComponent(calendarId)}/events`;
  const response = await send(`${API}${path}?sendUpdates=none`, {
    method: "POST",
    headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
    body: JSON.stringify(event),
  });
  if (!response.ok) {
    throw new GoogleRequestError(response.status, path);
  }
  return (await response.json()) as GoogleEvent;
}

/** Changes an Event's title or times. Nobody is told: nexo only writes Events with no guests. */
export async function patchEvent(
  bearer: string,
  calendarId: string,
  eventId: string,
  changes: Partial<NewGoogleEvent>,
): Promise<GoogleEvent> {
  const path = `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`;
  const response = await send(`${API}${path}?sendUpdates=none`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
    body: JSON.stringify(changes),
  });
  if (!response.ok) {
    throw new GoogleRequestError(response.status, path);
  }
  return (await response.json()) as GoogleEvent;
}

/** Deletes an Event. */
export async function deleteEvent(bearer: string, calendarId: string, eventId: string): Promise<void> {
  const path = `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`;
  const response = await send(`${API}${path}?sendUpdates=none`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${bearer}` },
  });
  if (!response.ok) {
    throw new GoogleRequestError(response.status, path);
  }
}
