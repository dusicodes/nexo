"use client";

import { useRef, useState } from "react";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor } from "@tiptap/react";
import { noteExtensions } from "@/notes/extensions";
import { parseMarkdown, writeMarkdown } from "@/notes/markdown";
import { applyBlock, blockMenuAt, BlockMenuList, blocksFor, type BlockMenu } from "./block-menu";

/**
 * A Note's body, always shown as it reads rather than as Markdown, and handed
 * back as Markdown on every change (ADR-0004). It takes `body` once, when it
 * appears; give it a new key to show another Note.
 */
export function NoteEditor({
  body,
  autoFocus,
  onChange,
}: {
  body: string;
  autoFocus: boolean;
  onChange: (body: string) => void;
}) {
  const [opened] = useState(() => parseMarkdown(body));
  // What the editor last said. Opening a Note must not count as changing it,
  // even where it would be written a little differently than it is stored.
  const written = useRef<string | null>(null);
  const [menu, setMenu] = useState<BlockMenu | null>(null);
  const [chosen, setChosen] = useState(0);

  const editor = useEditor({
    extensions: [...noteExtensions, Placeholder.configure({ placeholder: "Start writing…" })],
    content: opened,
    autofocus: autoFocus ? "end" : false,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "note-body min-h-[180px] outline-none",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Note body",
      },
    },
    onUpdate: ({ editor }) => {
      const markdown = writeMarkdown(editor.getJSON());
      if (markdown !== (written.current ?? writeMarkdown(opened))) {
        written.current = markdown;
        onChange(markdown);
      }
    },
    onTransaction: ({ editor }) => {
      const next = blockMenuAt(editor);
      setMenu(next !== null && blocksFor(next).length > 0 ? next : null);
    },
    onBlur: () => setMenu(null),
  });

  // The first choice again whenever the word after the slash changes.
  const query = menu?.query ?? null;
  const [lastQuery, setLastQuery] = useState(query);
  if (query !== lastQuery) {
    setLastQuery(query);
    setChosen(0);
  }

  const choose = (index: number) => {
    if (editor !== null && menu !== null) {
      setMenu(null);
      applyBlock(editor, menu, index);
    }
  };

  // Captured, so the menu's keys never reach the editor.
  const onKeyDownCapture = (event: React.KeyboardEvent) => {
    if (menu === null || event.nativeEvent.isComposing) {
      return;
    }
    const count = blocksFor(menu).length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      setChosen((chosen + (event.key === "ArrowDown" ? 1 : count - 1)) % count);
    } else if (event.key === "Enter" || event.key === "Tab") {
      choose(chosen);
    } else if (event.key === "Escape") {
      setMenu(null);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div onKeyDownCapture={onKeyDownCapture}>
      <EditorContent editor={editor} />
      {menu !== null && <BlockMenuList menu={menu} chosen={chosen} onChoose={choose} />}
    </div>
  );
}
