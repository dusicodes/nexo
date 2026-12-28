import { vi } from "vitest";
import { addDays } from "@/calendar/days";
import { daysBetween, repeatDays } from "@/calendar/repeat";

/**
 * A fake Google: the OAuth token and revoke endpoints and the Calendar API
 * reads and Event writes nexo makes, for the accounts a test sets up. Tests change `accounts`
 * to change what Google would answer, and read `requests` for what was asked.
 */

export type FakeCalendar = {
  id: string;
  summary: string;
  summaryOverride?: string;
  backgroundColor?: string;
  primary?: boolean;
  /** What the owner may do here; "owner" and "writer" can change Events. */
  accessRole?: "owner" | "writer" | "reader" | "freeBusyReader";
  events?: Record<string, unknown>[];
};

export type FakeAccount = {
  code: string;
  refreshToken: string;
  calendars: FakeCalendar[];
  /** The scope Google says was granted. */
  scope?: string;
  /** True once the owner has taken nexo's access away, or the token expired. */
  revoked?: boolean;
};

export const READONLY_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
export const WRITE_SCOPE = "https://www.googleapis.com/auth/calendar.events";
/** What the owner grants when they leave both boxes ticked on the consent screen. */
export const FULL_SCOPE = `${READONLY_SCOPE} ${WRITE_SCOPE}`;

/** How far ahead the fake works out a repeating Event's occurrences. */
const REPEAT_DAYS = 120;

type Stored = Record<string, unknown> & {
  id: string;
  recurrence?: string[];
  recurringEventId?: string;
  start?: { dateTime?: string; timeZone?: string };
  end?: { dateTime?: string; timeZone?: string };
};

/**
 * A repeating Event's occurrences, as Google gives them with singleEvents:
 * ids `<series id>_<YYYYMMDD>`, each with the series' fields and its own
 * start and end. Only timed Events and the RRULE line are understood.
 */
export function instancesOf(series: Stored): Stored[] {
  const rule = series.recurrence?.find((line) => line.startsWith("RRULE:"))?.slice("RRULE:".length);
  const start = series.start?.dateTime;
  const end = series.end?.dateTime;
  if (rule === undefined || start === undefined || end === undefined) {
    return [];
  }
  const first = start.slice(0, 10);
  const length = daysBetween(first, end.slice(0, 10));
  const { recurrence: _, ...fields } = series;
  void _;
  return repeatDays(rule, first, first, addDays(first, REPEAT_DAYS)).map((day) => {
    const at = { ...series.start, dateTime: `${day}${start.slice(10)}` };
    return {
      ...fields,
      id: `${series.id}_${day.replaceAll("-", "")}`,
      recurringEventId: series.id,
      originalStartTime: at,
      start: at,
      end: { ...series.end, dateTime: `${addDays(day, length)}${end.slice(10)}` },
    };
  });
}

/** A calendar's stored Events with a repeating one's occurrences worked out again from it. */
function regenerate(events: Stored[], series: Stored): Stored[] {
  const others = events.filter((event) => event.recurringEventId !== series.id);
  return series.recurrence === undefined ? others : [...others, ...instancesOf(series)];
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function fakeGoogle(accounts: FakeAccount[], { pageSize = 100, calendarLists = Infinity } = {}) {
  let listed = 0;
  const requests: { url: URL; body: URLSearchParams; method: string; payload?: unknown }[] = [];
  const down = new Set<string>();
  /** Calendars whose writes Google answers with a server error. */
  const refusing = new Set<string>();
  let created = 0;

  const page = <T>(items: T[], url: URL) => {
    const from = Number(url.searchParams.get("pageToken") ?? 0);
    const next = from + pageSize;
    return json({
      items: items.slice(from, next),
      ...(next < items.length ? { nextPageToken: String(next) } : {}),
    });
  };

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input);
      const text = init.body?.toString() ?? "";
      const body = new URLSearchParams(text);
      const payload = text.startsWith("{") ? JSON.parse(text) : undefined;
      requests.push({ url, body, method: init.method ?? "GET", payload });

      if (url.href === "https://oauth2.googleapis.com/token") {
        const account = accounts.find((candidate) =>
          body.get("grant_type") === "authorization_code"
            ? candidate.code === body.get("code")
            : candidate.refreshToken === body.get("refresh_token"),
        );
        if (account === undefined || account.revoked) {
          return json({ error: "invalid_grant" }, 400);
        }
        return json({
          access_token: `access:${account.refreshToken}`,
          refresh_token: body.get("grant_type") === "authorization_code" ? account.refreshToken : undefined,
          expires_in: 3599,
          scope: account.scope ?? READONLY_SCOPE,
        });
      }
      if (url.origin === "https://oauth2.googleapis.com" && url.pathname === "/revoke") {
        return json({});
      }

      const bearer = new Headers(init.headers).get("authorization");
      const account = accounts.find((candidate) => bearer === `Bearer access:${candidate.refreshToken}`);
      if (account === undefined) {
        return json({ error: "unauthorized" }, 401);
      }
      if (url.pathname === "/calendar/v3/users/me/calendarList") {
        if (++listed > calendarLists) {
          return json({ error: "backend error" }, 500);
        }
        return page(
          account.calendars.map((calendar) => ({ ...calendar, events: undefined })),
          url,
        );
      }
      const instances = url.pathname.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events\/([^/]+)\/instances$/);
      if (instances) {
        const target = account.calendars.find((c) => c.id === decodeURIComponent(instances[1]));
        const seriesId = decodeURIComponent(instances[2]);
        return page((target?.events ?? []).filter((event) => event.recurringEventId === seriesId), url);
      }
      const one = url.pathname.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events\/([^/]+)$/);
      if (one && (init.method ?? "GET") === "GET") {
        const target = account.calendars.find((c) => c.id === decodeURIComponent(one[1]));
        const stored = (target?.events ?? []).find((event) => event.id === decodeURIComponent(one[2]));
        return stored ? json(stored) : json({ error: "gone" }, 410);
      }
      if (one) {
        const target = account.calendars.find((c) => c.id === decodeURIComponent(one[1]));
        const mayWrite = (account.scope ?? READONLY_SCOPE).split(" ").includes(WRITE_SCOPE);
        if (!target || down.has(target.id)) {
          return json({ error: "not found" }, 404);
        }
        if (!mayWrite || (target.accessRole !== "owner" && target.accessRole !== "writer")) {
          return json({ error: "forbidden" }, 403);
        }
        if (refusing.has(target.id)) {
          return json({ error: "backend error" }, 500);
        }
        const stored = (target.events ?? []).find((event) => event.id === decodeURIComponent(one[2]));
        if (!stored) {
          return json({ error: "gone" }, 410);
        }
        if (init.method === "DELETE") {
          target.events = (target.events ?? []).filter(
            (event) => event !== stored && event.recurringEventId !== stored.id,
          );
          return new Response(null, { status: 204 });
        }
        Object.assign(stored, payload);
        const changes = payload as Stored;
        if (Array.isArray(changes.recurrence) && changes.recurrence.length === 0) {
          delete stored.recurrence;
        }
        if (stored.recurrence !== undefined || changes.recurrence !== undefined) {
          target.events = regenerate((target.events ?? []) as Stored[], stored as Stored);
        }
        return json(stored);
      }
      const match = url.pathname.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events$/);
      const calendar = match && account.calendars.find((c) => c.id === decodeURIComponent(match[1]));
      if (!calendar || down.has(calendar.id)) {
        return json({ error: "not found" }, 404);
      }
      if (init.method === "POST") {
        const mayWrite = (account.scope ?? READONLY_SCOPE).split(" ").includes(WRITE_SCOPE);
        if (!mayWrite || (calendar.accessRole !== "owner" && calendar.accessRole !== "writer")) {
          return json({ error: "forbidden" }, 403);
        }
        if (refusing.has(calendar.id)) {
          return json({ error: "backend error" }, 500);
        }
        const event = { id: `google-${++created}`, status: "confirmed", organizer: { self: true }, ...(payload as object) };
        (calendar.events ??= []).push(event);
        if ((event as Stored).recurrence !== undefined) {
          calendar.events = regenerate(calendar.events as Stored[], event as Stored);
        }
        return json(event);
      }
      // Google lists occurrences, or repeating Events themselves, never both.
      const single = url.searchParams.get("singleEvents") !== "false";
      return page(
        (calendar.events ?? []).filter((event) =>
          single ? event.recurrence === undefined : event.recurringEventId === undefined,
        ),
        url,
      );
    }),
  );

  return { accounts, requests, down, refusing };
}
