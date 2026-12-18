/** Whether nothing is left in a Note: no title and no body. Such a Note is thrown away. */
export function isBlank({ title, body }: { title: string; body: string }): boolean {
  return title === "" && body.trim() === "";
}
