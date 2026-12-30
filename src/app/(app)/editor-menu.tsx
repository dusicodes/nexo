"use client";

import type { ChainedCommands, Editor } from "@tiptap/react";
import { cn } from "cn";
import { cleanTitle, titleKey } from "@/notes/titles";

/** One choice in the menu: what it says, a hint beside it, and what it does. */
type Choice = { label: string; hint: string; apply: (editor: Editor) => void };

/** The small menu beside the caret while the owner types "/", "[[" or "@". */
export type EditorMenu = {
  label: string;
  /** What was typed after the sign that opened it. */
  query: string;
  /** Where that sign starts in the document. */
  from: number;
  left: number;
  top: number;
  choices: Choice[];
};

/** The kinds of block the "/" menu offers, with what to type to get the same without it. */
const BLOCKS: { label: string; typed: string; apply: (chain: ChainedCommands) => ChainedCommands }[] = [
  { label: "Heading", typed: "#", apply: (chain) => chain.setHeading({ level: 1 }) },
  { label: "Small heading", typed: "##", apply: (chain) => chain.setHeading({ level: 2 }) },
  { label: "List", typed: "-", apply: (chain) => chain.toggleBulletList() },
  { label: "Numbered list", typed: "1.", apply: (chain) => chain.toggleOrderedList() },
  { label: "Checkbox", typed: "[]", apply: (chain) => chain.toggleTaskList() },
  { label: "Quote", typed: ">", apply: (chain) => chain.toggleBlockquote() },
  { label: "Code", typed: "```", apply: (chain) => chain.toggleCodeBlock() },
  { label: "Plain text", typed: "", apply: (chain) => chain.clearNodes() },
];

/** How many Notes the Link menu offers at once. */
const MAX_TITLES = 6;

/**
 * The menu for where the caret is now, or null when there is none. `titles`
 * are the Notes that can be linked to, the latest first.
 */
export function menuAt(editor: Editor, titles: string[]): EditorMenu | null {
  const { $from, empty } = editor.state.selection;
  if (!empty || !editor.isFocused || $from.parent.type.spec.code || editor.isActive("code")) {
    return null;
  }
  // One character for each thing that is not text, so places in it match the document's.
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
  const atEnd = $from.parentOffset === $from.parent.content.size;
  const block = $from.parent.type.name === "paragraph" && atEnd ? /^\/(\w*)$/.exec(before) : null;
  const link = /(?<!!)\[\[([^[\]|]*)$/.exec(before);
  const at = /(?<=^|[\s(])@((?!\s)[^@[\]|]{0,40})?$/.exec(before);
  const match = block ?? link ?? at;
  if (match === null) {
    return null;
  }

  const query = match[1] ?? "";
  const from = $from.pos - match[0].length;
  const choices =
    block !== null
      ? blockChoices(query, from, $from.pos)
      : // Only "[[" can name a Note not written yet: an "@" may be just an "@".
        linkChoices(query, from, $from.pos, titles, link !== null);
  if (choices.length === 0) {
    return null;
  }
  const { left, bottom } = editor.view.coordsAtPos(from);
  const label = block === null ? "Link to a Note" : "Turn this line into";
  return { label, query, from, left, top: bottom, choices };
}

function blockChoices(query: string, from: number, to: number): Choice[] {
  return BLOCKS.filter(({ label }) => label.toLowerCase().includes(query.toLowerCase())).map(
    ({ label, typed, apply }) => ({
      label,
      hint: typed,
      apply: (editor) => apply(editor.chain().focus().deleteRange({ from, to })).run(),
    }),
  );
}

function linkChoices(
  query: string,
  from: number,
  to: number,
  titles: string[],
  orNew: boolean,
): Choice[] {
  const key = titleKey(query);
  const linkTo = (title: string) => (editor: Editor) => {
    // Takes the closing brackets too, if they are already there.
    const size = editor.state.doc.content.size;
    const closed = editor.state.doc.textBetween(to, Math.min(to + 2, size)) === "]]";
    editor
      .chain()
      .focus()
      .insertContentAt({ from, to: closed ? to + 2 : to }, { type: "noteLink", attrs: { title } })
      .run();
  };
  const starts = titles.filter((title) => titleKey(title).startsWith(key));
  const holds = titles.filter((title) => !starts.includes(title) && titleKey(title).includes(key));
  const choices = [...starts, ...holds]
    .slice(0, MAX_TITLES)
    .map((title): Choice => ({ label: title, hint: "", apply: linkTo(title) }));
  if (orNew && key !== "" && !titles.some((title) => titleKey(title) === key)) {
    const title = cleanTitle(query);
    choices.push({ label: `“${title}”`, hint: "not written yet", apply: linkTo(title) });
  }
  return choices;
}

export function EditorMenuList({
  menu,
  chosen,
  onChoose,
}: {
  menu: EditorMenu;
  chosen: number;
  onChoose: (index: number) => void;
}) {
  return (
    <div
      role="listbox"
      aria-label={menu.label}
      style={{
        left: `min(${Math.round(menu.left) - 10}px, calc(100vw - 290px))`,
        top: `min(${Math.round(menu.top) + 8}px, calc(100vh - 320px))`,
      }}
      className="fixed z-40 w-[270px] rounded-[14px] bg-popover p-1.5 shadow-[0_14px_44px_var(--panel-shadow)]"
    >
      {menu.choices.map((choice, index) => (
        <button
          key={choice.label}
          type="button"
          role="option"
          aria-selected={index === chosen}
          tabIndex={-1}
          className={cn(
            "flex w-full items-baseline justify-between gap-3 rounded-[9px] px-2.5 py-1.5 text-left text-[15px] text-popover-foreground hover:bg-muted",
            index === chosen && "bg-muted",
          )}
          // Keeps the caret in the Note.
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => onChoose(index)}
        >
          <span className="truncate">{choice.label}</span>
          <span className="shrink-0 text-[13px] text-muted-foreground">{choice.hint}</span>
        </button>
      ))}
    </div>
  );
}
