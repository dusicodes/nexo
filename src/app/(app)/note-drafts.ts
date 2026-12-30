"use client";

import { useSyncExternalStore } from "react";
import { Drafts, type SaveState } from "@/notes/drafts";
import type { NoteChanges } from "@/notes/notes";
import { saveNote, type SavedNote } from "./notes-actions";

/**
 * The page's one set of unsaved Note text, titles included. It outlives the Notes Focus, so
 * text that could not be saved yet is still there, and still being retried,
 * after the owner looks at Today and comes back.
 */
export const noteDrafts = new Drafts(
  async (id, changes) => {
    const saved = await saveNote(id, changes);
    for (const listener of savedListeners) {
      listener(id, saved, changes);
    }
  },
  { pause: 600, retry: 5000 },
);

type SavedListener = (id: string, saved: SavedNote, changes: NoteChanges) => void;

const savedListeners = new Set<SavedListener>();

/** Calls `listener` after each save with what it came to; returns how to stop. */
export function onNoteSaved(listener: SavedListener): () => void {
  savedListeners.add(listener);
  return () => {
    savedListeners.delete(listener);
  };
}

if (typeof window !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      noteDrafts.settleAll();
    }
  });
  // Closing the window is the one way to lose unsaved text, so the browser asks first.
  window.addEventListener("beforeunload", (event) => {
    if (noteDrafts.anyUnsaved()) {
      noteDrafts.settleAll();
      event.preventDefault();
    }
  });
}

const subscribe = (listener: () => void) => noteDrafts.subscribe(listener);

/** Whether what was typed in this Note is stored yet. */
export function useSaveState(id: string): SaveState {
  return useSyncExternalStore(
    subscribe,
    () => noteDrafts.state(id),
    () => "saved",
  );
}
