// @vitest-environment jsdom
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { expect, it } from 'vitest';
import { schema } from '../../src/editor/schema.ts';

function paste(html: string) {
  const view = new EditorView(document.createElement('div'), { state: EditorState.create({ schema }) });
  view.pasteHTML(html, new Event('paste') as ClipboardEvent);
  return view;
}

/** ProseMirror'un pano işareti: içeriğin hangi bloklardan geldiğini söyler, her sayfa taklit edebilir. */
const forged = (...context: unknown[]) =>
  `<span data-pm-slice="0 0 ${JSON.stringify(context).replaceAll('"', '&quot;')}">metin</span>`;

it('gerçek pano işareti çalışır', () => {
  expect(paste(forged('heading', { level: 3 })).state.doc.firstChild).toMatchObject({ attrs: { level: 3 } });
});

it.each([
  ['heading', { level: 'tml' }],
  ['heading', { level: 7 }],
  ['heading', { level: ['1'] }],
  ['codeBlock', { lang: { toString: 'x' } }],
  ['rawBlock', { kind: '"><img src=x>' }],
])('taklit edilmiş %s %j belgeye girmez', (type, attrs) => {
  const { state, dom } = paste(forged(type, attrs));
  expect(state.doc.textContent).toBe('metin');
  expect(state.doc.firstChild!.type.name).toBe('paragraph');
  expect(dom.querySelector('html, h7, img')).toBeNull();
});

it('yapıştırılan listenin eksi başlangıç numarası markdown karşılığı olan bir sayıya döner', () => {
  const { state } = paste('<ol start="-4"><li>bir</li></ol>');
  expect(state.doc.firstChild).toMatchObject({ attrs: { start: 1 } });
});
