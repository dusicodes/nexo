import { headers } from "next/headers";
import { auth } from "@/lib/auth";

/**
 * Throws unless the request has a signed-in session, and returns it. Every Server Function
 * calls it first: Next.js documents that Server Functions are reachable by a
 * direct POST, so they must not rely on the proxy's page gate alone.
 */
export async function requireSession() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session === null) {
    throw new Error("Not signed in.");
  }
  return session;
}
