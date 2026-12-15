import { runWithEndpointContext } from "@better-auth/core/context";
import { makeSignature } from "better-auth/crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthTestDatabase } from "@/test/auth-test-database";
import { fakeGoogle, FULL_SCOPE, READONLY_SCOPE } from "@/test/fake-google";

/**
 * Connecting a Calendar account over HTTP: the real route modules and a real
 * session against in-memory PGlite, with a fake Google.
 */

const BASE = "http://localhost:3000";
const CALLBACK = `${BASE}/api/calendar-accounts/google/callback`;

describe("connecting a Calendar account", () => {
  let connect: typeof import("./connect/route");
  let callback: typeof import("./callback/route");
  let calendars: typeof import("@/calendars/calendars");
  let session: string;
  let google: ReturnType<typeof fakeGoogle>;

  useAuthTestDatabase({ baseURL: BASE });

  const signIn = async () => {
    const { auth } = await import("@/lib/auth");
    const ctx = await auth.$context;
    const user =
      (await ctx.internalAdapter.findUserByEmail("owner@example.com"))?.user ??
      (await runWithEndpointContext(
        { context: ctx } as unknown as Parameters<typeof runWithEndpointContext>[0],
        () =>
          ctx.internalAdapter.createUser(
            { email: "owner@example.com", name: "Owner", emailVerified: true },
            { method: "oauth", oauth: { providerId: "google" } },
          ),
      ));
    const created = await ctx.internalAdapter.createSession(user.id);
    const signed = `${created.token}.${await makeSignature(created.token, ctx.secret)}`;
    return `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(signed)}`;
  };

  beforeAll(async () => {
    connect = await import("./connect/route");
    callback = await import("./callback/route");
    calendars = await import("@/calendars/calendars");
  });

  beforeEach(async () => {
    session = await signIn();
    google = fakeGoogle([
      {
        code: "school-code",
        refreshToken: "school-refresh",
        scope: FULL_SCOPE,
        // Not on the sign-in allowlist: connecting is separate from signing in.
        calendars: [{ id: "me@school.test", summary: "me@school.test", primary: true }],
      },
    ]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const get = (url: string, cookie: string) => new NextRequest(url, { headers: cookie ? { cookie } : {} });

  /** Starts connecting; returns the consent screen's URL and the cookies the browser then holds. */
  const start = async () => {
    const response = await connect.GET(get(`${BASE}/api/calendar-accounts/google/connect`, session));
    const set = response.cookies.getAll().map(({ name, value }) => `${name}=${encodeURIComponent(value)}`);
    return { consent: new URL(response.headers.get("location")!), cookie: [session, ...set].join("; ") };
  };

  const outcome = (response: Response) => response.headers.get("location");
  const accounts = async () => (await calendars.list()).filter((calendar) => calendar.kind === "account");

  it("asks Google to read and write Events, in access that lasts beyond today", async () => {
    const { consent } = await start();

    expect(consent.origin + consent.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(consent.searchParams)).toMatchObject({
      scope: FULL_SCOPE,
      access_type: "offline",
      redirect_uri: CALLBACK,
      response_type: "code",
    });
    expect(consent.searchParams.get("state")).toBeTruthy();
  });

  it("connects an account Google sends back, and returns to nexo", async () => {
    const { consent, cookie } = await start();

    const response = await callback.GET(
      get(`${CALLBACK}?code=school-code&state=${consent.searchParams.get("state")}`, cookie),
    );

    expect(outcome(response)).toBe(`${BASE}/?calendar-account=connected`);
    expect((await accounts()).map((calendar) => calendar.account)).toEqual(["me@school.test"]);
  });

  it("says when the account connected read-only, because the owner left writing unticked", async () => {
    google.accounts[0].scope = READONLY_SCOPE;
    const { consent, cookie } = await start();

    const response = await callback.GET(
      get(`${CALLBACK}?code=school-code&state=${consent.searchParams.get("state")}`, cookie),
    );

    expect(outcome(response)).toBe(`${BASE}/?calendar-account=connected-read-only`);
    expect((await accounts()).map((calendar) => calendar.account)).toEqual(["me@school.test"]);
  });

  it("says when the owner declined, or Google gave no account", async () => {
    const declined = await start();
    const broken = await start();

    expect(
      outcome(
        await callback.GET(
          get(`${CALLBACK}?error=access_denied&state=${declined.consent.searchParams.get("state")}`, declined.cookie),
        ),
      ),
    ).toBe(`${BASE}/?calendar-account=denied`);
    expect(
      outcome(
        await callback.GET(get(`${CALLBACK}?code=bad&state=${broken.consent.searchParams.get("state")}`, broken.cookie)),
      ),
    ).toBe(`${BASE}/?calendar-account=failed`);
  });

  it("refuses an answer it did not ask for, or one from another session", async () => {
    const before = (await accounts()).length;
    const mine = await start();
    const state = mine.consent.searchParams.get("state");

    const forged = await callback.GET(get(`${CALLBACK}?code=school-code&state=forged`, mine.cookie));
    const noCookie = await callback.GET(get(`${CALLBACK}?code=school-code&state=${state}`, session));
    const otherSession = await signIn();
    const moved = await callback.GET(
      get(`${CALLBACK}?code=school-code&state=${state}`, mine.cookie.replace(session, otherSession)),
    );

    for (const response of [forged, noCookie, moved]) {
      expect(outcome(response)).toBe(`${BASE}/?calendar-account=failed`);
    }
    expect(await accounts()).toHaveLength(before);
  });

  it("sends a signed-out visitor to sign in, connecting nothing", async () => {
    const starting = await connect.GET(get(`${BASE}/api/calendar-accounts/google/connect`, ""));
    const answering = await callback.GET(get(`${CALLBACK}?code=school-code&state=x`, ""));

    expect(outcome(starting)).toBe(`${BASE}/login`);
    expect(outcome(answering)).toBe(`${BASE}/login`);
  });
});
