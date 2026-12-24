// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { blockToMarkdown, readsAs } from '../../src/editor/to-markdown.ts';
import { markdownToBaseline } from '../../src/editor/from-markdown.ts';
import { serializeDoc } from '../../src/editor/serialize.ts';
import { renderMarkdown } from '../../src/markdown/render.ts';

function formulas(source: string) {
  const root = document.createElement('div');
  root.append(renderMarkdown(source, 'file:///C:/a.md').body);
  return [...root.querySelectorAll('code[class*="language-math"]')].map((c) => [
    c.closest('pre') || c.className.includes('language-math-display') ? 'blok' : 'satır',
    c.textContent!.trim(),
  ]);
}

describe('formüller tanınır', () => {
  it.each([
    ['Alan $\\pi r^2$ olur.', [['satır', '\\pi r^2']]],
    ['($x$, $y$)', [['satır', 'x'], ['satır', 'y']]],
    ['$a_{1}*b*c_{2}$', [['satır', 'a_{1}*b*c_{2}']]],
    ['$$E = mc^2$$', [['blok', 'E = mc^2']]],
    ['$$\nE = mc^2\n$$', [['blok', 'E = mc^2']]],
    ['```math\nE = mc^2\n```', [['blok', 'E = mc^2']]],
    ['- madde $x$\n\n  $$\n  y\n  $$', [['satır', 'x'], ['blok', 'y']]],
  ])('%j', (source, expected) => expect(formulas(source)).toEqual(expected));
});

describe('para ve benzerleri formül sanılmaz', () => {
  it.each([
    'Fiyatı 5$ ile 10$ arasında.',
    '$100 ve $200 ödedim.',
    '$AAPL ile $TSLA yükseldi.',
    '5$-10$ arası',
    'US$5, US$10',
    '\\$x\\$',
    '`$x$`',
    'tek $ işareti',
    '$ x $',
  ])('%j', (source) => expect(formulas(source)).toEqual([]));

  it('formül olmayan metnin biçimi kaybolmaz', () => {
    const root = document.createElement('div');
    root.append(renderMarkdown('$100 **kalın** ve $200', 'file:///C:/a.md').body);
    expect(root.querySelector('strong')!.textContent).toBe('kalın');
  });
});

describe('düzenlerken formül bozulmaz', () => {
  const source = 'Küme $\\{a_1, b_1\\}$ ve $x*y*z$ burada.\n\n$$\n\\int_0^1 x\\,dx\n$$\n\nSon.\n';

  it('satır içi formül tek parça, blok formül metin kutusudur', () => {
    const { doc } = markdownToBaseline(source, '\n');
    const inline = doc.child(0).children.filter((n) => n.type.name === 'rawInline').map((n) => n.attrs.source);
    expect(inline).toEqual(['$\\{a_1, b_1\\}$', '$x*y*z$']);
    expect([doc.child(1).type.name, doc.child(1).attrs.kind]).toEqual(['rawBlock', 'math']);
  });

  it('aynı paragraf değişince formül harfi harfine kalır', () => {
    const baseline = markdownToBaseline(source, '\n');
    const first = baseline.doc.child(0);
    const last = first.lastChild!;
    const changed = first.copy(first.content.replaceChild(first.childCount - 1, last.type.schema.text(' orada değil.')));
    const { text, faithful } = serializeDoc(baseline.doc.copy(baseline.doc.content.replaceChild(0, changed)), baseline);
    expect(text).toContain('Küme $\\{a_1, b_1\\}$ ve $x*y*z$ orada');
    expect(text).toContain('$$\n\\int_0^1 x\\,dx\n$$');
    expect(faithful).toBe(true);
  });

  it('listenin içindeki blok formül de geri okunur', () => {
    const list = markdownToBaseline('- a\n\n  $$\n  x\n  $$\n', '\n').doc.child(0);
    expect(blockToMarkdown(list)).toBe('- a\n\n  $$\n  x\n  $$');
  });
});

describe('düzenlerken yazılan formül', () => {
  const paragraph = (text: string) => {
    const { doc } = markdownToBaseline('x\n', '\n');
    return doc.child(0).copy(doc.child(0).content.replaceChild(0, doc.type.schema.text(text)));
  };
  it.each(['Alan $\\pi r_1^2$ olur', '$$x^2$$', '5$ ile 10$', '$'])('olduğu gibi yazılır: %j', (text) => {
    expect(blockToMarkdown(paragraph(text))).toBe(text);
    expect(readsAs(text, [paragraph(text)], [])).toBe(true);
  });
  it('tek başına $$ satırı, sonrasını formüle çevirmez', () => {
    const baseline = markdownToBaseline('Baş\n\nSon\n', '\n');
    const doc = baseline.doc.copy(baseline.doc.content.addToStart(paragraph('$$')));
    expect(serializeDoc(doc, baseline).faithful).toBe(true);
  });
});
