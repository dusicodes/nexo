import { getSchema } from "@tiptap/core";
import { Node } from "@tiptap/pm/model";
import { history } from "@tiptap/pm/history";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { noteExtensions } from "./extensions";
import { parseMarkdown, writeMarkdown } from "./markdown";
import { press, vimKey, vimPlugin, type Register } from "./vim";

const schema = getSchema(noteExtensions);
const CARET = "|";

/** A Note opened from Markdown, `|` marking the caret, as the editor would hold it. */
function opened(markdown: string, register: { current: Register | null } = { current: null }) {
  const marked = Node.fromJSON(schema, parseMarkdown(markdown));
  let caret = -1;
  marked.descendants((node, pos) => {
    const at = node.isText ? node.text!.indexOf(CARET) : -1;
    if (at >= 0 && caret === -1) {
      caret = pos + at;
    }
  });
  const doc = caret === -1 ? marked : EditorState.create({ doc: marked }).tr.delete(caret, caret + 1).doc;
  const state = EditorState.create({
    doc,
    selection: caret === -1 ? undefined : TextSelection.create(doc, caret),
    plugins: [history(), vimPlugin(register)],
  });
  let time = 0;
  const view = {
    state,
    dispatch(tr: Transaction) {
      time += 1000;
      view.state = view.state.apply(tr.setTime(time));
    },
    register,
    vim: () => vimKey.getState(view.state)!,
  };
  return view;
}

type View = ReturnType<typeof opened>;

/** Splits "d3w<Esc><C-r>" into the keys pressed. */
function keysOf(keys: string): string[] {
  return keys.match(/<Esc>|<C-r>|<CR>|./gu)!.map((key) => (key === "<Esc>" ? "Escape" : key === "<CR>" ? "Enter" : key));
}

function type(view: View, keys: string) {
  for (const key of keysOf(keys)) {
    if (!press(view, key, view.register) && view.vim().mode === "insert") {
      const { from, to } = view.state.selection;
      view.dispatch(key === "Enter" ? view.state.tr.split(from) : view.state.tr.insertText(key, from, to));
    }
  }
  return view;
}

/** The Note in Normal with the caret where `|` is. */
function normal(markdown: string, register?: { current: Register | null }) {
  const view = opened(markdown, register);
  const at = view.state.selection.head;
  type(view, "<Esc>");
  if (view.state.selection.head !== at) {
    type(view, "l");
  }
  return view;
}

/** What the Note reads as now, with `|` where the caret is (Normal and Insert). */
function shown(view: View): string {
  const at = view.state.selection.head;
  return writeMarkdown(view.state.apply(view.state.tr.insertText(CARET, at)).doc.toJSON());
}

/** What Visual has selected. */
function selected(view: View): string {
  const { from, to } = view.state.selection;
  return view.state.doc.textBetween(from, to, "\n", "\ufffc");
}

const after = (markdown: string, keys: string) => shown(type(normal(markdown), keys));

describe("modes", () => {
  it("opens a Note in Insert, where keys type", () => {
    expect(shown(type(opened("a|"), "dw"))).toBe("adw|");
  });

  it("goes to Normal with Escape, onto the character before the caret", () => {
    const view = type(opened("abc|"), "<Esc>");
    expect(view.vim().mode).toBe("normal");
    expect(shown(view)).toBe("ab|c");
  });

  it("does nothing with Escape in Normal", () => {
    const view = type(normal("a|bc"), "<Esc><Esc>");
    expect(view.vim().mode).toBe("normal");
    expect(shown(view)).toBe("a|bc");
  });

  it("takes every character in Normal, so none is typed", () => {
    expect(after("a|bc", "zqZ!")).toBe("a|bc");
  });

  it("leaves keys it has no use for to the editor", () => {
    const view = normal("a|bc");
    expect(press(view, "ArrowLeft", view.register)).toBe(false);
    expect(press(view, "Shift", view.register)).toBe(false);
    expect(press(view, "Tab", view.register)).toBe(false);
  });

  it.each([
    ["i", "a|bc"],
    ["a", "ab|c"],
    ["I", "|  abc"],
    ["A", "abc|"],
  ])("enters Insert with %s", (keys, expected) => {
    const view = type(normal(keys === "I" ? "  a|bc" : "a|bc"), keys);
    expect(view.vim().mode).toBe("insert");
    expect(shown(view)).toBe(keys === "I" ? "  |abc" : expected);
  });

  it("opens a paragraph below with o and above with O", () => {
    expect(shown(type(normal("o|ne\n\ntwo"), "oX"))).toBe("one\n\nX|\n\ntwo");
    expect(shown(type(normal("one\n\nt|wo"), "OX"))).toBe("one\n\nX|\n\ntwo");
  });

  it("opens another list item, or checkbox, in a list", () => {
    expect(shown(type(normal("- o|ne\n- two"), "oX"))).toBe("- one\n- X|\n- two");
    expect(shown(type(normal("- [x] o|ne"), "OX"))).toBe("- [ ] X|\n- [x] one");
  });

  it("selects characters in Visual and whole blocks in Visual line", () => {
    const view = type(normal("one t|wo three"), "vl");
    expect(view.vim().mode).toBe("visual");
    expect(selected(view)).toBe("wo");
    type(view, "V");
    expect(view.vim().mode).toBe("visual-line");
    expect(selected(view)).toBe("one two three");
  });

  it("leaves Visual for Normal with Escape, or with v again", () => {
    expect(type(normal("a|bc"), "vl<Esc>").vim().mode).toBe("normal");
    expect(type(normal("a|bc"), "vlv").vim().mode).toBe("normal");
    expect(type(normal("a|bc"), "VV").vim().mode).toBe("normal");
  });

  it("forgets a command half typed on Escape", () => {
    expect(after("a|bc def", "d<Esc>w")).toBe("abc |def");
  });

  it("goes to Visual when the owner selects with the pointer in Normal", () => {
    const view = normal("a|bc def");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 4)));
    expect(view.vim().mode).toBe("visual");
    expect(selected(type(view, "l"))).toBe("abc ");
  });
});

describe("motions", () => {
  it.each([
    ["h", "one t|wo", "one |two"],
    ["3h", "one t|wo", "on|e two"],
    ["9h", "one t|wo", "|one two"],
    ["l", "one t|wo", "one tw|o"],
    ["9l", "one t|wo", "one tw|o"],
    ["0", "one t|wo", "|one two"],
    ["^", "  one t|wo", "  |one two"],
    ["$", "one t|wo", "one tw|o"],
    ["w", "o|ne two", "one |two"],
    ["w", "o|ne, two", "one|, two"],
    ["2w", "o|ne, two", "one, |two"],
    ["W", "o|ne, two", "one, |two"],
    ["e", "o|ne two", "on|e two"],
    ["e", "on|e two", "one tw|o"],
    ["E", "o|ne, two", "one|, two"],
    ["b", "one tw|o", "one |two"],
    ["b", "one |two", "|one two"],
    ["2b", "one, tw|o", "one|, two"],
    ["B", "one, tw|o", "one, |two"],
    ["w", "o|ne\n\ntwo", "one\n\n|two"],
    ["w", "on|e\n\n\n\ntwo", "one\n\n|\n\ntwo"],
    ["b", "one\n\n|two", "|one\n\ntwo"],
    ["e", "on|e\n\ntwo", "one\n\ntw|o"],
    ["w", "one t|wo", "one tw|o"],
    ["j", "o|ne\n\ntwo", "one\n\nt|wo"],
    ["k", "one\n\nt|wo", "o|ne\n\ntwo"],
    ["j", "abcd|e\n\nab\n\nabcde", "abcde\n\na|b\n\nabcde"],
    ["2j", "abcd|e\n\nab\n\nabcde", "abcde\n\nab\n\nabcd|e"],
    ["gg", "one\n\n  t|wo", "|one\n\n  two"],
    ["G", "o|ne\n\n  two", "one\n\n  |two"],
    ["2gg", "o|ne\n\ntwo\n\nthree", "one\n\n|two\n\nthree"],
    ["1G", "one\n\nt|wo", "|one\n\ntwo"],
    ["fo", "|one two", "one tw|o"],
    ["2fo", "|one two foo", "one two f|oo"],
    ["to", "|one two", "one t|wo"],
    ["Fo", "one tw|o", "|one two"],
    ["To", "one tw|o", "o|ne two"],
    ["fz", "o|ne two", "o|ne two"],
    ["w", "- o|ne\n- two", "- one\n- |two"],
    ["j", "# O|ne\n\n> two", "# One\n\n> t|wo"],
  ])("%s in %j", (keys, note, expected) => {
    expect(after(note, keys)).toBe(expected);
  });

  it("finds again the same way with ; and the other way with ,", () => {
    expect(after("|a,b,c,d", "f,;")).toBe("a,b|,c,d");
    expect(after("|a,b,c,d", "f,;;,")).toBe("a,b|,c,d");
    expect(after("|a,b,c,d", "t,;")).toBe("a,|b,c,d");
    expect(after("a,b,c,|d", "F,;")).toBe("a,b|,c,d");
  });

  it("keeps to its column across a shorter line with j", () => {
    expect(after("abcd|e\n\nab\n\nabcde", "jj")).toBe("abcde\n\nab\n\nabcd|e");
  });

  it("goes by the lines as shown when the editor says where they are", () => {
    const view = normal("o|ne two three");
    // A screen where each word is a line of its own, three characters across.
    const shownLines = (pos: number, down: boolean) => ({ pos: pos + (down ? 4 : -4), goal: 0 });
    press(view, "j", view.register, shownLines);
    expect(shown(view)).toBe("one t|wo three");
  });

  it("steps over a Link as one character", () => {
    expect(after("|a [[Some note]] b", "wl")).toBe("a [[Some note]]| b");
  });
});

describe("operators", () => {
  it.each([
    ["dw", "one t|wo three", "one t|three"],
    ["dw", "one |two three", "one |three"],
    ["d3w", "|a b c d", "|d"],
    ["3dw", "|a b c d", "|d"],
    ["d2w", "|a b c d", "|c d"],
    ["dw", "one tw|o\n\nthree", "one t|w\n\nthree"],
    ["de", "|one two", "| two"],
    ["db", "one t|wo", "one |wo"],
    ["d$", "one t|wo", "one |t"],
    ["D", "one t|wo", "one |t"],
    ["d0", "one t|wo", "|wo"],
    ["dt,", "|one, two", "|, two"],
    ["df,", "|one, two", "| two"],
    ["dF,", "one, t|wo", "one|wo"],
    ["dh", "a|bc", "|bc"],
    ["dl", "a|bc", "a|c"],
    ["x", "a|bc", "a|c"],
    ["3x", "a|bcde", "a|e"],
    ["9x", "a|bc", "|a"],
    ["dd", "one\n\nt|wo\n\nthree", "one\n\n|three"],
    ["dd", "one\n\nt|wo", "|one"],
    ["2dd", "o|ne\n\ntwo\n\nthree", "|three"],
    ["d2d", "o|ne\n\ntwo\n\nthree", "|three"],
    ["dj", "o|ne\n\ntwo\n\nthree", "|three"],
    ["dk", "one\n\nt|wo\n\nthree", "|three"],
    ["dG", "one\n\nt|wo\n\nthree", "|one"],
    ["dgg", "one\n\nt|wo\n\nthree", "|three"],
    ["dd", "o|ne", "|"],
    ["dd", "- one\n- t|wo\n- three", "- one\n- |three"],
    ["dd", "- o|ne", "|"],
    ["dd", "text\n\n- o|ne\n\nmore", "text\n\n|more"],
    ["dd", "> q|uote\n\nafter", "|after"],
    ["dd", "# T|itle\n\nbody", "|body"],
    ["dd", "- [ ] o|ne\n- [x] two", "- [x] |two"],
    ["cwX", "one t|wo three", "one tX| three"],
    ["cwX", "o|ne two", "oX| two"],
    ["ceX", "o|ne two", "oX| two"],
    ["c$X", "one t|wo", "one tX|"],
    ["ccX", "one\n\n  t|wo\n\nthree", "one\n\nX|\n\nthree"],
    ["ccX", "# T|itle", "# X|"],
    ["ccX", "- o|ne\n- two", "- X|\n- two"],
    ["ciwX", "one t|wo three", "one X| three"],
    ["cf)X", "f|(a) b", "fX| b"],
  ])("%s in %j", (keys, note, expected) => {
    expect(after(note, keys)).toBe(expected);
  });

  it("stops dw at the end of the line before an indented block", () => {
    expect(after("on|e\n\n  two", "dw")).toBe("o|n\n\n  two");
  });

  it("joins the blocks a stretch crosses", () => {
    expect(after("on|e\n\ntwo", "vjd")).toBe("o|n");
  });

  it("leaves the Note alone after an f that finds nothing", () => {
    expect(after("o|ne two", "dfz")).toBe("o|ne two");
  });

  it("changes in Insert, then back in Normal with Escape", () => {
    const view = type(normal("one t|wo"), "cw");
    expect(view.vim().mode).toBe("insert");
    expect(shown(type(view, "<Esc>"))).toBe("one |t");
  });

  it("acts on what Visual selects", () => {
    expect(after("one t|wo three", "vlld")).toBe("one t|three");
    expect(after("one t|wo three", "vllx")).toBe("one t|three");
    expect(after("one t|wo three", "vhhcX")).toBe("oneX|o three");
    expect(after("one\n\nt|wo\n\nthree", "Vjd")).toBe("|one");
    expect(after("o|ne\n\ntwo\n\nthree", "VjcX")).toBe("X|\n\nthree");
  });

  it("widens Visual with a text object and an f", () => {
    expect(selected(type(normal("one t|wo three"), "viw"))).toBe("two");
    expect(selected(type(normal("one t|wo three"), "vaw"))).toBe("two ");
    expect(selected(type(normal("|one, two"), "vf,"))).toBe("one,");
    expect(type(normal("one t|wo three"), "vip").vim().mode).toBe("visual-line");
  });

  it("widens a Visual selection further with each text object", () => {
    expect(selected(type(normal("a|b cd ef"), "vawaw"))).toBe("ab cd ");
    expect(selected(type(normal("|ab cd ef"), "veaw"))).toBe("ab cd");
  });

  it("takes counts for Visual's motions", () => {
    expect(selected(type(normal("|a b c d"), "v2w"))).toBe("a b c");
  });
});

describe("text objects", () => {
  it.each([
    ["diw", "one t|wo three", "one | three"],
    ["daw", "one t|wo three", "one |three"],
    ["daw", "one two t|hree", "one tw|o"],
    ["diw", "one|   two", "one|two"],
    ["diW", "a o|ne,two b", "a | b"],
    ["daW", "a o|ne,two b", "a |b"],
    ["di\"", 'say "he|llo" now', 'say "|" now'],
    ["da\"", 'say "he|llo" now', "say |now"],
    ["di\"", 'f|or "a" and "b"', 'for "|" and "b"'],
    ["di\"", 'say "a" and "|b"', 'say "a" and "|"'],
    ["di'", "it's 'o|k'", "it's 'o|k'"],
    ["di'", "say 'o|k'", "say '|'"],
    ["di`", "```\nrun `l|s -a` now\n```", "```\nrun `|` now\n```"],
    ["di(", "f(a, (b|), c)", "f(a, (|), c)"],
    ["da(", "f(a, (b|), c)", "f(a, |, c)"],
    ["di(", "f(a|, (b), c)", "f(|)"],
    ["di(", "f|(a)", "f(|)"],
    ["di(", "f(a|)", "f(|)"],
    ["di[", "x [a|b] y", "x [|] y"],
    ["da[", "x [a|b] y", "x | y"],
    ["di{", "x {a|b} y", "x {|} y"],
    ["da{", "x {a|b} y", "x | y"],
    ["di(", "n|o brackets", "n|o brackets"],
    ["dip", "one\n\nt|wo\n\nthree", "one\n\n|three"],
    ["dap", "one\n\nt|wo\n\nthree", "one\n\n|three"],
  ])("%s in %j", (keys, note, expected) => {
    expect(after(note, keys)).toBe(expected);
  });

  it("takes counts", () => {
    expect(after("a|b cd ef gh", "d2aw")).toBe("|ef gh");
    expect(after("a|b cd ef gh", "2daw")).toBe("|ef gh");
    expect(after("a|b cd ef", "c3iwX")).toBe("X| ef");
    expect(after("f(a, (b|), c)", "d2i(")).toBe("f(|)");
    expect(selected(type(normal("a|b cd ef"), "v2aw"))).toBe("ab cd ");
  });

  it("matches brackets and quotes within the block", () => {
    expect(after("f(a\n\nb|)", "di(")).toBe("f(a\n\nb|)");
  });

  it("yanks inside brackets", () => {
    expect(after("f(a|b) x", "yi($p")).toBe("f(ab) xa|b");
  });
});

describe("the register", () => {
  it("pastes what was taken in the line after the caret with p and before with P", () => {
    expect(after("o|ne two", "dwp")).toBe("otne| wo");
    expect(after("o|ne two", "dwP")).toBe("one| two");
    expect(after("o|ne two", "yw$p")).toBe("one twone| ");
  });

  it("pastes as many times as counted", () => {
    expect(after("|ab", "x2p")).toBe("ba|a");
  });

  it("pastes whole blocks below with p and above with P", () => {
    expect(after("o|ne\n\ntwo", "ddp")).toBe("two\n\n|one");
    expect(after("o|ne\n\ntwo", "yyjP")).toBe("one\n\n|one\n\ntwo");
    expect(after("o|ne\n\ntwo", "yy2p")).toBe("one\n\n|one\n\none\n\ntwo");
  });

  it("pastes list items as list items", () => {
    expect(after("- o|ne\n- two", "ddp")).toBe("- two\n- |one");
  });

  it("pastes as blocks what Visual line took", () => {
    expect(after("o|ne\n\ntwo", "Vyjp")).toBe("one\n\ntwo\n\n|one");
  });

  it("keeps what was taken, with its marks and Links", () => {
    expect(after("|**bold** and [[Note]]", "d$p")).toBe("**bold** and |[[Note]]");
  });

  it("keeps one register for every Note given it", () => {
    const register = { current: null };
    type(normal("o|ne", register), "yiw");
    expect(shown(type(normal("|x", register), "p"))).toBe("xon|e");
  });

  it("replaces what Visual selects with what was taken", () => {
    expect(after("|one two", "yiwwviwp")).toBe("one on|e");
  });

  it("does nothing with an empty register", () => {
    expect(after("o|ne", "p")).toBe("o|ne");
  });
});

describe("undo", () => {
  it("undoes one command with u, and redoes it with Ctrl-r", () => {
    const view = type(normal("|a b c"), "dwdw");
    expect(shown(view)).toBe("|c");
    expect(shown(type(view, "u"))).toBe("|b c");
    expect(shown(type(view, "u"))).toBe("|a b c");
    expect(shown(type(view, "<C-r>"))).toBe("|b c");
  });

  it("undoes a whole visit to Insert in one step, however slowly it was typed", () => {
    const view = type(normal("one|"), "a two three<Esc>");
    expect(shown(view)).toBe("one two thre|e");
    expect(shown(type(view, "u"))).toBe("on|e");
  });

  it("undoes a change and what was typed after it in one step", () => {
    const view = type(normal("one t|wo"), "cwX<Esc>");
    expect(shown(view)).toBe("one t|X");
    expect(writeMarkdown(type(view, "u").state.doc.toJSON())).toBe("one two");
  });

  it("undoes as many steps as counted", () => {
    expect(after("|a b c", "dwdw2u")).toBe("|a b c");
  });

  it("keeps each visit to Insert its own step", () => {
    const view = type(normal("|a"), "A1<Esc>A2<Esc>");
    expect(writeMarkdown(type(view, "u").state.doc.toJSON())).toBe("a1");
  });
});

describe("with Vim motions off", () => {
  it("takes no key, so the editor works as it did", () => {
    const state = EditorState.create({ schema, plugins: [history()] });
    const view = { state, dispatch: () => expect.fail("nothing is changed") };
    for (const key of ["Escape", "d", "w", "u", "<C-r>", "i", "Enter"]) {
      expect(press(view, key, { current: null })).toBe(false);
    }
  });
});
