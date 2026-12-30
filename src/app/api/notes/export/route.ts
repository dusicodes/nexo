import { strToU8, zipSync, type Zippable } from "fflate";
import type { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { exportFiles } from "@/notes/export-names";
import * as notes from "@/notes/notes";

/**
 * "Export all as .md" (issue #62, ADR-0004): one zip of every Note, a `.md`
 * file each holding the body exactly as stored, in a folder per Notebook.
 * It is under /api, which the proxy leaves open, so it checks the session.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const session = await auth.api.getSession({ headers: request.headers });
  if (session === null) {
    return new Response("Not signed in.", { status: 401 });
  }
  const files: Zippable = {};
  for (const file of exportFiles(await notes.everyNote())) {
    files[file.path] = [strToU8(file.body), { mtime: file.editedAt }];
  }
  return new Response(zipSync(files), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": 'attachment; filename="nexo-notes.zip"',
      "Cache-Control": "no-store",
    },
  });
}
