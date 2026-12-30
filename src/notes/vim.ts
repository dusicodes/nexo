import { Extension } from "@tiptap/core";
import { closeHistory, redo, undo } from "@tiptap/pm/history";
import type { Node, Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import {
  firstNonBlank,
  lastChar,
  lineAt,
  linesOf,
  move,
  OBJECT_KEYS,
  onChar,
  textObject,
  findOf,
  type Find,
  type Line,
  type Motion,
  type Operator,
  type Target,
} from "./vim-lines";

/**
 * Vim motions in a Note's body (issue #70): Insert, Normal and Visual, with
 * operators, motions, text objects, counts and one register. A line is a
 * block (vim-lines.ts). `press` takes one key and changes the editor through
 * its transactions, so all of it is tested on an EditorState alone.
 */

export type Mode = "insert" | "normal" | "visual" | "visual-line";

/** What `d`, `c`, `y` and `x` took; taken as whole blocks, it pastes as blocks. */
export type Register = { slice: Slice; blocks: boolean };

/** The one unnamed register, kept in memory and shared by the editors given it. */
export type RegisterBox = { current: Register | null };

export type Vim = {
  mode: Mode;
  /** The keys of a command not yet complete, such as `d3`. */
  keys: string[];
  /** Visual's two ends, each on a character. */
  anchor: number;
  head: number;
  lastFind: Find | null;
  /** Counts the visits to Insert, each of which is one undo step. */
  visit: number;
  /** Where `j` and `k` keep to across lines of different lengths. */
  goal: number | null;
};

export const vimKey = new PluginKey<Vim>("vim");

/** The editor as `press` needs it: its state now, and a way to change it. */
export type VimView = { readonly state: EditorState; dispatch: (tr: Transaction) => void };

/**
 * The place a line up or down as shown on screen, keeping to `goal` across;
 * null where none is shown. Without it, `j` and `k` go by blocks.
 */
export type ShownLines = (
  pos: number,
  down: boolean,
  goal: number | null,
) => { pos: number; goal: number } | null;

type TextObj = { around: boolean; key: string };

type Command =
  | { kind: "move"; count: number; counted: boolean; motion: Motion }
  | { kind: "operate"; op: Operator; count: number; counted: boolean; on: "lines" | { motion: Motion } | { object: TextObj } }
  | { kind: "object"; count: number; object: TextObj }
  | { kind: "act"; count: number; key: string };

const OPERATORS = new Set<string>(["d", "c", "y"] satisfies Operator[]);
const NORMAL_ACTS = new Set(["i", "a", "I", "A", "o", "O", "x", "D", "p", "P", "u", "<C-r>", "v", "V"]);
const VISUAL_ACTS = new Set(["d", "c", "y", "x", "p", "P", "v", "V"]);
const MOTIONS = new Set(["h", "l", "j", "k", "w", "W", "b", "B", "e", "E", "0", "$", "^", "G", ";", ","]);
const FINDS = new Set(["f", "F", "t", "T"]);
const ITEMS = new Set(["listItem", "taskItem"]);
/** The largest count taken, so a slip of the keys cannot stall the page. */
const MOST = 9999;

/** Reads the keys of one command: complete, waiting for more, or none (null). */
function parse(keys: string[], visual: boolean): Command | "more" | null {
  let i = 0;
  const count = () => {
    let digits = "";
    while (i < keys.length && /^[0-9]$/.test(keys[i]) && (digits !== "" || keys[i] !== "0")) {
      digits += keys[i];
      i += 1;
    }
    return digits === "" ? null : Math.min(MOST, Number(digits));
  };
  const motion = (): Motion | "more" | null => {
    const key = keys[i++];
    if (key === "g" || FINDS.has(key)) {
      if (i >= keys.length) {
        return "more";
      }
      const next = keys[i++];
      if (key === "g") {
        return next === "g" ? { key: "gg" } : null;
      }
      return [...next].length === 1 ? { key, char: next } : null;
    }
    return MOTIONS.has(key) ? { key } : null;
  };
  const object = (): TextObj | "more" | null => {
    const around = keys[i++] === "a";
    if (i >= keys.length) {
      return "more";
    }
    const key = keys[i++];
    return OBJECT_KEYS.has(key) ? { around, key } : null;
  };
  const done = (command: Command) => (i === keys.length ? command : null);

  const first = count();
  if (i >= keys.length) {
    return "more";
  }
  const n = first ?? 1;
  const key = keys[i];
  if (OPERATORS.has(key) && !visual) {
    i += 1;
    const second = count();
    if (i >= keys.length) {
      return "more";
    }
    const at = { kind: "operate" as const, op: key as Operator, count: Math.min(MOST, n * (second ?? 1)), counted: first !== null || second !== null };
    if (keys[i] === key) {
      i += 1;
      return done({ ...at, on: "lines" });
    }
    if (keys[i] === "i" || keys[i] === "a") {
      const taken = object();
      return taken === "more" || taken === null ? taken : done({ ...at, on: { object: taken } });
    }
    const moved = motion();
    return moved === "more" || moved === null ? moved : done({ ...at, on: { motion: moved } });
  }
  if (visual && (key === "i" || key === "a")) {
    const taken = object();
    return taken === "more" || taken === null ? taken : done({ kind: "object", count: n, object: taken });
  }
  if ((visual ? VISUAL_ACTS : NORMAL_ACTS).has(key)) {
    i += 1;
    return done({ kind: "act", count: n, key });
  }
  const moved = motion();
  return moved === "more" || moved === null ? moved : done({ kind: "move", count: n, counted: first !== null, motion: moved });
}

/**
 * Takes one key: a character, "Escape", "Enter", "Backspace", "Delete" or
 * "<C-r>". True if Vim took it; in Insert only Escape is taken, and in Normal
 * and Visual every character is, so none is typed.
 */
export function press(view: VimView, key: string, register: RegisterBox, shown?: ShownLines): boolean {
  const vim = vimKey.getState(view.state);
  if (vim === undefined) {
    return false;
  }
  const { state } = view;
  const lines = linesOf(state.doc);
  if (vim.mode === "insert") {
    if (key !== "Escape" || lines.length === 0) {
      return false;
    }
    // Leaving Insert puts the caret on the character before it, as Vim does.
    const pos = state.selection.head;
    const line = lines[lineAt(lines, pos)];
    const to = onChar(lines, pos > line.start ? pos - 1 : pos);
    commit(view, closeHistory(state.tr.setSelection(TextSelection.create(state.doc, to))), {
      ...vim,
      mode: "normal",
      keys: [],
      goal: null,
    });
    return true;
  }
  const visual = vim.mode !== "normal";
  const typed = key === "<C-r>" || [...key].length === 1;
  if (!typed && !["Escape", "Enter", "Backspace", "Delete"].includes(key)) {
    return false;
  }
  if (lines.length === 0) {
    return true;
  }
  if (!typed) {
    if (vim.keys.length > 0 || (key === "Escape" && visual)) {
      const caret = onChar(lines, visual ? vim.head : state.selection.head);
      const tr = key === "Escape" && visual ? state.tr.setSelection(TextSelection.create(state.doc, caret)) : state.tr;
      commit(view, tr, { ...vim, mode: key === "Escape" ? "normal" : vim.mode, keys: [] });
    }
    return true;
  }
  const keys = [...vim.keys, key];
  const command = parse(keys, visual);
  if (command === "more") {
    commit(view, state.tr, { ...vim, keys });
  } else if (command === null) {
    commit(view, state.tr, { ...vim, keys: [] });
  } else {
    run(view, lines, { ...vim, keys: [] }, command, register, shown);
  }
  return true;
}

function commit(view: VimView, tr: Transaction, vim: Vim) {
  view.dispatch(tr.setMeta(vimKey, vim).scrollIntoView());
}

const caretAt = (doc: Node, pos: number) => TextSelection.create(doc, pos);

/** What Visual shows selected: its characters, both ends taken, or its whole lines. */
function visualSelection(doc: Node, lines: Line[], vim: Vim) {
  const { anchor, head } = vim;
  if (vim.mode === "visual-line") {
    const [a, b] = [lineAt(lines, anchor), lineAt(lines, head)];
    return a <= b
      ? TextSelection.create(doc, lines[a].start, lines[b].end)
      : TextSelection.create(doc, lines[a].end, lines[b].start);
  }
  const past = (pos: number) => Math.min(pos + 1, lines[lineAt(lines, pos)].end);
  return head >= anchor ? TextSelection.create(doc, anchor, past(head)) : TextSelection.create(doc, past(anchor), head);
}

/** Where a motion goes, and Vim's memory of it (the last find, the goal across). */
function travel(
  lines: Line[],
  vim: Vim,
  pos: number,
  motion: Motion,
  count: number,
  operator: Operator | undefined,
  shown: ShownLines | undefined,
): { target: Target; vim: Vim } | null {
  if ((motion.key === "j" || motion.key === "k") && operator === undefined) {
    const down = motion.key === "j";
    let at = pos;
    let goal = vim.goal;
    for (let step = 0; step < count; step += 1) {
      const next = shown?.(at, down, goal) ?? null;
      if (next !== null) {
        at = next.pos;
        goal = next.goal;
        continue;
      }
      // Off screen, or with no screen: the next block, keeping to the column.
      const index = lineAt(lines, at);
      const column = goal ?? at - lines[index].start;
      const to = lines[index + (down ? 1 : -1)];
      if (to === undefined) {
        break;
      }
      at = Math.min(to.start + column, Math.max(to.start, to.end - 1));
      goal = shown === undefined ? column : goal;
    }
    return { target: { pos: at, kind: "linewise" }, vim: { ...vim, goal } };
  }
  const target = move(lines, pos, motion, count, { operator, lastFind: vim.lastFind });
  if (target === null) {
    return null;
  }
  const lastFind = FINDS.has(motion.key) ? findOf(motion.key, motion.char ?? "") : vim.lastFind;
  return { target, vim: { ...vim, lastFind, goal: null } };
}

function run(view: VimView, lines: Line[], vim: Vim, command: Command, register: RegisterBox, shown?: ShownLines) {
  const { state } = view;
  const visual = vim.mode !== "normal";
  const pos = visual ? vim.head : onChar(lines, state.selection.head);
  const nothing = () => commit(view, state.tr, vim);
  // `G` with no count goes to the last line.
  const countOf = (motion: Motion, { count, counted }: { count: number; counted: boolean }) =>
    motion.key === "G" && !counted ? 0 : count;

  if (command.kind === "move") {
    const { motion } = command;
    const moved = travel(lines, vim, pos, motion, countOf(motion, command), undefined, shown);
    if (moved === null) {
      return nothing();
    }
    const head = onChar(lines, moved.target.pos);
    if (visual) {
      const next = { ...moved.vim, head };
      return commit(view, state.tr.setSelection(visualSelection(state.doc, lines, next)), next);
    }
    return commit(view, state.tr.setSelection(caretAt(state.doc, head)), moved.vim);
  }

  if (command.kind === "object") {
    // A selection of more than one character grows by the object after it.
    const widen = vim.head > vim.anchor && vim.mode === "visual";
    const line = lines[lineAt(lines, pos)];
    const from = widen ? Math.min(pos + 1, lastChar(line)) : pos;
    const taken = textObject(lines, from, command.object.around, command.object.key, command.count);
    if (taken === null) {
      return nothing();
    }
    const next: Vim = taken.linewise
      ? { ...vim, mode: "visual-line", anchor: widen ? vim.anchor : taken.from, head: taken.to }
      : { ...vim, anchor: widen ? vim.anchor : taken.from, head: Math.max(taken.from, taken.to - 1) };
    return commit(view, state.tr.setSelection(visualSelection(state.doc, lines, next)), next);
  }

  if (command.kind === "operate") {
    const { op, on } = command;
    const here = lineAt(lines, pos);
    if (on === "lines") {
      return lineOp(view, lines, vim, op, here, Math.min(lines.length - 1, here + command.count - 1), pos, register);
    }
    if ("object" in on) {
      const taken = textObject(lines, pos, on.object.around, on.object.key, command.count);
      if (taken === null) {
        return nothing();
      }
      return taken.linewise
        ? lineOp(view, lines, vim, op, here, here, pos, register)
        : charOp(view, lines, vim, op, taken.from, taken.to, register);
    }
    const moved = travel(lines, vim, pos, on.motion, countOf(on.motion, command), op, shown);
    if (moved === null) {
      return nothing();
    }
    const { target } = moved;
    if (target.kind === "linewise") {
      const there = lineAt(lines, target.pos);
      return lineOp(view, lines, moved.vim, op, Math.min(here, there), Math.max(here, there), pos, register);
    }
    const from = Math.min(pos, target.pos);
    let to = Math.max(pos, target.pos);
    const last = lineAt(lines, to);
    if (target.kind === "inclusive") {
      to = Math.min(to + 1, lines[last].end);
    } else if (last > lineAt(lines, from) && lines[last].text.slice(0, to - lines[last].start).trim() === "") {
      // An exclusive motion that ends at the start of a later line, or in its first blanks, stops at the end of the one before.
      to = lines[last - 1].end;
    }
    return charOp(view, lines, moved.vim, op, from, to, register);
  }

  const { key, count } = command;
  const line = lines[lineAt(lines, pos)];
  if (visual) {
    const [first, last] = [Math.min(vim.anchor, vim.head), Math.max(vim.anchor, vim.head)];
    const [a, b] = [lineAt(lines, first), lineAt(lines, last)];
    if (key === "v" || key === "V") {
      const mode = key === "v" ? "visual" : "visual-line";
      if (vim.mode === mode) {
        return commit(view, state.tr.setSelection(caretAt(state.doc, pos)), { ...vim, mode: "normal" });
      }
      const next = { ...vim, mode } as Vim;
      return commit(view, state.tr.setSelection(visualSelection(state.doc, lines, next)), next);
    }
    if (key === "p" || key === "P") {
      return replaceVisual(view, lines, vim, first, last, key === "p", register);
    }
    const op = (key === "x" ? "d" : key) as Operator;
    if (vim.mode === "visual-line") {
      return lineOp(view, lines, vim, op, a, b, pos, register);
    }
    return charOp(view, lines, vim, op, first, Math.min(last + 1, lines[b].end), register);
  }

  switch (key) {
    case "i":
      return enterInsert(view, state.tr, vim, pos);
    case "a":
      return enterInsert(view, state.tr, vim, line.text.length === 0 ? pos : pos + 1);
    case "I":
      return enterInsert(view, state.tr, vim, line.text.trim() === "" ? line.end : firstNonBlank(line));
    case "A":
      return enterInsert(view, state.tr, vim, line.end);
    case "o":
    case "O":
      return openLine(view, line, vim, key === "o");
    case "x":
      return charOp(view, lines, vim, "d", pos, Math.min(line.end, pos + count), register);
    case "D":
      return charOp(view, lines, vim, "d", pos, lines[Math.min(lines.length - 1, lineAt(lines, pos) + count - 1)].end, register);
    case "p":
    case "P":
      return paste(view, lines, vim, pos, key === "p", count, register);
    case "u":
    case "<C-r>": {
      const step = key === "u" ? undo : redo;
      for (let time = 0; time < count && step(view.state, view.dispatch); time += 1) {
        // Each step is one visit to Insert or one command.
      }
      const after = view.state;
      const caret = onChar(linesOf(after.doc), after.selection.from);
      return commit(view, after.tr.setSelection(caretAt(after.doc, caret)), { ...vim, mode: "normal" });
    }
    case "v":
    case "V": {
      const next: Vim = { ...vim, mode: key === "v" ? "visual" : "visual-line", anchor: pos, head: pos };
      return commit(view, state.tr.setSelection(visualSelection(state.doc, lines, next)), next);
    }
  }
  return nothing();
}

function enterInsert(view: VimView, tr: Transaction, vim: Vim, at: number) {
  commit(view, closeHistory(tr.setSelection(caretAt(tr.doc, at))), {
    ...vim,
    mode: "insert",
    keys: [],
    goal: null,
    visit: vim.visit + 1,
  });
}

/** Normal again, with the caret on a character at or after `at`. */
function toNormal(view: VimView, tr: Transaction, vim: Vim, at: number) {
  commit(view, tr.setSelection(caretAt(tr.doc, onChar(linesOf(tr.doc), at))), { ...vim, mode: "normal" });
}

/** `d`, `c` or `y` on the characters from `from` to `to`. */
function charOp(view: VimView, lines: Line[], vim: Vim, op: Operator, from: number, to: number, register: RegisterBox) {
  const { state } = view;
  if (from === to && op !== "c") {
    return toNormal(view, state.tr, vim, from);
  }
  if (from < to) {
    register.current = { slice: state.doc.slice(from, to), blocks: false };
  }
  if (op === "y") {
    return toNormal(view, state.tr, vim, from);
  }
  const tr = closeHistory(state.tr.delete(from, to));
  return op === "c" ? enterInsert(view, tr, vim, from) : toNormal(view, tr, vim, from);
}

/**
 * The whole block a line stands for: a list item rather than the paragraph
 * in it, and a quote or list holding nothing else rather than what is in it
 * (unless `inList`, which stops at the list item).
 */
function blockOf(doc: Node, line: Line, { inList = false } = {}): { from: number; to: number } {
  const $at = doc.resolve(line.start);
  let depth = $at.depth;
  while (depth > 1) {
    const parent = $at.node(depth - 1);
    if (inList && ITEMS.has($at.node(depth).type.name)) {
      break;
    }
    if (parent.childCount === 1 || (ITEMS.has(parent.type.name) && $at.index(depth - 1) === 0)) {
      depth -= 1;
    } else {
      break;
    }
  }
  return { from: $at.before(depth), to: $at.after(depth) };
}

/** The caret on the first line that starts at or after `at`, on its first non-blank. */
function toLineFrom(view: VimView, tr: Transaction, vim: Vim, at: number) {
  const after = linesOf(tr.doc);
  const line = after.find((each) => each.start >= at) ?? after[after.length - 1];
  commit(view, tr.setSelection(caretAt(tr.doc, firstNonBlank(line))), { ...vim, mode: "normal" });
}

/** `d`, `c` or `y` on lines `a` to `b`, as whole blocks. */
function lineOp(view: VimView, lines: Line[], vim: Vim, op: Operator, a: number, b: number, pos: number, register: RegisterBox) {
  const { state } = view;
  const { doc } = state;
  const from = blockOf(doc, lines[a]).from;
  const to = blockOf(doc, lines[b]).to;
  register.current = { slice: doc.slice(from, to), blocks: true };
  if (op === "y") {
    const here = lineAt(lines, pos);
    const caret = a < here ? onChar(lines, lines[a].start + (pos - lines[here].start)) : pos;
    return toNormal(view, state.tr, vim, caret);
  }
  if (op === "c") {
    // The first block stays, emptied, so a heading or list item is still one.
    const tr = state.tr;
    if (b > a) {
      tr.delete(blockOf(doc, lines[a + 1]).from, to);
    }
    tr.delete(lines[a].start, lines[a].end);
    return enterInsert(view, closeHistory(tr), vim, lines[a].start);
  }
  const tr = closeHistory(state.tr.delete(from, to));
  return toLineFrom(view, tr, vim, tr.mapping.map(from));
}

/** `p` puts the register after the caret, `P` before; whole blocks go after or before the block. */
function paste(view: VimView, lines: Line[], vim: Vim, pos: number, after: boolean, count: number, register: RegisterBox) {
  const taken = register.current;
  const { state } = view;
  if (taken === null) {
    return commit(view, state.tr, vim);
  }
  const line = lines[lineAt(lines, pos)];
  const tr = closeHistory(state.tr);
  if (taken.blocks) {
    // List items go beside the list item, even in a list of one.
    const block = blockOf(state.doc, line, { inList: ITEMS.has(taken.slice.content.firstChild?.type.name ?? "") });
    const at = after ? block.to : block.from;
    for (let time = 0; time < count; time += 1) {
      tr.replace(at, at, taken.slice);
    }
    return toLineFrom(view, tr, vim, at + 1);
  }
  const at = after && line.text.length > 0 ? pos + 1 : pos;
  for (let time = 0; time < count; time += 1) {
    tr.replace(at, at, taken.slice);
  }
  return toNormal(view, tr, vim, tr.mapping.map(at, 1) - 1);
}

/** Visual's `p` and `P`: the register in place of what is selected; `p` keeps what it replaced. */
function replaceVisual(view: VimView, lines: Line[], vim: Vim, first: number, last: number, keep: boolean, register: RegisterBox) {
  const taken = register.current;
  const { state } = view;
  if (taken === null) {
    return commit(view, state.tr, vim);
  }
  const [a, b] = [lineAt(lines, first), lineAt(lines, last)];
  const whole = vim.mode === "visual-line";
  const from = whole ? blockOf(state.doc, lines[a]).from : first;
  const to = whole ? blockOf(state.doc, lines[b]).to : Math.min(last + 1, lines[b].end);
  if (keep) {
    register.current = { slice: state.doc.slice(from, to), blocks: whole };
  }
  const tr = closeHistory(state.tr.delete(from, to));
  tr.replace(from, from, taken.slice);
  return taken.blocks ? toLineFrom(view, tr, vim, from) : toNormal(view, tr, vim, tr.mapping.map(from, 1) - 1);
}

/** `o` and `O`: a new block below or above, of the same kind in a list, then Insert. */
function openLine(view: VimView, line: Line, vim: Vim, below: boolean) {
  const { state } = view;
  const $at = state.doc.resolve(line.start);
  const tr = state.tr;
  if ($at.parent.type.spec.code) {
    const at = below ? line.end : line.start;
    tr.insertText("\n", at);
    return enterInsert(view, tr, vim, below ? at + 1 : at);
  }
  const item = $at.depth > 1 && ITEMS.has($at.node(-1).type.name) && $at.index(-1) === 0 ? $at.node(-1) : null;
  if (item !== null) {
    const at = below ? $at.after(-1) : $at.before(-1);
    tr.insert(at, item.type.createAndFill()!);
    return enterInsert(view, tr, vim, at + 2);
  }
  const at = below ? $at.after() : $at.before();
  tr.insert(at, state.schema.nodes.paragraph.create());
  return enterInsert(view, tr, vim, at + 1);
}

const notInsert = (state: EditorState) => {
  const mode = vimKey.getState(state)?.mode;
  return mode !== undefined && mode !== "insert";
};

/** A key as `press` names it, or null for one Vim leaves to the editor. */
function keyName(event: KeyboardEvent): string | null {
  if (event.isComposing || event.metaKey) {
    return null;
  }
  if (event.ctrlKey) {
    return event.key === "r" ? "<C-r>" : null;
  }
  return event.key;
}

/** Lines as the browser shows them, for `j` and `k`. */
function shownLines(view: EditorView): ShownLines {
  return (pos, down, goal) => {
    const here = view.coordsAtPos(pos);
    const left = goal ?? here.left;
    // Steps through the gap between blocks until it reaches text on another line.
    for (let step = 1; step <= 60; step += 1) {
      const top = down ? here.bottom + step * 4 : here.top - step * 4;
      const hit = view.posAtCoords({ left, top });
      if (hit === null || !view.state.doc.resolve(hit.pos).parent.isTextblock) {
        continue;
      }
      const rect = view.coordsAtPos(hit.pos);
      if (down ? rect.top >= here.bottom - 1 : rect.bottom <= here.top + 1) {
        return { pos: hit.pos, goal: left };
      }
    }
    return null;
  };
}

function caretWidget() {
  const caret = document.createElement("span");
  caret.className = "vim-caret vim-caret-empty";
  return caret;
}

/** Vim's state, its keys and its block caret, kept in the editor. */
export function vimPlugin(register: RegisterBox): Plugin<Vim> {
  return new Plugin<Vim>({
    key: vimKey,
    state: {
      init: () => ({ mode: "insert", keys: [], anchor: 0, head: 0, lastFind: null, visit: 0, goal: null }),
      apply(tr, vim, _old, state) {
        const meta = tr.getMeta(vimKey) as Vim | undefined;
        if (meta !== undefined) {
          return meta;
        }
        if (vim.mode === "insert" || (!tr.selectionSet && !tr.docChanged)) {
          return vim;
        }
        // The owner selected with the pointer, or undo put a selection back.
        const { selection } = state;
        if (selection.empty) {
          return vim.mode === "normal" ? vim : { ...vim, mode: "normal", keys: [] };
        }
        const forward = selection.head > selection.anchor;
        return {
          ...vim,
          mode: vim.mode === "visual-line" ? "visual-line" : "visual",
          anchor: forward ? selection.anchor : selection.anchor - 1,
          head: forward ? selection.head - 1 : selection.head,
          keys: [],
        };
      },
    },
    // A visit to Insert is one undo step, however long it takes.
    filterTransaction(tr, state) {
      const vim = (tr.getMeta(vimKey) as Vim | undefined) ?? vimKey.getState(state);
      if (vim?.mode === "insert" && tr.docChanged) {
        tr.setMeta("composition", `vim ${vim.visit}`);
      }
      return true;
    },
    props: {
      handleKeyDown(view, event) {
        const key = keyName(event);
        return key !== null && press(view, key, register, shownLines(view));
      },
      handleTextInput: (view) => notInsert(view.state),
      handlePaste: (view) => notInsert(view.state),
      handleDrop: (view) => notInsert(view.state),
      handleDOMEvents: {
        cut: (view, event) => {
          if (!notInsert(view.state)) {
            return false;
          }
          event.preventDefault();
          return true;
        },
      },
      attributes: (state): Record<string, string> => ({ class: `vim-${vimKey.getState(state)?.mode ?? "insert"}` }),
      decorations(state) {
        if (vimKey.getState(state)?.mode !== "normal") {
          return null;
        }
        const lines = linesOf(state.doc);
        if (lines.length === 0) {
          return null;
        }
        const pos = onChar(lines, state.selection.head);
        const line = lines[lineAt(lines, pos)];
        const caret =
          pos < line.end
            ? Decoration.inline(pos, pos + 1, { class: "vim-caret" })
            : Decoration.widget(pos, caretWidget, { key: "vim-caret", side: 1 });
        return DecorationSet.create(state.doc, [caret]);
      },
    },
  });
}

/** The editor's Vim motions, sharing `register` with other editors given the same one. */
export const VimMotions = Extension.create<{ register: RegisterBox }>({
  name: "vimMotions",
  // Before the editor's own keys, so Normal's keys never reach them.
  priority: 1000,
  addOptions: () => ({ register: { current: null } }),
  addProseMirrorPlugins() {
    return [vimPlugin(this.options.register)];
  },
});
