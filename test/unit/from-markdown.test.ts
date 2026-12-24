import type { Node } from 'prosemirror-model';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { markdownToBaseline } from '../../src/editor/from-markdown.ts';

const parse = (source: string) => markdownToBaseline(source, '\n');
const first = (source: string) => parse(source).doc.firstChild!;
/** Satır içi içeriği okunur biçimde: `metin{strong}`, `<softBreak>` */
const inline = (node: Node) => {
  const out: string[] = [];
  node.forEach((n) =>
    out.push(
      (n.isText ? n.text! : `<${n.type.name}${n.attrs.source ? ` ${n.attrs.source}` : ''}>`) +
        (n.marks.length ? `{${n.marks.map((m) => m.type.name).join(',')}}` : ''),
    ),
  );
  return out;
};
const types = (node: Node) => {
  const out: string[] = [];
  node.forEach((n) => out.push(n.type.name));
  return out;
};

describe('köşeli parantez ya da vurgu içindeki çıplak adres', () => {
  it.each([
    ['Kaynak: [https://ornek.com]', 'https://ornek.com'],
    ['[ali@ornek.com]', 'ali@ornek.com'],
    ['[www.a.com]', 'www.a.com'],
    ['[https://a.com', 'https://a.com'],
    ['a/www.a.com', 'www.a.com'],
    ['_ali@ornek.com_', 'ali@ornek.com'],
  ])('%s açılır, adres bağlantı olur', (source, address) => {
    const links = first(source).children.filter((c) => c.marks.some((mark) => mark.type.name === 'link'));
    expect(links.map((c) => [c.text, c.marks.find((mark) => mark.type.name === 'link')!.attrs.form])).toEqual([[address, 'literal']]);
  });
});

describe('dosya başındaki çizgi', () => {
  it('kapanmıyorsa bilgi bloğu değildir, sonraki alıntı ve listeler okunur', () => {
    expect(types(parse('---\n\n# a\n\n> b\n\n- c\n').doc)).toEqual(['horizontalRule', 'heading', 'blockquote', 'bulletList']);
    expect(types(parse('---\r\n\r\n> b\r\n').doc)).toEqual(['horizontalRule', 'blockquote']);
  });

  it('kapanıyorsa bilgi bloğudur', () => {
    expect(types(parse('---\na: 1\n---\n\n> b\n').doc)).toEqual(['rawBlock', 'blockquote']);
    expect(types(parse('---\n---').doc)).toEqual(['rawBlock']);
    expect(types(parse('--- \r\na: 1\r\n---\t\r\nb\r\n').doc)).toEqual(['rawBlock', 'paragraph']);
  });
});

describe('kaynak konumları', () => {
  it('her üst düzey blok kendi kaynak dilimini gösterir', () => {
    const source = '---\na: 1\n---\n\n# Başlık\n* x\n* y\n\n\nson ğ\n';
    const { blocks, doc } = parse(source);
    expect(blocks.map((b) => source.slice(b.start, b.end))).toEqual(['---\na: 1\n---', '# Başlık', '* x\n* y', 'son ğ']);
    expect(blocks.map((b) => b.node)).toEqual(doc.children);
  });

  it('boş kaynak tek boş paragraf olur', () => {
    const { doc, blocks } = parse('');
    expect(types(doc)).toEqual(['paragraph']);
    expect(doc.textContent).toBe('');
    expect(blocks).toEqual([]);
  });
});

describe('satır içi', () => {
  it.each(['bir\niki', 'bir\r\niki'])('paragraf içi satır sonu softBreak olur: %j', (source) => {
    expect(inline(first(source))).toEqual(['bir', '<softBreak>', 'iki']);
  });

  it('bilerek konmuş satır sonunun yazımı hatırlanır', () => {
    expect(inline(first('a\\\nb  \nc'))).toEqual(['a', '<hardBreak \\>', 'b', '<hardBreak   >', 'c']);
  });

  it('biçimler', () => {
    expect(inline(first('**a** _b_ ~~c~~ `d` **_e_**'))).toEqual([
      'a{strong}', ' ', 'b{em}', ' ', 'c{strike}', ' ', 'd{code}', ' ', 'e{strong,em}',
    ]);
  });

  it('tanınmayan parçalar yalnızca kendileri kilitlenir', () => {
    expect(inline(first('Bas <kbd>Ctrl</kbd> ya<br>da[^1]\n\n[^1]: n'))).toEqual([
      'Bas ', '<rawInline <kbd>>', 'Ctrl', '<rawInline </kbd>>', ' ya', '<rawInline <br>>', 'da', '<rawInline [^1]>',
    ]);
  });

  it('içi boş bağlantı kaybolmaz', () => {
    expect(inline(first('a [](https://ornek.com) b'))).toEqual(['a ', '<rawInline [](https://ornek.com)>', ' b']);
  });

  it('bağlantının yazım biçimi hatırlanır', () => {
    const source = '[a](u "t") https://b.co <https://c.co> [d][s] [s][] [s]\n\n[S]: https://e.co "E"\n';
    const links: unknown[] = [];
    first(source).forEach((n) => n.marks.forEach((m) => links.push([n.text, m.attrs.form, m.attrs.href, m.attrs.title, m.attrs.ref])));
    expect(links).toEqual([
      ['a', 'inline', 'u', 't', null],
      ['https://b.co', 'literal', 'https://b.co', null, null],
      ['https://c.co', 'autolink', 'https://c.co', null, null],
      ['d', 'full', 'https://e.co', 'E', 's'],
      ['s', 'collapsed', 'https://e.co', 'E', 's'],
      ['s', 'shortcut', 'https://e.co', 'E', 's'],
    ]);
  });

  it('resim, bağlantı içindeyken de resim kalır', () => {
    const image = first('[![rozet](r.svg "t")](https://ornek.com)').firstChild!;
    expect(image.type.name).toBe('image');
    expect(image.attrs).toMatchObject({ src: 'r.svg', alt: 'rozet', title: 't', form: 'inline' });
    expect(image.marks[0]!.attrs.href).toBe('https://ornek.com');
  });
});

describe('bloklar', () => {
  it('liste işareti, numara biçimi ve görev durumu', () => {
    expect(first('* a\n').attrs).toMatchObject({ marker: '*', spread: false });
    expect(first('3) a\n4) b\n').attrs).toMatchObject({ start: 3, delimiter: ')', increment: true });
    expect(first('1. a\n1. b\n').attrs).toMatchObject({ start: 1, delimiter: '.', increment: false });
    expect(first('- a\n\n- b\n').attrs.spread).toBe(true);
    expect(first('- [x] a\n- [ ] b\n- c\n').children.map((i) => i.attrs.checked)).toEqual([true, false, null]);
  });

  it('boş madde ve boş alıntı geçerli kalır', () => {
    expect(first('-\n- a\n').children.map((i) => types(i))).toEqual([['paragraph'], ['paragraph']]);
    expect(types(first('>\n'))).toEqual(['paragraph']);
  });

  it('kısa satırlı tablo boş hücreyle tamamlanır, fazla hücre atılmaz', () => {
    const table = first('| a | b |\n|:--|--:|\n| 1 |\n| 1 | 2 | 3 |\n');
    expect(table.children.map((r) => r.children.map((c) => c.textContent))).toEqual([['a', 'b', ''], ['1', '', ''], ['1', '2', '3']]);
    expect(types(table.child(0))).toEqual(['table_header', 'table_header', 'table_header']);
    expect(table.child(1).children.map((c) => c.attrs.align)).toEqual(['left', 'right', null]);
  });

  it('kod bloğu', () => {
    const code = first('```ts başlık\r\na\r\nb\r\n```');
    expect(code.attrs).toMatchObject({ lang: 'ts', meta: 'başlık' });
    expect(code.textContent).toBe('a\nb');
  });

  it('bilgi bloğu, HTML, bağlantı tanımı ve dipnot metin kutusu olur', () => {
    const { doc } = parse('---\na: 1\n---\n\n<div>\n  x\n</div>\n\n[s]: https://a.co\n\n[^1]: bir\n    iki\n');
    expect(doc.children.map((n) => [n.type.name, n.attrs.kind, n.textContent])).toEqual([
      ['rawBlock', 'yaml', 'a: 1'],
      ['rawBlock', 'html', '<div>\n  x\n</div>'],
      ['rawBlock', 'definition', '[s]: https://a.co'],
      ['rawBlock', 'footnote', '[^1]: bir\n    iki'],
    ]);
  });

  it('alıntı içindeki çok satırlı dipnotta alıntı işareti metne karışmaz', () => {
    expect(first('> [^1]: bir\n>     iki\n').firstChild!.textContent).not.toContain('>');
  });
});

it('gerçekçi belge şemaya uyar', () => {
  const source = fs.readFileSync('test/fixtures/karma.md', 'utf8');
  const { doc, blocks } = parse(source);
  doc.check();
  expect(blocks.length).toBe(doc.childCount);
});
