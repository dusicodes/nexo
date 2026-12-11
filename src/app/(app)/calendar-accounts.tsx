"use client";

import type { AccountCalendar } from "@/calendars/calendars";
import type { ConnectOutcome } from "@/calendar/connect-outcome";

/**
 * Calendar accounts in the Calendar list (issue #44): the connected Google
 * accounts, each with Disconnect, and the way to connect another. Their
 * Calendars are switched and coloured by their chips, like every Calendar.
 */

const CONNECT_URL = "/api/calendar-accounts/google/connect";

export const OUTCOME: Record<ConnectOutcome, string> = {
  connected: "Connected. Its calendars are in the list above.",
  denied: "Nothing was connected.",
  "not-allowed": "nexo needs permission to see your calendars. Connect again and tick that box.",
  failed: "Couldn't connect that account. Try again in a moment.",
};

const quietButton =
  "font-serif text-sm text-muted-foreground italic transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** One entry per account, from its Calendars. */
function accountsOf(calendars: AccountCalendar[]): AccountCalendar[] {
  return [...new Map(calendars.map((calendar) => [calendar.accountId, calendar])).values()];
}

export function CalendarAccounts({
  calendars,
  onDisconnect,
}: {
  calendars: AccountCalendar[];
  onDisconnect: (accountId: string) => void;
}) {
  return (
    <section aria-label="Google accounts" className="mt-4 flex max-w-[640px] flex-col gap-3">
      {accountsOf(calendars).map(({ accountId, account, reconnect }) => (
        <div key={accountId} className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="min-w-0 flex-1 truncate text-sm">{account}</span>
          {reconnect && (
            <a href={CONNECT_URL} className="font-serif text-sm text-link italic hover:text-link-hover">
              Connect again
            </a>
          )}
          <button type="button" className={quietButton} onClick={() => onDisconnect(accountId)}>
            Disconnect
          </button>
        </div>
      ))}
      <p className="font-serif text-sm italic">
        <a href={CONNECT_URL} className="text-link hover:text-link-hover">
          Connect a Google account
        </a>
        <span className="text-faint"> — nexo only reads its calendars.</span>
      </p>
    </section>
  );
}
