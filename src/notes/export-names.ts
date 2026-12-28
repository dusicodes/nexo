/**
 * Where each Note goes in an export (issue #62): one `.md` file per Note,
 * named by its title, inside a folder named after its Notebook. Pure, so the
 * naming rules are tested without a database or a zip.
 */

export type ExportedNote = {
  title: string;
  body: string;
  /** The Notebook's name, or null for a Note in no Notebook. */
  notebook: string | null;
  editedAt: Date;
};

export type ExportFile = { path: string; body: string; editedAt: Date };

/** What no file name may hold on Windows, macOS or Linux, control characters included. */
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

/** Names Windows keeps for devices, with or without an extension. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Room for a number and `.md` within the 255 bytes most file systems allow. */
const MAX_BYTES = 200;

/**
 * The files of an export, in the order given. Untitled Notes are numbered
 * "Untitled 1", "Untitled 2" and so on, and a name taken in its folder, even
 * by case alone, gets a number, so no Note is lost.
 */
export function exportFiles(notes: readonly ExportedNote[]): ExportFile[] {
  const folders = new Map<string, string>();
  const takenFolders = new Set<string>();
  const takenFiles = new Map<string, Set<string>>();
  let untitled = 0;

  return notes.map((note) => {
    let folder = "";
    if (note.notebook !== null) {
      folder =
        folders.get(note.notebook) ??
        unique(safeName(note.notebook) || "Notebook", takenFolders);
      folders.set(note.notebook, folder);
    }
    const name = safeName(note.title) || `Untitled ${++untitled}`;
    const taken = takenFiles.get(folder) ?? new Set<string>();
    takenFiles.set(folder, taken);
    const file = `${unique(name, taken)}.md`;
    return {
      path: folder === "" ? file : `${folder}/${file}`,
      body: note.body,
      editedAt: note.editedAt,
    };
  });
}

/** `name`, or `name 2`, `name 3` and on, whichever `taken` doesn't hold ignoring case; then takes it. */
function unique(name: string, taken: Set<string>): string {
  let candidate = name;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) {
    candidate = `${name} ${n}`;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

/**
 * `text` as a file or folder name: forbidden characters become "-", a
 * leading dot (a hidden file) and trailing dots and spaces (dropped by
 * Windows) go, and a long name is cut. Empty when nothing is left.
 */
export function safeName(text: string): string {
  let name = text
    .normalize("NFC")
    .replace(FORBIDDEN, "-")
    .trim()
    .replace(/^\.+/, "")
    .replace(/[. ]+$/, "");
  name = cut(name).replace(/[. ]+$/, "");
  return RESERVED.test(name) ? `${name}-` : name;
}

function cut(name: string): string {
  const encoder = new TextEncoder();
  let bytes = 0;
  let kept = "";
  for (const character of name) {
    bytes += encoder.encode(character).length;
    if (bytes > MAX_BYTES) {
      break;
    }
    kept += character;
  }
  return kept;
}
