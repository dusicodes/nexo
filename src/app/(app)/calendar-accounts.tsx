"use client";

import { useState } from "react";
import { cn } from "cn";
import type { AccountCalendar } from "@/calendars/calendars";
import type { ConnectOutcome } from "@/calendar/connect-outcome";
import { Swatches } from "./swatches";
import type { useCalendars } from "./use-calendars";

/**
 * Calendar accounts in the Calendar list (issue #44): one chip per Google
 * account, whose name switches the whole account on or off, and a menu with
 * its Calendars' own switches and colours, and Disconnect.
 */

export const CONNECT_URL = "/api/calendar-accounts/google/connect";

export const OUTCOME: Record<ConnectOutcome, string> = {
  connected: "Connected.",
  "connected-read-only":
    "Connected, but read-only: nexo can't add Events to it. Connect it again and tick the box to allow writing.",
  denied: "Nothing was connected.",
  "not-allowed": "nexo needs permission to see your calendars. Connect again and tick that box.",
  failed: "Couldn't connect that account. Try again in a moment.",
};

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** A ring that fills when what it stands for is on. */
function Dot({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn("block size-2 rounded-full border-[1.5px] border-(--calendar)", on && "bg-(--calendar)")}
    />
  );
}

/** One account's chip; `calendars` are its own, at least one. */
export function AccountChip({
  calendars,
  actions,
  open,
  onToggleMenu,
  menuRef,
}: {
  calendars: AccountCalendar[];
  actions: ReturnType<typeof useCalendars>;
  open: boolean;
  onToggleMenu: () => void;
  menuRef: React.Ref<HTMLDivElement> | undefined;
}) {
  /** The Calendar whose colour swatches are open in the menu. */
  const [colouring, setColouring] = useState<string | null>(null);
  const { accountId, account, accountShown, reconnect, canWrite } = calendars[0];
  const colours = [...new Set(calendars.map((calendar) => calendar.colour))].slice(0, 3);
  return (
    // Not positioned on a phone, so the menu hangs from the list and stays on screen.
    <div ref={menuRef} className="inline-flex max-w-full items-center sm:relative">
      <button
        type="button"
        aria-pressed={accountShown}
        title={accountShown ? `Hide ${account}` : `Show ${account}`}
        className={cn(
          "inline-flex min-w-0 items-center gap-[7px] rounded-full py-1 pr-1 pl-1.5 text-[12.5px] transition-colors",
          focusRing,
          accountShown ? "text-foreground" : "text-faint",
        )}
        onClick={() => actions.setAccountShown(accountId, !accountShown)}
      >
        <span aria-hidden="true" className="flex shrink-0 -space-x-0.5">
          {colours.map((colour) => (
            <span key={colour} data-calendar-colour={colour}>
              <Dot on={accountShown} />
            </span>
          ))}
        </span>
        <span className="truncate">{account}</span>
        <span className="font-serif text-xs text-faint italic">Google</span>
      </button>
      <button
        type="button"
        aria-label={`Calendars of ${account}`}
        aria-expanded={open}
        className={cn("rounded-full px-1.5 py-1 text-[11px] text-muted-foreground hover:text-foreground", focusRing)}
        onClick={onToggleMenu}
      >
        ▾
      </button>
      {open && (
        <div
          role="group"
          aria-label={`Calendars of ${account}`}
          className="absolute top-full left-0 z-30 mt-1 flex w-[280px] max-w-full flex-col rounded-2xl border border-border bg-background p-2 shadow-[0_10px_26px_var(--panel-shadow)] sm:max-w-[280px]"
        >
          <div className="flex max-h-[min(360px,50vh)] flex-col gap-0.5 overflow-y-auto">
            {calendars.map((calendar) => (
              <div key={calendar.id} data-calendar-colour={calendar.colour}>
                <div className="flex items-center">
                  <button
                    type="button"
                    aria-label={`Colour of ${calendar.name}`}
                    aria-expanded={colouring === calendar.id}
                    title="Change colour"
                    className={cn("shrink-0 rounded-full p-1.5", focusRing)}
                    onClick={() => setColouring((shown) => (shown === calendar.id ? null : calendar.id))}
                  >
                    <Dot on={calendar.shown} />
                  </button>
                  <button
                    type="button"
                    aria-pressed={calendar.shown}
                    className={cn(
                      "min-w-0 flex-1 truncate rounded-lg py-1 pr-1 text-left text-[12.5px]",
                      focusRing,
                      calendar.shown && accountShown ? "text-foreground" : "text-faint",
                    )}
                    onClick={() => actions.setShown(calendar.id, !calendar.shown)}
                  >
                    {calendar.name}
                  </button>
                </div>
                {colouring === calendar.id && (
                  <div className="py-1.5 pl-7">
                    <Swatches
                      label={`Colour of ${calendar.name}`}
                      chosen={calendar.colour}
                      onChoose={(colour) => {
                        actions.recolour(calendar.id, colour);
                        setColouring(null);
                      }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 border-t border-border px-1.5 pt-2 pb-0.5 font-serif text-sm italic">
            {reconnect && (
              <a href={CONNECT_URL} className="text-link hover:text-link-hover">
                Connect again
              </a>
            )}
            {!reconnect && !canWrite && (
              <a href={CONNECT_URL} className="text-link hover:text-link-hover">
                Reconnect to allow writing
              </a>
            )}
            <button
              type="button"
              className={cn("text-muted-foreground italic transition-colors hover:text-foreground", focusRing)}
              onClick={() => actions.disconnect(accountId)}
            >
              Disconnect
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
