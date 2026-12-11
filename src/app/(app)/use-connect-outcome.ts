"use client";

import { useEffect, useSyncExternalStore } from "react";
import { isConnectOutcome, type ConnectOutcome } from "@/calendar/connect-outcome";

// Read once per page load: Google's answer comes back as a full navigation.
let arrived: ConnectOutcome | null | undefined;

function read(): ConnectOutcome | null {
  if (arrived === undefined) {
    const said = new URLSearchParams(window.location.search).get("calendar-account");
    arrived = isConnectOutcome(said) ? said : null;
  }
  return arrived;
}

const never = () => () => undefined;

/**
 * How connecting a Google account just went, or null when the page was not
 * opened by it. The address is tidied, so a reload does not say it again.
 */
export function useConnectOutcome(): ConnectOutcome | null {
  const outcome = useSyncExternalStore(never, read, () => null);
  useEffect(() => {
    if (outcome !== null && window.location.search !== "") {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [outcome]);
  return outcome;
}
