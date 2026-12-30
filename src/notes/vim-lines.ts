import type { Node } from "@tiptap/pm/model";

/**
 * Vim's lines and the places in them (issue #70). A Note is shown as it
 * reads, not as Markdown (ADR-0004), so a line is a block that holds text: a
 * paragraph, a heading, a list item's text, a code block. Each Link or other
 * thing in a line that is not text counts as one character, so a place in a
 * line's text is its start plus the offset, as in the document.
 */
export type Line = { start: number; end: number; text: string };

/** Stands for a Link or another thing in a line that is not text. */
export const OBJECT = "\ufffc";

export function linesOf(doc: Node): Line[] {
  const lines: Line[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) {
      return true;
    }
    const size = node.content.size;
    lines.push({ start: pos + 1, end: pos + 1 + size, text: node.textBetween(0, size, undefined, OBJECT) });
    return false;
  });
  return lines;
}

/** The line a place is in, or the last one before it (a rule, say). */
export function lineAt(lines: Line[], pos: number): number {
  let index = 0;
  while (index + 1 < lines.length && lines[index + 1].start <= pos) {
    index += 1;
  }
  return index;
}

/** The last place Normal's caret can be on in a line: on its last character. */
export function lastChar(line: Line): number {
  return Math.max(line.start, line.end - 1);
}

export function firstNonBlank(line: Line): number {
  const at = line.text.search(/\S/);
  return at === -1 ? lastChar(line) : line.start + at;
}

/** Where Normal's caret goes for a place: never past a line's last character. */
export function onChar(lines: Line[], pos: number): number {
  const line = lines[lineAt(lines, pos)];
  return Math.max(line.start, Math.min(pos, lastChar(line)));
}

/** A motion's key, and the character `f`, `F`, `t` and `T` look for. */
export type Motion = { key: string; char?: string };

/** The last `f`, `F`, `t` or `T`, for `;` and `,`. */
export type Find = { char: string; forward: boolean; till: boolean };

/** What `f`, `F`, `t` or `T` and a character look for. */
export const findOf = (key: string, char: string): Find => ({
  char,
  forward: key === "f" || key === "t",
  till: key === "t" || key === "T",
});

export type Operator = "d" | "c" | "y";

/**
 * Where a motion goes. An exclusive one stops short of its place when taken by
 * an operator, an inclusive one takes the character there, and a linewise one
 * takes whole lines.
 */
export type Target = { pos: number; kind: "exclusive" | "inclusive" | "linewise" };

/** Lines on one text, each followed by "\n", so word motions cross lines. */
type Flat = { text: string; starts: number[] };

function flatOf(lines: Line[]): Flat {
  const starts: number[] = [];
  let text = "";
  for (const line of lines) {
    starts.push(text.length);
    text += `${line.text}\n`;
  }
  return { text: text.slice(0, -1), starts };
}

const toFlat = (lines: Line[], flat: Flat, pos: number) => {
  const index = lineAt(lines, pos);
  const line = lines[index];
  return flat.starts[index] + Math.max(0, Math.min(pos - line.start, line.text.length));
};

const fromFlat = (lines: Line[], flat: Flat, at: number) => {
  let index = 0;
  while (index + 1 < lines.length && flat.starts[index + 1] <= at) {
    index += 1;
  }
  return lines[index].start + Math.min(at - flat.starts[index], lines[index].text.length);
};

/** -1 between lines, 0 for blanks, else which kind of word a character is in. */
function kind(char: string | undefined, big: boolean): number {
  if (char === undefined || char === "\n") {
    return -1;
  }
  if (/\s/.test(char)) {
    return 0;
  }
  if (big) {
    return 1;
  }
  if (char === OBJECT) {
    return 3;
  }
  return /[\p{L}\p{N}_]/u.test(char) ? 2 : 1;
}

/** An empty line starts here. */
const emptyLineAt = (text: string, at: number) =>
  (at === 0 || text[at - 1] === "\n") && (at === text.length || text[at] === "\n");

function nextWord(text: string, at: number, big: boolean): number {
  const n = text.length;
  let j = at;
  const here = kind(text[j], big);
  if (here > 0) {
    while (j < n && kind(text[j], big) === here) {
      j += 1;
    }
  }
  while (j < n && kind(text[j], big) <= 0) {
    j += 1;
    if (text[j - 1] === "\n" && emptyLineAt(text, j)) {
      return j;
    }
  }
  return j;
}

function wordEnd(text: string, at: number, big: boolean): number {
  const n = text.length;
  let j = at + 1;
  while (j < n && kind(text[j], big) <= 0) {
    j += 1;
  }
  if (j >= n) {
    return Math.max(0, n - 1);
  }
  const here = kind(text[j], big);
  while (j + 1 < n && kind(text[j + 1], big) === here) {
    j += 1;
  }
  return j;
}

function wordBack(text: string, at: number, big: boolean): number {
  let j = at - 1;
  while (j > 0 && kind(text[j], big) <= 0) {
    if (emptyLineAt(text, j)) {
      return j;
    }
    j -= 1;
  }
  if (j <= 0) {
    return 0;
  }
  const here = kind(text[j], big);
  while (j > 0 && kind(text[j - 1], big) === here) {
    j -= 1;
  }
  return j;
}

/** The end of the word the caret is on, for `cw`, which changes no space after it. */
function endOfThisWord(text: string, at: number, big: boolean): number {
  const here = kind(text[at], big);
  let j = at;
  while (j + 1 < text.length && kind(text[j + 1], big) === here) {
    j += 1;
  }
  return j;
}

/** The place `f`, `F`, `t` or `T` finds in the line, or null. */
function find(line: Line, pos: number, { char, forward, till }: Find, count: number, again: boolean) {
  const { text } = line;
  let at = pos - line.start;
  // `;` after a `t` that already stands before its character looks past it.
  const skip = again && till ? 1 : 0;
  for (let found = 0; found < count; found += 1) {
    const from = forward ? at + 1 + (found === 0 ? skip : 0) : at - 1 - (found === 0 ? skip : 0);
    // lastIndexOf reads a place before the start as the start itself.
    at = forward ? text.indexOf(char, from) : from < 0 ? -1 : text.lastIndexOf(char, from);
    if (at === -1) {
      return null;
    }
  }
  return line.start + (till ? (forward ? at - 1 : at + 1) : at);
}

/**
 * Where a motion goes from `pos`, `count` times. `operator` says an operator
 * takes it, which lets `l` and `$` reach a line's end and makes `cw` stop at
 * its word's end. Null where it cannot go, as an `f` that finds nothing.
 * `j` and `k` here go by lines of the document; the editor goes by lines as shown.
 */
export function move(
  lines: Line[],
  pos: number,
  { key, char }: Motion,
  count: number,
  { operator, lastFind }: { operator?: Operator; lastFind?: Find | null } = {},
): Target | null {
  const index = lineAt(lines, pos);
  const line = lines[index];
  const last = operator ? line.end : lastChar(line);
  switch (key) {
    case "h":
      return { pos: Math.max(line.start, pos - count), kind: "exclusive" };
    case "l":
      return { pos: Math.min(last, pos + count), kind: "exclusive" };
    case "0":
      return { pos: line.start, kind: "exclusive" };
    case "^":
      return { pos: firstNonBlank(line), kind: "exclusive" };
    case "$": {
      const to = lines[Math.min(lines.length - 1, index + count - 1)];
      return { pos: lastChar(to), kind: "inclusive" };
    }
    case "j":
    case "k": {
      const to = Math.max(0, Math.min(lines.length - 1, index + (key === "j" ? count : -count)));
      const target = lines[to];
      return { pos: Math.min(target.start + (pos - line.start), lastChar(target)), kind: "linewise" };
    }
    case "gg":
    case "G": {
      const to = key === "gg" ? count - 1 : count === 0 ? lines.length - 1 : count - 1;
      return { pos: firstNonBlank(lines[Math.max(0, Math.min(lines.length - 1, to))]), kind: "linewise" };
    }
    case "w":
    case "W":
    case "e":
    case "E":
    case "b":
    case "B": {
      const big = key === key.toUpperCase();
      const flat = flatOf(lines);
      const start = toFlat(lines, flat, pos);
      let at = start;
      const lower = key.toLowerCase();
      for (let step = 0; step < count; step += 1) {
        if (lower === "w") {
          // `cw` on a word changes it, not the space after it (as `ce`).
          at =
            operator === "c" && step === count - 1 && kind(flat.text[at], big) > 0
              ? endOfThisWord(flat.text, at, big) + 1
              : nextWord(flat.text, at, big);
        } else {
          at = lower === "e" ? wordEnd(flat.text, at, big) : wordBack(flat.text, at, big);
        }
      }
      if (lower === "w" && !operator && at >= flat.text.length) {
        at = flat.text.length - 1;
      }
      return { pos: fromFlat(lines, flat, Math.max(0, at)), kind: lower === "e" ? "inclusive" : "exclusive" };
    }
    case "f":
    case "F":
    case "t":
    case "T":
    case ";":
    case ",": {
      const wanted =
        key === ";" || key === ","
          ? lastFind && (key === ";" ? lastFind : { ...lastFind, forward: !lastFind.forward })
          : findOf(key, char ?? "");
      if (!wanted) {
        return null;
      }
      const to = find(line, pos, wanted, count, key === ";" || key === ",");
      return to === null ? null : { pos: to, kind: wanted.forward ? "inclusive" : "exclusive" };
    }
    default:
      return null;
  }
}

/** What a text object takes: a stretch of one line, or whole lines. */
export type Taken = { from: number; to: number; linewise: boolean };

const PAIRS: Record<string, [string, string]> = {
  "(": ["(", ")"],
  ")": ["(", ")"],
  b: ["(", ")"],
  "[": ["[", "]"],
  "]": ["[", "]"],
  "{": ["{", "}"],
  "}": ["{", "}"],
  B: ["{", "}"],
};

/** The brackets around `at`, looking back from it for an open one not yet closed. */
function enclosing(text: string, at: number, [open, close]: [string, string]): [number, number] | null {
  let depth = 0;
  let from = -1;
  for (let i = at; i >= 0; i -= 1) {
    if (text[i] === close) {
      depth += 1;
    } else if (text[i] === open) {
      if (depth === 0) {
        from = i;
        break;
      }
      depth -= 1;
    }
  }
  if (from === -1) {
    return null;
  }
  depth = 0;
  for (let i = from + 1; i < text.length; i += 1) {
    if (text[i] === open) {
      depth += 1;
    } else if (text[i] === close) {
      if (depth === 0) {
        return [from, i];
      }
      depth -= 1;
    }
  }
  return null;
}

export const OBJECT_KEYS = new Set(["w", "W", "p", '"', "'", "`", ...Object.keys(PAIRS)]);

/**
 * The text object `i`/`a` plus `key` around `pos`, within its line, `count`
 * words or brackets out; null where there is none.
 */
export function textObject(lines: Line[], pos: number, around: boolean, key: string, count = 1): Taken | null {
  const index = lineAt(lines, pos);
  const line = lines[index];
  const { text } = line;
  const at = pos - line.start;
  const span = (from: number, to: number): Taken => ({ from: line.start + from, to: line.start + to, linewise: false });
  // `a` takes the blanks after, or else those before.
  const withBlanks = (from: number, to: number) => {
    if (!around) {
      return span(from, to);
    }
    let end = to;
    while (end < text.length && /\s/.test(text[end])) {
      end += 1;
    }
    let begin = from;
    if (end === to) {
      while (begin > 0 && /\s/.test(text[begin - 1])) {
        begin -= 1;
      }
    }
    return span(begin, end);
  };

  if (key === "p") {
    return { from: line.start, to: line.end, linewise: true };
  }
  if (key === "w" || key === "W") {
    if (text.length === 0) {
      return null;
    }
    const big = key === "W";
    const here = kind(text[at], big);
    let from = at;
    let to = at + 1;
    while (from > 0 && kind(text[from - 1], big) === here) {
      from -= 1;
    }
    while (to < text.length && kind(text[to], big) === here) {
      to += 1;
    }
    // Each count more takes the next run: for `iw` a word or blanks, for `aw` a word and its blanks.
    const run = () => {
      const next = kind(text[to], big);
      while (to < text.length && kind(text[to], big) === next) {
        to += 1;
      }
    };
    if (here === 0 && around) {
      // On blanks, `aw` takes them and the word after.
      for (let time = 0; time < count; time += 1) {
        run();
        if (time + 1 < count) {
          run();
        }
      }
      return span(from, to);
    }
    for (let time = 1; time < count && to < text.length; time += 1) {
      run();
      if (around && to < text.length) {
        run();
      }
    }
    return withBlanks(from, to);
  }
  if (key === '"' || key === "'" || key === "`") {
    const quotes: number[] = [];
    for (let i = 0; i < text.length; i += 1) {
      if (text[i] === key && text[i - 1] !== "\\") {
        quotes.push(i);
      }
    }
    for (let i = 0; i + 1 < quotes.length; i += 2) {
      const [open, close] = [quotes[i], quotes[i + 1]];
      if (at <= close) {
        return around ? withBlanks(open, close + 1) : span(open + 1, close);
      }
    }
    return null;
  }
  const pair = PAIRS[key];
  if (pair !== undefined) {
    let found = enclosing(text, text[at] === pair[1] ? at - 1 : at, pair);
    for (let time = 1; time < count && found !== null; time += 1) {
      found = enclosing(text, found[0] - 1, pair);
    }
    if (found === null) {
      return null;
    }
    const [from, to] = found;
    return around ? span(from, to + 1) : span(from + 1, to);
  }
  return null;
}
