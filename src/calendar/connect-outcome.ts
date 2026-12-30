/**
 * How connecting a Calendar account went, as the callback route tells the page
 * in `?calendar-account=`. Free of the database so the browser can import it.
 */
export const CONNECT_OUTCOMES = ["connected", "connected-read-only", "denied", "not-allowed", "failed"] as const;

export type ConnectOutcome = (typeof CONNECT_OUTCOMES)[number];

export function isConnectOutcome(value: unknown): value is ConnectOutcome {
  return CONNECT_OUTCOMES.includes(value as ConnectOutcome);
}
