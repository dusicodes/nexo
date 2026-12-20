import { InputRule, Node, nodePasteRule } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import StarterKit from "@tiptap/starter-kit";
import { LINK } from "./titles";

/**
 * Whether an address typed or pasted into a Note may become a web link: http
 * or https, or a bare "example.com". Nothing else reads back from Markdown.
 */
export function isWebAddress(address: string): boolean {
  return /^(https?:\/\/|[\w-]+(\.[\w-]+)+([/?#:]|$))/i.test(address);
}

let linksRead = 0;

/** A Link to another Note, `[[Title]]` in Markdown (links.ts), shown as one piece. */
const NoteLink = Node.create({
  name: "noteLink",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes() {
    return {
      title: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-note-link"),
        renderHTML: ({ title }) => ({ "data-note-link": title }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-note-link]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return ["span", { ...HTMLAttributes, role: "link" }, node.attrs.title];
  },
  renderText({ node }) {
    return `[[${node.attrs.title}]]`;
  },
  addInputRules() {
    return [
      new InputRule({
        find: new RegExp(`(?<!!)${LINK}$`),
        handler: ({ state, range, match }) => {
          state.tr.replaceWith(range.from, range.to, this.type.create({ title: match[1].trim() }));
        },
      }),
    ];
  },
  addPasteRules() {
    return [
      nodePasteRule({
        find: new RegExp(`(?<!!)${LINK}`, "g"),
        type: this.type,
        getAttributes: (match) => ({ title: match[1].trim() }),
      }),
    ];
  },
  markdownTokenizer: {
    name: "noteLink",
    level: "inline",
    start: "[[",
    tokenize(source) {
      const match = new RegExp(`^${LINK}`).exec(source);
      return match === null
        ? undefined
        : { type: "noteLink", raw: match[0], title: match[1].trim() };
    },
  },
  // Tiptap's reader gives bold and italic to text only, so a Link is text with
  // a mark until it is done (see parseMarkdown in markdown.ts). Numbered, as
  // the reader joins neighbouring text with the same marks.
  parseMarkdown: (token) => ({
    type: "text",
    text: token.title,
    marks: [{ type: "noteLink", attrs: { number: (linksRead += 1) } }],
  }),
});

/**
 * What a Note's body can hold: two heading levels, bullet and numbered lists,
 * checkboxes, quotes, code, rules, bold, italic, web links and Links to Notes (architecture.md
 * section 6, Notes). The editor and the Markdown reader and writer
 * (markdown.ts) share this list, so neither knows a kind the other does not.
 */
export const noteExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2] },
    underline: false,
    strike: false,
    // It adds an empty last paragraph when the editor is first focused, in the
    // middle of ticking a checkbox, and that first tick is then lost.
    trailingNode: false,
    link: {
      defaultProtocol: "https",
      isAllowedUri: isWebAddress,
      HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" },
    },
  }),
  TaskList,
  TaskItem.configure({ nested: true }),
  NoteLink,
];
