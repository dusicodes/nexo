/** A time zone sent by the browser, or an error when it is not an IANA zone. Shared by the Server Functions. */
export function checkZone(zone: unknown): string {
  if (typeof zone !== "string") {
    throw new Error("A time zone must be text.");
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
  } catch {
    throw new Error(`Not a time zone: ${zone}`);
  }
  return zone;
}
