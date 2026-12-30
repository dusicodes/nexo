import { runWithEndpointContext } from "@better-auth/core/context";
import { makeSignature } from "better-auth/crypto";
import { strFromU8, unzipSync } from "fflate";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { useAuthTestDatabase } from "@/test/auth-test-database";

/**
 * Exporting every Note over HTTP: the real route and a real session against
 * in-memory PGlite with the migrations applied.
 */

const EXPORT = "http://localhost:3000/api/notes/export";

describe("exporting Notes", () => {
  let route: typeof import("./route");
  let notes: typeof import("@/notes/notes");
  let notebooks: typeof import("@/notes/notebooks");

  useAuthTestDatabase();

  const signIn = async () => {
    const { auth } = await import("@/lib/auth");
    const ctx = await auth.$context;
    const user = await runWithEndpointContext(
      { context: ctx } as unknown as Parameters<typeof runWithEndpointContext>[0],
      () =>
        ctx.internalAdapter.createUser(
          { email: "owner@example.com", name: "Owner", emailVerified: true },
          { method: "oauth", oauth: { providerId: "google" } },
        ),
    );
    const created = await ctx.internalAdapter.createSession(user.id);
    const signed = `${created.token}.${await makeSignature(created.token, ctx.secret)}`;
    return `${ctx.authCookies.sessionToken.name}=${encodeURIComponent(signed)}`;
  };

  beforeAll(async () => {
    route = await import("./route");
    notes = await import("@/notes/notes");
    notebooks = await import("@/notes/notebooks");
  });

  it("refuses anyone not signed in", async () => {
    const response = await route.GET(new NextRequest(EXPORT));
    expect(response.status).toBe(401);
  });

  it("downloads every Note as a .md file, in a folder per Notebook", async () => {
    const uni = await notebooks.make("Uni");
    const raft = crypto.randomUUID();
    await notes.write(raft, { title: "Raft", body: "# Raft\n\nSee [[Paxos]].\n" });
    await notebooks.moveNote(raft, uni.id);
    await notes.write(crypto.randomUUID(), { body: "a quick thought" });
    // A blank Note is never stored, so it isn't exported either.
    await notes.write(crypto.randomUUID(), { body: "  " });

    const response = await route.GET(new NextRequest(EXPORT, { headers: { cookie: await signIn() } }));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="nexo-notes.zip"',
    );
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
    expect(Object.fromEntries(Object.entries(files).map(([path, data]) => [path, strFromU8(data)])))
      .toEqual({
        "Uni/Raft.md": "# Raft\n\nSee [[Paxos]].\n",
        "Untitled 1.md": "a quick thought",
      });
  });
});
