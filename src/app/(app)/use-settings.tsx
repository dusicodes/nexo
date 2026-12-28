"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { DEFAULT_WEEK_START } from "@/calendar/days";
import { showTheme, shownTheme, type Theme } from "@/lib/theme";
import type { SettingChange, Settings } from "@/settings/settings";
import { SettingsSheet } from "./settings-sheet";
import { changeSetting, loadSettings } from "./settings-actions";

/** The Settings as the page uses them: light or dark is always known here. */
export type ShownSettings = Settings & { theme: Theme };

type SettingName = SettingChange["name"];

type SettingsContextValue = {
  /** Null until loaded, so nothing that follows a Setting draws with a wrong one first. */
  settings: ShownSettings | null;
  /** The signed-in email; null until loaded. */
  email: string | null;
  /** A quiet note per Setting whose last change didn't save. */
  notes: Partial<Record<SettingName, string>>;
  change: (change: SettingChange) => void;
  openSheet: () => void;
};

const SettingsContext = createContext<SettingsContextValue | null>(null);

const DID_NOT_SAVE = "That didn't save, so it's back as it was.";

/**
 * Loads the Settings once (issue #67) and holds them for every feature on the
 * page, with the Settings sheet they are changed in. Each change shows at once
 * and is then saved; a failed save puts the Setting back as it was saved, with
 * a note. Light or dark is also the browser's own copy (src/lib/theme.ts): the
 * page painted with that copy, so once the account's choice arrives the copy
 * follows it, and with no choice saved yet the copy becomes the account's.
 */
export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<ShownSettings | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [notes, setNotes] = useState<SettingsContextValue["notes"]>({});
  const [open, setOpen] = useState(false);
  // What the account holds, to go back to when a save fails.
  const saved = useRef<ShownSettings | null>(null);
  // Saves run one after another, so the last change is the one kept.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // The latest change per Setting: only a failure of that one puts it back.
  const latest = useRef<Partial<Record<SettingName, number>>>({});

  useEffect(() => {
    let current = true;
    const fallback = (): ShownSettings => ({ theme: shownTheme(), weekStart: DEFAULT_WEEK_START });
    loadSettings().then(
      (loaded) => {
        if (!current) {
          return;
        }
        const shown: ShownSettings = { ...loaded.settings, theme: loaded.settings.theme ?? shownTheme() };
        if (loaded.settings.theme === null) {
          // Starting value: the choice already in this browser becomes the account's.
          queue.current = queue.current.then(() =>
            changeSetting({ name: "theme", value: shown.theme }).catch(() => {}),
          );
        }
        saved.current = shown;
        setSettings(shown);
        setEmail(loaded.email);
      },
      () => {
        // Unreadable Settings still leave nexo usable with the starting values.
        if (current) {
          saved.current = fallback();
          setSettings(saved.current);
        }
      },
    );
    return () => {
      current = false;
    };
  }, []);

  // The page shows the light or dark Setting, and this browser's copy follows it.
  const theme = settings?.theme;
  useEffect(() => {
    if (theme !== undefined && theme !== shownTheme()) {
      showTheme(theme);
    }
  }, [theme]);

  const change = (change: SettingChange) => {
    if (settings === null) {
      return;
    }
    const id = (latest.current[change.name] ?? 0) + 1;
    latest.current[change.name] = id;
    setNotes((shown) => ({ ...shown, [change.name]: undefined }));
    setSettings({ ...settings, [change.name]: change.value });
    queue.current = queue.current.then(
      () =>
        changeSetting(change).then(
          () => {
            saved.current = { ...saved.current!, [change.name]: change.value };
          },
          () => {
            if (latest.current[change.name] !== id) {
              return; // A later change of the same Setting decides what it shows.
            }
            setSettings((shown) => ({ ...shown!, [change.name]: saved.current![change.name] }));
            setNotes((shown) => ({ ...shown, [change.name]: DID_NOT_SAVE }));
          },
        ),
    );
  };

  const openSheet = useCallback(() => setOpen(true), []);

  // ⌘, / Ctrl+, opens and closes the sheet; the header button always works too.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === ",") {
        event.preventDefault();
        setOpen((isOpen) => !isOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const value = { settings, email, notes, change, openSheet };

  return (
    <SettingsContext value={value}>
      {children}
      <SettingsSheet open={open} onClose={() => setOpen(false)} />
    </SettingsContext>
  );
}

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (value === null) {
    throw new Error("useSettings needs a SettingsProvider above it.");
  }
  return value;
}
