/** The key pressed, as a keyboard event gives it. */
export type Pressed = { key: string; shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean };

/**
 * What a key does to a Suggested title on offer (issue #64): Tab takes it,
 * in the title or the body and in any Vim mode, and Escape leaves the Note
 * untitled. In the body Escape does that only while Vim motions are off,
 * since with them on it goes from Insert to Normal (issue #70). Null for a
 * key that is not for the suggestion.
 */
export function suggestionKey(pressed: Pressed, where: "title" | "body", vim: boolean): "accept" | "dismiss" | null {
  if (pressed.shiftKey || pressed.altKey || pressed.metaKey || pressed.ctrlKey) {
    return null;
  }
  if (pressed.key === "Tab") {
    return "accept";
  }
  if (pressed.key === "Escape" && (where === "title" || !vim)) {
    return "dismiss";
  }
  return null;
}
