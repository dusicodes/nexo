"use client";

import { useEffect, useRef, useState } from "react";
import { Placeholder } from "@tiptap/extensions";
import { NodeSelection } from "@tiptap/pm/state";
import { EditorContent, useEditor } from "@tiptap/react";
import { noteExtensions } from "@/notes/extensions";
import { parseMarkdown, writeMarkdown } from "@/notes/markdown";
import { VimMotions, vimKey, type Mode, type RegisterBox } from "@/notes/vim";
import { EditorMenuList, menuAt, type EditorMenu } from "./editor-menu";
import { unresolvedLinks } from "./unresolved-links";

/** Vim's one register, in memory, shared by every Note opened on the page. */
const register: RegisterBox = { current: null };

/**
 * A Note's body, always shown as it reads rather than as Markdown, and handed
 * back as Markdown on every change (ADR-0004). It takes `body` once, when it
 * appears; give it a new key to show another Note.
 */
export function NoteEditor({
  body,
  autoFocus,
  titles,
  linkable,
  onChange,
  onFollow,
  onKeyAfterMenu,
  vim,
  onMode,
}: {
  body: string;
  autoFocus: boolean;
  /** Whether the body takes Vim motions (issue #70); read when the editor appears. */
  vim: boolean;
  /** Vim's mode changed. */
  onMode?: (mode: Mode) => void;
  /** Every title a Note has: a Link to any other is an Unresolved Link. */
  titles: string[];
  /** The titles to offer for a new Link, the latest first. */
  linkable: string[];
  onChange: (body: string) => void;
  /** The owner clicked a Link with this title. */
  onFollow: (title: string) => void;
  /**
   * Sees a key before the editor does, while no menu is open (a menu has its
   * keys first); true if it took the key, as Tab does for a Suggested title.
   */
  onKeyAfterMenu?: (event: React.KeyboardEvent) => boolean;
}) {
  const [opened] = useState(() => parseMarkdown(body));
  // What the editor last said. Opening a Note must not count as changing it,
  // even where it would be written a little differently than it is stored.
  const written = useRef<string | null>(null);
  const [menu, setMenu] = useState<EditorMenu | null>(null);
  const [chosen, setChosen] = useState(0);

  const [unresolved] = useState(unresolvedLinks);
  const [vimOn] = useState(vim);
  const mode = useRef<Mode>("insert");
  // Where a menu was closed with Escape; it stays closed until that place is left.
  const dismissed = useRef<number | null>(null);

  const editor = useEditor({
    extensions: [
      ...noteExtensions,
      unresolved.extension,
      Placeholder.configure({ placeholder: "Start writing…" }),
      ...(vimOn ? [VimMotions.configure({ register })] : []),
    ],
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
      handleClickOn: (_view, _pos, node) => {
        if (node.type.name !== "noteLink") {
          return false;
        }
        onFollow(node.attrs.title);
        return true;
      },
      // A Link reached with the arrow keys is followed with Enter.
      handleKeyDown: ({ state }, event) => {
        const { selection } = state;
        if (
          event.key !== "Enter" ||
          !(selection instanceof NodeSelection) ||
          selection.node.type.name !== "noteLink"
        ) {
          return false;
        }
        onFollow(selection.node.attrs.title);
        return true;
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
      const now = vimKey.getState(editor.state)?.mode ?? "insert";
      if (now !== mode.current) {
        mode.current = now;
        onMode?.(now);
      }
      // The menus open only where typing goes in: never in Vim's Normal or Visual.
      const next = now === "insert" ? menuAt(editor, linkable) : null;
      if (next?.from !== dismissed.current) {
        dismissed.current = null;
        setMenu(next);
      }
    },
    onBlur: () => setMenu(null),
  });

  // As one text, so typing in a Note, which makes the list anew, draws nothing again.
  const titleLines = titles.join("\n");
  useEffect(() => {
    if (editor !== null) {
      unresolved.setTitles(editor, titleLines.split("\n"));
    }
  }, [editor, unresolved, titleLines]);

  // The first choice again whenever what was typed changes.
  const query = menu === null ? null : `${menu.from} ${menu.query}`;
  const [lastQuery, setLastQuery] = useState(query);
  if (query !== lastQuery) {
    setLastQuery(query);
    setChosen(0);
  }

  const choose = (index: number) => {
    if (editor !== null && menu !== null) {
      setMenu(null);
      menu.choices[index]?.apply(editor);
    }
  };

  // Captured, so the menu's keys never reach the editor.
  const onKeyDownCapture = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (menu === null) {
      if (onKeyAfterMenu?.(event)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    const count = menu.choices.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      setChosen((chosen + (event.key === "ArrowDown" ? 1 : count - 1)) % count);
    } else if (event.key === "Enter" || event.key === "Tab") {
      choose(chosen);
    } else if (event.key === "Escape") {
      dismissed.current = menu.from;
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
      {menu !== null && <EditorMenuList menu={menu} chosen={chosen} onChoose={choose} />}
    </div>
  );
}
