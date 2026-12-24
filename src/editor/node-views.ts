import type { Node } from 'prosemirror-model';
import type { EditorView, NodeView, ViewMutationRecord } from 'prosemirror-view';
import { el } from '../content/dom.ts';
import { strings } from '../content/strings.ts';

/** Liste maddesi; görevse tıklanabilir kutusuyla. */
export class ItemView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  private box: HTMLInputElement | null = null;
  private node: Node;

  constructor(node: Node, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    if (node.attrs.checked === null) {
      this.dom = this.contentDOM = el('li');
      return;
    }
    this.box = el('input', { type: 'checkbox', checked: node.attrs.checked, contentEditable: 'false' });
    this.box.addEventListener('change', () => {
      const pos = getPos();
      if (pos === undefined) return;
      view.dispatch(view.state.tr.setNodeMarkup(pos, null, { ...this.node.attrs, checked: this.box!.checked }));
    });
    this.contentDOM = el('div');
    this.dom = el('li', { className: 'task-list-item' }, this.box, this.contentDOM);
  }

  update(node: Node): boolean {
    if (node.type !== this.node.type || (node.attrs.checked === null) !== (this.box === null)) return false;
    this.node = node;
    if (this.box) this.box.checked = node.attrs.checked;
    return true;
  }

  stopEvent(event: Event): boolean {
    return event.target === this.box;
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return mutation.type !== 'selection' && !this.contentDOM.contains(mutation.target);
  }
}

/** Biçimli karşılığı olmayan blok: ne olduğu yazan bir düz metin kutusu. */
export class RawView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;

  constructor(node: Node) {
    const kind: string = node.attrs.kind;
    this.contentDOM = el('code', { spellcheck: false });
    this.dom = el(
      'div',
      { className: 'mdv-raw', attrs: { 'data-kind': kind } },
      el('span', { className: 'mdv-raw-label', textContent: strings.rawKinds[kind] ?? kind, contentEditable: 'false' }),
      el('pre', {}, this.contentDOM),
    );
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return mutation.type !== 'selection' && !this.contentDOM.contains(mutation.target);
  }
}
