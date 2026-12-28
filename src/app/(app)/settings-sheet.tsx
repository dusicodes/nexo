"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { cn } from "cn";
import type { WeekStart } from "@/calendar/days";
import { authClient } from "@/lib/auth-client";
import type { Theme } from "@/lib/theme";
import { useSettings } from "./use-settings";

const THEMES: { value: Theme; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
];

const WEEK_STARTS: { value: WeekStart; label: string }[] = [
  { value: "monday", label: "Monday" },
  { value: "sunday", label: "Sunday" },
];

const isApple = () => /Mac|iPhone|iPad/.test(navigator.platform);

/** The keys that open the sheet, as this computer names them, for the keyboard hints. */
export function useSettingsKeys(): string {
  return useSyncExternalStore(
    () => () => {},
    () => (isApple() ? "⌘," : "Ctrl+,"),
    () => "⌘,",
  );
}

/** The quiet "Settings" in the header, in Sign out's old place. */
export function SettingsButton() {
  const { openSheet } = useSettings();
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className="min-h-11 px-2 text-[13px] text-muted-foreground transition-colors hover:text-foreground focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={openSheet}
    >
      Settings
    </button>
  );
}

/**
 * The Settings sheet (GLOSSARY.md, issue #67): about 320px on the left, the
 * whole screen at phone width, never the Focus or a Panel. nexo stays undimmed
 * behind it, so a change shows in its true colours, but a modal <dialog> keeps
 * it out of use: the first click outside only closes the sheet. The dialog
 * also moves focus in on opening, and back where it was on closing.
 */
export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const { settings, email, notes, change } = useSettings();

  useEffect(() => {
    const element = dialog.current;
    if (element === null) {
      return;
    }
    if (open && !element.open) {
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="settings-title"
      // Esc closes the dialog itself; keep the page's state in step.
      onClose={onClose}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const outside =
          event.clientX < box.left ||
          event.clientX > box.right ||
          event.clientY < box.top ||
          event.clientY > box.bottom;
        if (event.target === event.currentTarget && outside) {
          onClose();
        }
      }}
      className="fixed inset-y-3 left-3 m-0 h-auto max-h-none w-[320px] max-w-none flex-col overflow-y-auto rounded-[18px] bg-popover px-6 pt-[22px] pb-6 text-popover-foreground shadow-[0_14px_44px_var(--panel-shadow)] backdrop:bg-transparent open:flex open:animate-in open:fade-in open:slide-in-from-left-6 open:duration-200 motion-reduce:open:animate-none max-sm:inset-0 max-sm:w-full max-sm:rounded-none"
    >
      <div className="flex items-center justify-between">
        <h2 id="settings-title" tabIndex={-1} autoFocus className="font-serif text-2xl italic outline-none">
          Settings
        </h2>
        <button
          type="button"
          aria-label="Close settings"
          className="-mr-3 size-11 text-[22px] text-muted-foreground transition-colors hover:text-foreground focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <fieldset className="mt-7">
        <legend className="mb-3 font-serif text-[17px] text-muted-foreground italic">Appearance</legend>
        <div className="grid grid-cols-2 gap-3.5">
          {THEMES.map(({ value, label }) => (
            <label key={value} className="cursor-pointer">
              <input
                type="radio"
                name="theme"
                value={value}
                checked={settings?.theme === value}
                disabled={settings === null}
                onChange={() => change({ name: "theme", value })}
                className="peer sr-only"
              />
              <span className="block rounded-xl peer-checked:outline-2 peer-checked:outline-offset-3 peer-checked:outline-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-4 peer-focus-visible:ring-offset-popover">
                <PagePicture theme={value} />
              </span>
              <span className="mt-2 block text-sm text-muted-foreground peer-checked:text-foreground">
                {label}
              </span>
            </label>
          ))}
        </div>
        <Note text={notes.theme} />
      </fieldset>

      <fieldset className="mt-7">
        <legend className="mb-3 font-serif text-[17px] text-muted-foreground italic">Calendar</legend>
        <div className="flex items-center justify-between gap-3">
          <span id="week-start-label">Week starts on</span>
          <div role="radiogroup" aria-labelledby="week-start-label" className="flex gap-4">
            {WEEK_STARTS.map(({ value, label }) => (
              <label key={value} className="cursor-pointer">
                <input
                  type="radio"
                  name="week-start"
                  value={value}
                  checked={settings?.weekStart === value}
                  disabled={settings === null}
                  onChange={() => change({ name: "weekStart", value })}
                  className="peer sr-only"
                />
                <span className="block border-b-[1.5px] border-transparent pt-2.5 pb-1.5 text-muted-foreground peer-checked:border-foreground peer-checked:text-foreground peer-focus-visible:underline peer-focus-visible:underline-offset-4">
                  {label}
                </span>
              </label>
            ))}
          </div>
        </div>
        <Note text={notes.weekStart} />
      </fieldset>

      <section className="mt-7">
        <h3 className="mb-3 font-serif text-[17px] text-muted-foreground italic">Account</h3>
        <p className="[overflow-wrap:anywhere]">{email}</p>
        <button
          type="button"
          className="min-h-11 text-sm text-link transition-colors hover:text-link-hover focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={async () => {
            await authClient.signOut();
            router.replace("/login");
          }}
        >
          Sign out
        </button>
      </section>
    </dialog>
  );
}

/**
 * A small page in one palette: the `dark` or `light` class sets that
 * palette's tokens for the picture alone, whichever theme the page shows.
 */
function PagePicture({ theme }: { theme: Theme }) {
  return (
    <span
      aria-hidden="true"
      className={cn(theme, "block h-[84px] rounded-xl bg-background p-3.5 ring-1 ring-border")}
    >
      {["70%", "50%", "60%"].map((width) => (
        <span key={width} className="mb-2 flex items-center gap-[7px]">
          <span className="size-[9px] shrink-0 rounded-full border-[1.25px] border-mark" />
          <span className="h-[3px] rounded-sm bg-foreground" style={{ width }} />
        </span>
      ))}
    </span>
  );
}

function Note({ text }: { text: string | undefined }) {
  return (
    <p role="status" className="mt-2.5 font-serif text-[15px] text-destructive italic empty:hidden">
      {text}
    </p>
  );
}
