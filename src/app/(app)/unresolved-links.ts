import { Extension, type Editor } from "@tiptap/react";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { titleKey } from "@/notes/titles";

/**
 * Fades the Links in an editor whose title no Note has. Which ones those are
 * is not part of the body, so they are drawn over it, and drawn again whenever
 * `setTitles` says which titles there are.
 */
export function unresolvedLinks() {
  let titles = new Set<string>();

  const extension = Extension.create({
    name: "unresolvedLinks",
    addProseMirrorPlugins: () => [
      new Plugin({
        props: {
          decorations: ({ doc }) => {
            const faded: Decoration[] = [];
            doc.descendants((node, at) => {
              if (node.type.name === "noteLink" && !titles.has(titleKey(node.attrs.title))) {
                faded.push(
                  Decoration.node(at, at + node.nodeSize, {
                    "data-unresolved": "",
                    title: "Not written yet. Click to start it.",
                  }),
                );
              }
            });
            return DecorationSet.create(doc, faded);
          },
        },
      }),
    ],
  });

  const setTitles = (editor: Editor, present: string[]) => {
    titles = new Set(present.map(titleKey));
    editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
  };

  return { extension, setTitles };
}
