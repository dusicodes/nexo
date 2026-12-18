"use client";

import type { ChainedCommands, Editor } from "@tiptap/react";
import { cn } from "cn";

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

/** An open "/" menu: what follows the slash, and where the line and the caret are. */
export type BlockMenu = { query: string; from: number; to: number; left: number; top: number };

export const blocksFor = ({ query }: BlockMenu) =>
  BLOCKS.filter(({ label }) => label.toLowerCase().includes(query.toLowerCase()));

/** The "/" menu for where the caret is now, or null when the line is not a lone "/word". */
export function blockMenuAt(editor: Editor): BlockMenu | null {
  const { $from, empty } = editor.state.selection;
  if (!empty || $from.parent.type.name !== "paragraph" || !editor.isFocused) {
    return null;
  }
  const match = /^\/(\w*)$/.exec($from.parent.textContent);
  if (match === null || $from.parentOffset !== $from.parent.content.size) {
    return null;
  }
  const { left, bottom } = editor.view.coordsAtPos($from.start());
  return { query: match[1], from: $from.start(), to: $from.pos, left, top: bottom };
}

/** Takes the "/word" out of the line and turns the line into the block. */
export function applyBlock(editor: Editor, menu: BlockMenu, index: number) {
  const block = blocksFor(menu)[index];
  if (block !== undefined) {
    block.apply(editor.chain().focus().deleteRange({ from: menu.from, to: menu.to })).run();
  }
}

export function BlockMenuList({
  menu,
  chosen,
  onChoose,
}: {
  menu: BlockMenu;
  chosen: number;
  onChoose: (index: number) => void;
}) {
  return (
    <div
      role="listbox"
      aria-label="Turn this line into"
      style={{
        left: `min(${Math.round(menu.left) - 10}px, calc(100vw - 250px))`,
        top: `min(${Math.round(menu.top) + 8}px, calc(100vh - 320px))`,
      }}
      className="fixed z-40 w-[230px] rounded-[14px] bg-popover p-1.5 shadow-[0_14px_44px_var(--panel-shadow)]"
    >
      {blocksFor(menu).map((block, index) => (
        <button
          key={block.label}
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
          {block.label}
          <span className="text-[13px] text-muted-foreground">{block.typed}</span>
        </button>
      ))}
    </div>
  );
}
