import { baseKeymap } from 'prosemirror-commands';
import { gapCursor } from 'prosemirror-gapcursor';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Node } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import { tableEditing } from 'prosemirror-tables';
import { EditorView } from 'prosemirror-view';
import type { TocEntry } from '../markdown/render.ts';
import { clipboard } from './clipboard.ts';
import * as commands from './commands.ts';
import type { Baseline } from './from-markdown.ts';
import { ItemView, RawView } from './node-views.ts';
import { type Serialized, serializeDoc } from './serialize.ts';

export interface Editor {
  view: EditorView;
  /** Son kayıttan (hangi dosyaya olursa olsun) beri değişiklik var mı? */
  isDirty(): boolean;
  /** Açık olan dosyanın diskteki halinden farklı mı? */
  differsFromFile(): boolean;
  serialize(): Serialized;
  /** Açık olan dosyaya yazıldı. */
  markSaved(baseline: Baseline): void;
  /** Yeni bir dosyaya yazıldı; açık olan dosya değişmedi. */
  markCopied(baseline: Baseline): void;
  headings(): TocEntry[];
  /** `headings()` ile aynı sırada. */
  headingElements(): (HTMLElement | null)[];
  /** İmleci ekranda görünen ilk satıra koyar, sayfayı kaydırmaz. */
  focusVisible(): void;
  destroy(): void;
}

/** `onChange` her imleç ve içerik değişikliğinde çağrılır. */
export function createEditor(mount: HTMLElement, baseline: Baseline, onChange: (docChanged: boolean) => void): Editor {
  let file = baseline;
  let saved = baseline.doc;

  const view = new EditorView(mount, {
    state: EditorState.create({
      doc: baseline.doc,
      plugins: [
        history(),
        keymap({
          'Mod-z': undo,
          'Mod-y': redo,
          'Mod-Shift-z': redo,
          'Mod-b': commands.toggleFormat('strong'),
          'Mod-i': commands.toggleFormat('em'),
          'Mod-Shift-x': commands.toggleFormat('strike'),
          Enter: commands.enter,
          'Shift-Enter': commands.insertBreak,
          Tab: commands.tab,
          'Shift-Tab': commands.shiftTab,
        }),
        // Esc'yi sayfa kullanır (düzenlemeden çıkar); editör bloğu seçmesin.
        keymap({ ...baseKeymap, Escape: () => false }),
        clipboard(),
        gapCursor(),
        tableEditing(),
      ],
    }),
    nodeViews: {
      listItem: (node, view, getPos) => new ItemView(node, view, getPos),
      rawBlock: (node) => new RawView(node),
    },
    attributes: { class: 'mdv-doc' },
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      onChange(tr.docChanged);
    },
  });

  let known: { doc: Node; found: { node: Node; pos: number }[] } | null = null;
  /** Her tuşta ve kaydırmada sorulur; belge değişmedikçe yeniden aranmaz. */
  const headingNodes = () => {
    const { doc } = view.state;
    if (known?.doc === doc) return known.found;
    const found: { node: Node; pos: number }[] = [];
    known = { doc, found };
    doc.descendants((node, pos) => {
      if (node.type.name === 'heading' && node.textContent.trim()) found.push({ node, pos });
      return !node.isTextblock;
    });
    return found;
  };

  return {
    view,
    isDirty: () => !view.state.doc.eq(saved),
    differsFromFile: () => !view.state.doc.eq(file.doc),
    serialize: () => serializeDoc(view.state.doc, file),
    markSaved(next) {
      file = next;
      saved = next.doc;
    },
    markCopied(copy) {
      saved = copy.doc;
    },
    headings: () => headingNodes().map(({ node }) => ({ id: '', text: node.textContent.trim(), depth: node.attrs.level })),
    headingElements: () => headingNodes().map(({ pos }) => view.nodeDOM(pos) as HTMLElement | null),
    focusVisible() {
      const box = view.dom.getBoundingClientRect();
      const top = Math.max(box.top, 0) + 130;
      const at = view.posAtCoords({ left: box.left + 4, top: Math.min(top, box.bottom - 4) });
      if (at) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at.pos))));
      view.focus();
    },
    destroy: () => view.destroy(),
  };
}
