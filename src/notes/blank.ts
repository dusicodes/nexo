/**
 * Whether nothing is left in a Note: no title and no body. An Entry's title
 * is only its day, so an Entry is blank without a body. Such a Note is thrown away.
 */
export function isBlank({
  title,
  body,
  day = null,
}: {
  title: string;
  body: string;
  day?: string | null;
}): boolean {
  return (title === "" || day !== null) && body.trim() === "";
}
