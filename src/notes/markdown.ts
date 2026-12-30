import { getSchema, type JSONContent } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { Node } from "@tiptap/pm/model";
import { Marked, type Tokens } from "marked";
import { noteExtensions } from "./extensions";
import { LINK } from "./titles";

/**
 * Between a Note's stored Markdown (ADR-0004) and the document its editor
 * shows. Within the subset in extensions.ts, Markdown comes back as it was;
 * anything outside it (a table, an image, `[[Title|text]]`) is plain text in the
 * editor and is written back as the same characters.
 *
 * Reading is Tiptap's own, limited to the subset. Writing is ours: Tiptap's
 * writer escapes every `[`, `*`, `_` and `&` in text, and offers no way to
 * change that.
 */

// A marked tokenizer returns false to leave the work to marked itself, and
// undefined for "this is not here", which leaves the characters as text.
const standard = false as const;
const notInSubset = () => undefined;

/**
 * Characters to keep as they are. Tiptap's reader decodes HTML entities in
 * text, so each & is encoded first: an "&amp;" the owner wrote stays "&amp;".
 */
const asText = (raw: string) => ({
  type: "text" as const,
  raw,
  text: raw.replaceAll("&", "&amp;"),
  escaped: false,
});

const marked = new Marked({
  tokenizer: {
    table: notInSubset,
    html: notInSubset,
    tag: notInSubset,
    def: notInSubset,
    reflink: notInSubset,
    del: notInSubset,
    autolink: notInSubset,
    lheading: notInSubset,
    heading: (src) => (/^ {0,3}#{1,2}(?:\s|$)/.test(src) ? standard : undefined),
    link(src) {
      const image = /^!(\[[^\]]*\]\([^)]*\)|\[\[[^[\]\n]+\]\])/.exec(src);
      if (image !== null) {
        // marked takes any inline token here; its types only allow a link or an image.
        return asText(image[0]) as Tokens.Generic as Tokens.Link;
      }
      return /^\[[^\]]*\]\(https?:[^\s)]+\)/i.test(src) ? standard : undefined;
    },
    url: (src) => (/^https?:\/\//.test(src) ? standard : undefined),
    inlineText(src) {
      const match = this.rules.inline.text.exec(src);
      return match === null ? undefined : asText(match[0]);
    },
  },
});

const reader = new MarkdownManager({
  extensions: noteExtensions,
  // MarkdownManager is typed for marked's shared instance; ours is a separate
  // one, so limiting it changes no other use of marked.
  marked: marked as unknown as NonNullable<
    ConstructorParameters<typeof MarkdownManager>[0]
  >["marked"],
});
const schema = getSchema(noteExtensions);

/** Reads a Note's Markdown into an editor document. */
export function parseMarkdown(markdown: string): JSONContent {
  const read = reader.parse(markdown.replace(/\r\n?/g, "\n"));
  return read.content?.length ? withReadLinks(read) : { type: "doc", content: [{ type: "paragraph" }] };
}

/** Makes the Links read as text (extensions.ts) into Links, with the marks they were given. */
function withReadLinks(node: JSONContent): JSONContent {
  if (node.marks?.some((mark) => mark.type === "noteLink")) {
    const marks = node.marks.filter((mark) => mark.type !== "noteLink");
    const link = { type: "noteLink", attrs: { title: node.text } };
    return marks.length === 0 ? link : { ...link, marks };
  }
  return node.content === undefined ? node : { ...node, content: node.content.map(withReadLinks) };
}

/** Writes an editor document as the Markdown to store. */
export function writeMarkdown(doc: JSONContent): string {
  return writeBlocks(doc.content).replace(/^\n+|\n+$/g, "");
}

function writeBlocks(blocks: JSONContent[] = []): string {
  return blocks.map(writeBlock).join("\n\n");
}

function writeBlock(block: JSONContent): string {
  switch (block.type) {
    case "codeBlock": {
      const code = block.content?.[0]?.text ?? "";
      const fence = "`".repeat(Math.max(3, longestRun(code) + 1));
      return `${fence}${block.attrs?.language ?? ""}\n${code}\n${fence}`;
    }
    case "horizontalRule":
      return "---";
    case "blockquote":
      return writeBlocks(block.content)
        .split("\n")
        .map((line) => (line === "" ? ">" : `> ${line}`))
        .join("\n");
    case "bulletList":
      return writeItems(block, () => "- ");
    case "orderedList":
      return writeItems(block, (_, index) => `${(block.attrs?.start ?? 1) + index}. `);
    case "taskList":
      return writeItems(block, (item) => (item.attrs?.checked ? "- [x] " : "- [ ] "));
    default:
      return writeTextBlock(block);
  }
}

function writeItems(list: JSONContent, marker: (item: JSONContent, index: number) => string) {
  return (list.content ?? [])
    .map((item, index) => {
      const mark = marker(item, index);
      const indent = " ".repeat(list.type === "orderedList" ? mark.length : 2);
      const body = (item.content ?? [])
        .map((child, at) => {
          const gap = at === 0 ? "" : child.type?.endsWith("List") ? "\n" : "\n\n";
          return gap + writeBlock(child);
        })
        .join("");
      return mark + body.replace(/\n(?=[^\n])/g, `\n${indent}`);
    })
    .join("\n");
}

/**
 * Writes a paragraph or heading so that it reads back as the same text. Where
 * bold or italic cannot be written as they stand, they first let go of the
 * spaces at their edges (`**b **` is not bold), and then, as the words matter
 * more than the marks, of the pieces of text Markdown cannot mark.
 */
function writeTextBlock(original: JSONContent): string {
  const block = {
    ...original,
    content: original.content?.flatMap(withNoteLinks).map(withWebLinks),
  };
  const content = block.content?.flatMap(withBareSpaces) ?? [];
  const attempts = [
    block,
    { ...block, content },
    ...content.map((_, at) => ({
      ...block,
      content: content.map((node, index) => (index === at ? withoutEmphasis(node) : node)),
    })),
  ];
  for (const attempt of attempts) {
    const written = writeReadable(attempt);
    if (written !== null) {
      return written;
    }
  }
  const bare = { ...block, content: content.map(withoutEmphasis) };
  return writeReadable(bare) ?? writeWith(bare, escapeLineStart);
}

/**
 * The block with no more escaping than it needs: plain, then with inline marks
 * escaped, then with the start of each line escaped too. Null if none of them
 * reads back as the same text.
 */
function writeReadable(block: JSONContent): string | null {
  const wanted = canonical({ type: "doc", content: [block] });
  for (const escape of [plain, escapeInline, escapeLineStart]) {
    const written = writeWith(block, escape);
    if (canonical(parseMarkdown(written)) === wanted) {
      return written;
    }
  }
  return null;
}

function writeWith(block: JSONContent, escape: (text: string) => string): string {
  const prefix = block.type === "heading" ? `${"#".repeat(block.attrs?.level ?? 1)} ` : "";
  return prefix + writeInline(block.content, escape);
}

const isEmphasis = (mark: Mark) => mark.type === "bold" || mark.type === "italic";

function withoutEmphasis(node: JSONContent): JSONContent {
  return { ...node, marks: node.marks?.filter((mark) => !isEmphasis(mark)) };
}

/** Splits the spaces at the edges of bold or italic text off into text without them. */
function withBareSpaces(node: JSONContent): JSONContent[] {
  if (node.text === undefined || !node.marks?.some(isEmphasis)) {
    return [node];
  }
  return node.text
    .split(/(^\s+|\s+$)/)
    .filter((text) => text !== "")
    .map((text) => ({ ...(text.trim() === "" ? withoutEmphasis(node) : node), text }));
}

/**
 * A document as the schema sees it, so two ways of writing the same one
 * compare equal. A bare web address counts as its text, link or not: reading
 * always makes it a link.
 */
function canonical(doc: JSONContent): string {
  return JSON.stringify(Node.fromJSON(schema, withoutBareLinks(doc)).toJSON());
}

function withoutBareLinks(node: JSONContent): JSONContent {
  const content: JSONContent[] = [];
  for (const child of node.content?.map(withoutBareLinks) ?? []) {
    const bare = isBareAddress(child) ? { type: "text", text: child.text } : child;
    const before = content.at(-1);
    if (bare.type === "text" && !bare.marks?.length && before?.type === "text" && !before.marks?.length) {
      before.text = `${before.text}${bare.text}`;
    } else {
      content.push({ ...bare });
    }
  }
  return content.length === 0 ? node : { ...node, content };
}

type Mark = NonNullable<JSONContent["marks"]>[number];

/** Outermost first. Code is written with its text, as nothing nests inside it. */
const MARK_ORDER = ["link", "bold", "italic"];

function writeInline(nodes: JSONContent[] = [], escape: (text: string) => string): string {
  const open: Mark[] = [];
  let out = "";
  const closeTo = (depth: number) => {
    while (open.length > depth) {
      out += closing(open.pop()!);
    }
  };

  for (const node of nodes) {
    if (isBareAddress(node)) {
      closeTo(0);
      out += node.text;
      continue;
    }
    const marks = (node.marks ?? [])
      .filter((mark) => MARK_ORDER.includes(mark.type))
      .sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type));
    let shared = 0;
    while (
      shared < open.length &&
      shared < marks.length &&
      JSON.stringify(open[shared]) === JSON.stringify(marks[shared])
    ) {
      shared += 1;
    }
    closeTo(shared);
    for (const mark of marks.slice(shared)) {
      out += opening(mark);
      open.push(mark);
    }
    out += writeLeaf(node, escape);
  }
  closeTo(0);
  return out;
}

function writeLeaf(node: JSONContent, escape: (text: string) => string): string {
  if (node.type === "hardBreak") {
    return "  \n";
  }
  if (node.type === "noteLink") {
    return `[[${node.attrs?.title}]]`;
  }
  const text = node.text ?? "";
  if (!node.marks?.some((mark) => mark.type === "code")) {
    return escape(text);
  }
  const fence = "`".repeat(longestRun(text) + 1);
  const pad = /^`|`$/.test(text) ? " " : "";
  return fence + pad + text + pad + fence;
}

const opening = (mark: Mark) => (mark.type === "link" ? "[" : mark.type === "bold" ? "**" : "*");
const closing = (mark: Mark) =>
  mark.type === "link" ? `](${mark.attrs?.href})` : mark.type === "bold" ? "**" : "*";

/** A link whose text is its own address is written as the address alone. */
function isBareAddress({ text, marks }: JSONContent): boolean {
  return marks?.length === 1 && marks[0].type === "link" && marks[0].attrs?.href === text;
}

/** Turns `[[Title]]` left in text, as by typing inside brackets, into the Link it reads back as. */
function withNoteLinks(node: JSONContent): JSONContent[] {
  if (node.text === undefined || node.marks?.some((mark) => mark.type === "code")) {
    return [node];
  }
  return node.text
    .split(new RegExp(`(?<!!)${LINK}`))
    .map((text, index): JSONContent =>
      index % 2 === 1
        ? { type: "noteLink", attrs: { title: text.trim() }, marks: node.marks }
        : { ...node, text },
    )
    .filter((part) => part.type === "noteLink" || part.text !== "");
}

/**
 * Makes links readable again from Markdown: brackets and spaces in an address
 * would end one early, and one that is not to the web is left as its text.
 */
function withWebLinks(node: JSONContent): JSONContent {
  const encode = (href: string) =>
    href.replace(/[()\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
  return {
    ...node,
    marks: node.marks
      ?.filter(
        (mark) =>
          mark.type !== "link" ||
          // Nor can a Link to a Note sit inside a link to the web.
          (node.type !== "noteLink" && /^https?:/i.test(String(mark.attrs?.href))),
      )
      .map((mark) =>
        mark.type === "link" && mark.attrs?.href !== node.text
          ? { ...mark, attrs: { ...mark.attrs, href: encode(String(mark.attrs?.href)) } }
          : mark,
      ),
  };
}

const longestRun = (text: string) =>
  Math.max(0, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));

const plain = (text: string) => text;

/** Escapes what could be read as bold, italic, code or a link; `[[Title|text]]` stays as it is. */
const escapeInline = (text: string) =>
  text
    .split(/(\[\[[^[\]]+\|[^[\]]*\]\])/)
    .map((part) => (part.startsWith("[[") ? part : part.replace(/[\\`*_[\]]/g, "\\$&")))
    .join("");

/** Also escapes what would turn a line into a heading, list, quote or rule. */
const escapeLineStart = (text: string) =>
  escapeInline(text)
    .replace(/^(\s*)([#>+-])/gm, "$1\\$2")
    .replace(/^(\s*\d+)([.)])/gm, "$1\\$2");
