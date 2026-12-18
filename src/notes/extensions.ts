import { TaskItem, TaskList } from "@tiptap/extension-list";
import StarterKit from "@tiptap/starter-kit";

/**
 * Whether an address typed or pasted into a Note may become a web link: http
 * or https, or a bare "example.com". Nothing else reads back from Markdown.
 */
export function isWebAddress(address: string): boolean {
  return /^(https?:\/\/|[\w-]+(\.[\w-]+)+([/?#:]|$))/i.test(address);
}

/**
 * What a Note's body can hold: two heading levels, bullet and numbered lists,
 * checkboxes, quotes, code, rules, bold, italic and web links (architecture.md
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
];
