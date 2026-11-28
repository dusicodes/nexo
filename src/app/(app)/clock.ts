"use client";

import { useSyncExternalStore } from "react";
import { toLocalDate, type LocalDate } from "@/tasks/local-date";

/**
 * The browser's clock, shared by Today and the Calendar. The browser owns
 * "today" (D11): it works out the local day itself, so these hooks return
 * null on the server and render only once mounted.
 */

// Rechecks the clock every half minute, and whenever the tab comes back into
// view (background tabs throttle timers), so the page follows midnight.
function subscribeToClock(onChange: () => void) {
  const timer = window.setInterval(onChange, 30_000);
  document.addEventListener("visibilitychange", onChange);
  window.addEventListener("focus", onChange);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onChange);
    window.removeEventListener("focus", onChange);
  };
}

export const currentLocalDate = () => toLocalDate(new Date());

const currentMinuteOfDay = () => {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
};

/** Today's local day; null until mounted. */
export function useLocalDate(): LocalDate | null {
  return useSyncExternalStore(subscribeToClock, currentLocalDate, () => null);
}

/** Minutes since local midnight, to within half a minute; null until mounted. */
export function useMinuteOfDay(): number | null {
  return useSyncExternalStore(subscribeToClock, currentMinuteOfDay, () => null);
}
