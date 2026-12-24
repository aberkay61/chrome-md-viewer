// @vitest-environment jsdom
import fs from 'node:fs';
import { EditorState, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { describe, expect, it } from 'vitest';
import { clipboard } from '../../src/editor/clipboard.ts';
import { markdownToBaseline } from '../../src/editor/from-markdown.ts';
import { serializeDoc } from '../../src/editor/serialize.ts';

const open = (source: string) => {
  const baseline = markdownToBaseline(source, '\n');
  const view = new EditorView(document.createElement('div'), {
    state: EditorState.create({ doc: baseline.doc, plugins: [clipboard()] }),
  });
  return { baseline, view };
};
const paste = (view: EditorView, html: string) => view.pasteHTML(html, new Event('paste') as ClipboardEvent);

/** Seçimi keser; panoya konan HTML'i verir. */
function cut(view: EditorView, from: number, to: number): string {
  view.dispatch(view.state.tr.setSelection(TextSelection.between(view.state.doc.resolve(from), view.state.doc.resolve(to))));
  const { dom } = view.serializeForClipboard(view.state.selection.content());
  view.dispatch(view.state.tr.deleteSelection());
  return dom.innerHTML;
}

const SAMPLES = {
  'kilitli parça ve dipnot': 'Ön <kbd>Ctrl</kbd> tuşu[^1] son\n\n[^1]: Not\n',
  'görev listesi': 'ilk\n\n- [x] bitti\n- [ ] bekliyor\n\nson\n',
  'HTML bloğu': 'ilk\n\n<div align="center">Logo</div>\n\nson\n',
  'kod dili': 'ilk\n\n```python title="a"\nx = 1\n```\n\nson\n',
  'işaretler ve göreli bağlantı': 'ilk\n\n* __a__ _b_ [c](docs/a.md "t")\n\n4) bir\n4) iki\n\nson\n',
  'kısa bağlantı ve resim': 'ilk\n\n[ad][] ![r](img/a.png) <https://a.co> https://b.co\n\nson\n\n[ad]: x.md\n',
};

describe('kesip aynı yere yapıştırınca hiçbir şey değişmez', () => {
  it.each(Object.entries({ ...SAMPLES, 'karma.md': fs.readFileSync('test/fixtures/karma.md', 'utf8') }))('%s', (_, source) => {
    const { baseline, view } = open(source);
    paste(view, cut(view, 1, view.state.doc.content.size - 1));
    expect(view.state.doc.toJSON()).toEqual(baseline.doc.toJSON());
    expect(serializeDoc(view.state.doc, baseline)).toMatchObject({ text: source, faithful: true });
  });
});

it('kesilen bölüm başka yere taşınınca kendi yazımını korur', () => {
  const { baseline, view } = open('ilk\n\n- [x] <kbd>A</kbd>\n\n```js\nb\n```\n\nson\n');
  const html = cut(view, 5, view.state.doc.content.size - 5);
  view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)).split(view.state.doc.content.size - 1));
  paste(view, html);
  const { text } = serializeDoc(view.state.doc, baseline);
  expect(text).toContain('- [x] <kbd>A</kbd>\n\n```js\nb\n```');
  expect(text.indexOf('son')).toBeLessThan(text.indexOf('- [x]'));
});

it('hücreler arası kopyada tablo hizası korunur', () => {
  const { baseline, view } = open('| a | b |\n|:--|--:|\n| c | d |\n\nson\n');
  paste(view, cut(view, 0, view.state.doc.content.size - 1));
  expect(view.state.doc.textContent).toBe(baseline.doc.textContent);
  expect(serializeDoc(view.state.doc, baseline).text).toContain('|:--|--:|');
});

describe('panodaki veri taklit edilmiş ya da bozuksa yalnızca görünen içerik yapışır', () => {
  const forged = (json: unknown) =>
    `<p data-mdv-slice="baska-belge:${encodeURIComponent(typeof json === 'string' ? json : JSON.stringify(json))}">görünen</p>`;
  it.each([
    ['bozuk JSON', '{'],
    ['yanlış biçim', { content: 5, openStart: 'x' }],
    ['bilinmeyen blok', { content: [{ type: 'script' }] }],
    ['izin verilmeyen değer', { content: [{ type: 'heading', attrs: { level: 9 }, content: [{ type: 'text', text: 'x' }] }] }],
    ['olmayacak yapı', { content: [{ type: 'bulletList', content: [{ type: 'paragraph' }] }] }],
    ['açık kenarda olmayacak yapı', { content: [{ type: 'bulletList', content: [{ type: 'paragraph' }, { type: 'paragraph' }] }], openStart: 1, openEnd: 1 }],
    ['kod içinde biçim', { content: [{ type: 'codeBlock', content: [{ type: 'text', text: 'x', marks: [{ type: 'strong' }] }] }], openStart: 1, openEnd: 1 }],
    ['fazla açık kenar', { content: [{ type: 'paragraph' }], openStart: 9, openEnd: 9 }],
  ])('%s', (_, json) => {
    const { view } = open('');
    paste(view, forged(json));
    view.state.doc.check();
    expect(view.state.doc.textContent).toBe('görünen');
  });
});

describe('başka belgeye yapıştırınca', () => {
  it('biçim ve yazım gelir', () => {
    const from = open('- [x] <kbd>A</kbd>\n\n```python\nx = 1\n```\n').view;
    const { baseline, view } = open('');
    paste(view, cut(from, 1, from.state.doc.content.size - 1));
    expect(serializeDoc(view.state.doc, baseline).text.trim()).toBe('- [x] <kbd>A</kbd>\n\n```python\nx = 1\n```');
  });

  it('adla verilen bağlantı ve resim, o belgenin aynı adlı tanımına bağlanmaz', () => {
    const from = open('Bak [belge][1] ve ![logo][2] son\n\n[1]: https://dogru.com "Ad"\n[2]: img/logo.png\n').view;
    const { baseline, view } = open('\n\n[1]: https://yanlis.com\n[2]: yanlis.png\n');
    const html = cut(from, 1, from.state.doc.child(0).nodeSize - 1);
    view.dispatch(view.state.tr.insert(0, view.state.schema.nodes.paragraph!.create()));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    paste(view, html);
    const { text, faithful } = serializeDoc(view.state.doc, baseline);
    expect([text.trim().split('\n')[0], faithful]).toEqual(['Bak [belge](https://dogru.com "Ad") ve ![logo](img/logo.png) son', true]);
  });
});
