import { Fragment, type Node } from 'prosemirror-model';
import { EditorState, type Transaction } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { type Baseline, markdownToBaseline } from '../../src/editor/from-markdown.ts';
import { schema } from '../../src/editor/schema.ts';
import { serializeDoc } from '../../src/editor/serialize.ts';
import { decodeFile } from '../../src/shared/bytes.ts';

const load = (source: string) => markdownToBaseline(source, decodeFile(new TextEncoder().encode(source)).eol);

function change(baseline: Baseline, edit: (tr: Transaction) => Transaction | void) {
  const state = EditorState.create({ doc: baseline.doc });
  const tr = state.tr;
  edit(tr);
  tr.doc.check();
  return serializeDoc(tr.doc, baseline);
}

function find(doc: Node, needle: string): number {
  let found = -1;
  doc.descendants((node, pos) => {
    const i = node.isText ? node.text!.indexOf(needle) : -1;
    if (found < 0 && i >= 0) found = pos + i;
    return found < 0;
  });
  if (found < 0) throw new Error(`belgede yok: ${needle}`);
  return found;
}

const replaceText = (a: string, b: string) => (tr: Transaction) => {
  const from = find(tr.doc, a);
  // Kullanıcının seçip üzerine yazması gibi: biçim korunur.
  return tr.replaceWith(from, from + a.length, schema.text(b, tr.doc.nodeAt(from)!.marks));
};
const edit = (source: string, a: string, b: string) => {
  const result = change(load(source), replaceText(a, b));
  expect(result.faithful).toBe(true);
  return result.text;
};

/** n'inci üst düzey bloğun başlangıcı. */
const blockPos = (doc: Node, n: number) => doc.children.slice(0, n).reduce((pos, node) => pos + node.nodeSize, 0);

describe('değişiklik yoksa', () => {
  it.each(['', '\n\n', '   \n'])('boş dosya boş kalır: %j', (source) => {
    const baseline = load(source);
    expect(serializeDoc(baseline.doc, baseline).text).toBe(source);
  });
});

describe('tek kelime değişince yalnızca o kelime değişir', () => {
  it.each([
    ['# A\n\n\neski söz\n* x\n', 'boşluklar ve bitişik liste'],
    ['* a\n* eski\n', 'madde işareti'],
    ['1) a\n1) eski\n', 'numara biçimi'],
    ['- a\n  * iç eski\n', 'iç içe farklı işaret'],
    ['- [ ] eski\n- [x] b\n', 'görev'],
    ['bir\neski iki\n', 'elle bölünmüş satır'],
    ['a\r\nb eski\r\n\r\nson\r\n', 'CRLF'],
    ['a\\\neski  \nb\n', 'bilerek konmuş satır sonu'],
    ['Tuş <kbd>Ctrl</kbd> eski[^1]\n\n[^1]: Not\n', 'satır içi HTML ve dipnot'],
    ['Bkz https://ornek.com/a_b ve <https://c.co> eski\n', 'çıplak URL'],
    ['[https://a.co](https://a.co) eski\n', 'metni adres olan bağlantı'],
    ['[site][s] ve [s] ve [s][] eski\n\n[s]: https://ornek.com\n', 'başvurulu bağlantı'],
    ['---\ntitle: eski\n---\n\n# A\n', 'bilgi bloğu'],
    ['<div align="center">\n  <b>eski</b>\n</div>\n\nson\n', 'HTML bloğu'],
    ['_a_ *b* __c__ **d** ~~e~~ `f_g` eski\n', 'biçimlerin yazımı'],
    ['dosya_adi_uzun.js ve [köşeli] ve 2 < 3 & 4, a * b eski\n', 'özel karakterler'],
    ['kaçış \\*burada\\* ve ``çift `tırnak` `` eski\n', 'gereksiz ya da farklı yazılmış kaçışlar'],
    ['Setext eski\n===========\n\nson\n', 'altı çizili başlık'],
    ['    girintili eski\n      kod\n', 'girintili kod'],
    ['satır sonunda boşluk eski   \n\nson\n', 'paragraf sonundaki boşluk'],
    ['[a]: https://eski.co\n\n[a] metni\n', 'bağlantı tanımı'],
    ['| Ad   | Sayı |\n|:-----|-----:|\n| eski | 1    |\n| uzun metin | **2** |\n', 'tablo hücresi'],
    ['+ a\n\n    ek\n\n+ b eski\n   1) c\n', 'alışılmadık girintili liste'],
    ['> alıntı eski\n> devam\n', 'alıntı'],
    ['```js\neski();\n```\n', 'kod'],
    ['eski', 'sonda satır sonu yok'],
    ['\n\neski\n\n\n', 'baştaki ve sondaki boş satırlar'],
  ])('%j (%s)', (source) => expect(edit(source, 'eski', 'yeni')).toBe(source.replace('eski', 'yeni')));

  it('tabloda diğer hücreler, hizalar ve tablo dışı korunur', () => {
    const source = '# T\n\n| Ad | Sayı |\n|:--|--:|\n| eski | 1 |\n| `a\\|b` | **2** |\n\nson\n';
    const text = edit(source, 'eski', 'yeni');
    expect(text.startsWith('# T\n\n|')).toBe(true);
    expect(text.endsWith('|\n\nson\n')).toBe(true);
    const cells = (s: string) => load(s).doc.child(1).children.flatMap((r) => r.children.map((c) => [c.textContent, c.attrs.align]));
    expect(cells(text)).toEqual(cells(source.replace('eski', 'yeni')));
  });
});

it('aynı blokta birden çok yerde değişiklik', () => {
  const source = '| a  | b |\n|---|:-:|\n| bir | iki |\n| üç | dört |\n';
  const { text } = change(load(source), (tr) => {
    replaceText('dört', '4')(tr);
    replaceText('bir', '1')(tr);
  });
  expect(text).toBe(source.replace('dört', '4').replace('bir', '1'));
});

it('aynı kelime birkaç kez geçiyorsa doğru olanı değiştirir', () => {
  const source = '- söz *söz* söz\n- söz `söz`\n';
  const { text } = change(load(source), (tr) => {
    const second = tr.doc.firstChild!.child(0).nodeSize + 1;
    tr.insertText('yeni', second + 2, second + 5);
  });
  expect(text).toBe('- söz *söz* söz\n- yeni `söz`\n');
});

it('uzun tabloda çok tekrarlanan bir hücre değişince yalnızca o hücre değişir', () => {
  const rows = Array.from({ length: 120 }, (_, i) => `| satır ${String(i).padStart(3)} | \`html\` | ${i < 60 ? 'çok uzun bir açıklama metni burada' : 'evet'} |`);
  const source = ['| Ad        | Alan   | Var  |', '|-----------|--------|------|', ...rows, ''].join('\n');
  const { text } = change(load(source), (tr) => {
    const cell = blockPos(tr.doc.firstChild!, 91) + 1 + tr.doc.firstChild!.child(91).child(0).nodeSize + 1;
    tr.insertText('X', cell + 1 + 2);
  });
  expect(text).toBe(source.replace('| satır  90 | `html`', '| satır  90 | `htXml`'));
});

it('bağlantı metni değişince hedefi kaybolmaz, çıplak adres değişince hedefi de değişir', () => {
  expect(edit('[site] a\n\n[site]: https://b.co\n', 'site', 'yer')).toBe('[yer][site] a\n\n[site]: https://b.co\n');
  expect(edit('Bkz https://a.co/x b\n', 'a.co', 'c.co')).toBe('Bkz https://c.co/x b\n');
  expect(edit('Bkz <https://a.co/x> b\n', 'a.co', 'c.co')).toBe('Bkz <https://c.co/x> b\n');
  expect(edit('Bkz https://a.co/x b\n', 'https://a.co/x', 'buraya')).toBe('Bkz [buraya](https://a.co/x) b\n');
});

it('kullanılan bağlantı tanımı silinirse bildirilir', () => {
  const { faithful } = change(load('[a] b\n\nc\n\nd\n\n[a]: https://a.co\n'), (tr) => tr.delete(blockPos(tr.doc, 3), tr.doc.content.size));
  expect(faithful).toBe(false);
});

describe('yapı değişiklikleri', () => {
  it('başlık paragrafa dönünce sonraki metinle birleşmez', () => {
    const { text, faithful } = change(load('# A\nmetin\n'), (tr) => tr.setBlockType(1, 1, schema.nodes.paragraph!));
    expect(text).toBe('A\n\nmetin\n');
    expect(faithful).toBe(true);
  });

  it('iki liste arasındaki paragraf silinince iki liste kalır', () => {
    const baseline = load('- a\n- b\n\norta\n\n- c\n');
    const { text } = change(baseline, (tr) => tr.delete(blockPos(tr.doc, 1), blockPos(tr.doc, 2)));
    expect(text.startsWith('- a\n- b\n\n')).toBe(true);
    expect(load(text).doc.children.map((n) => n.textContent)).toEqual(['ab', 'c']);
  });

  it('araya eklenen ve silinen bloklar komşularını bozmaz', () => {
    const source = '# A\n\n\nbir\n\n\niki\n';
    const added = change(load(source), (tr) => tr.insert(blockPos(tr.doc, 1), schema.nodes.paragraph!.create(null, schema.text('yeni'))));
    expect(added.text).toBe('# A\n\nyeni\n\nbir\n\n\niki\n');
    const removed = change(load(source), (tr) => tr.delete(blockPos(tr.doc, 1), blockPos(tr.doc, 2)));
    expect(removed.text).toBe('# A\n\niki\n');
  });

  it('yeri değişen blok kendi yazımını korur', () => {
    const baseline = load('Setext\n===\n\nson _söz_\n');
    const { text } = change(baseline, (tr) => {
      const heading = tr.doc.child(0);
      tr.delete(0, heading.nodeSize).insert(tr.doc.content.size, heading);
    });
    expect(text).toBe('son _söz_\n\nSetext\n===\n');
  });

  it('her şey silinince dosya boşalır, boş dosyaya yazınca satır sonuyla biter', () => {
    expect(change(load('# A\n\nb\n'), (tr) => tr.delete(0, tr.doc.content.size)).text).toBe('');
    expect(change(load(''), (tr) => tr.insertText('x', 1)).text).toBe('x\n');
    expect(change(load('a'), (tr) => tr.insert(tr.doc.content.size, schema.nodes.paragraph!.create(null, schema.text('b')))).text).toBe('a\n\nb');
  });

  it('boş paragraflar dosyaya yazılmaz', () => {
    const source = '# A\n\nbir\n';
    const { text, faithful } = change(load(source), (tr) => tr.insert(tr.doc.content.size, schema.nodes.paragraph!.create()));
    expect([text, faithful]).toEqual([source, true]);
  });

  it('art arda kayıtlarda her seferinde yalnızca yeni değişiklik yazılır', () => {
    const source = '# A\n\nbir eski\n* x\n\n\nüç   \n';
    const one = change(load(source), replaceText('eski', 'yeni'));
    const two = change(one.baseline, replaceText('üç', 'dört'));
    expect(two.text).toBe('# A\n\nbir yeni\n* x\n\n\ndört   \n');
  });
});

/** n'inci üst düzey bloğu siler. */
const removeBlock = (n: number) => (tr: Transaction) => {
  const from = blockPos(tr.doc, n);
  return tr.delete(from, from + tr.doc.child(n).nodeSize);
};
const insertBlock = (n: number, node: Node) => (tr: Transaction) => tr.insert(blockPos(tr.doc, n), node);
const paragraph = (s: string) => schema.nodes.paragraph!.create(null, schema.text(s));

describe('dokunulmayan bloklar, çevreleri değişince de aynı okunur', () => {
  const list = '  - bir\n  - iki\n  - uc\n';

  it('ilk blok silinince girintili liste iç içe geçmez', () => {
    expect(change(load(`Giris\n\n${list}\nson\n`), removeBlock(0))).toMatchObject({ text: `${list}\nson\n`, faithful: true });
  });

  it('girintili listenin önüne blok eklenince ya da önündeki silinince liste aynı kalır', () => {
    const source = `# Baslik\n\n${list}\nson\n`;
    expect(change(load(source), insertBlock(1, paragraph('Yeni')))).toMatchObject({
      text: `# Baslik\n\nYeni\n\n${list}\nson\n`,
      faithful: true,
    });
    expect(change(load(`a\n\nb\n\n${list}`), removeBlock(1))).toMatchObject({ text: `a\n\n${list}`, faithful: true });
  });

  it('girintili liste taşınıp içinde bir harf değişince yalnızca o harf değişir', () => {
    const { text, faithful } = change(load(`a\n\nb\n\n${list}`), (tr) => {
      removeBlock(1)(tr);
      return replaceText('iki', 'ikiX')(tr);
    });
    expect([text, faithful]).toEqual([`a\n\n${list.replace('iki', 'ikiX')}`, true]);
  });

  it('girintili kod listenin arkasına düşünce listeye karışmaz', () => {
    const { text, faithful } = change(load('- a\n\nara\n\n    kod\n      iki\n\nson\n'), removeBlock(1));
    expect([text, faithful]).toEqual(['- a\n\n```\nkod\n  iki\n```\n\nson\n', true]);
  });

  it('bir blok silinip komşusu düzeltilince komşunun yazımı korunur', () => {
    const table = '| ad | değer |\n|:--|--:|\n| a | eski |\n';
    const { text, faithful } = change(load(`ilk\n\nsilinecek\n\n${table}\nson\n`), (tr) => {
      removeBlock(1)(tr);
      return replaceText('eski', 'yeni')(tr);
    });
    expect([text, faithful]).toEqual([`ilk\n\n${table.replace('eski', 'yeni')}\nson\n`, true]);
    expect(
      change(load('__bir__ a\n\n__iki__ b\n\n__uc__ c\n'), (tr) => {
        removeBlock(0)(tr);
        return replaceText(' c', ' cX')(replaceText(' b', ' bX')(tr) as Transaction);
      }).text,
    ).toBe('__iki__ bX\n\n__uc__ cX\n');
  });

  it('çizgi dosyanın başına gelince bilgi bloğuna dönüşmez', () => {
    const { text, faithful } = change(load('Giris\n\n---\n\nIkinci metin\n\n---\n\nson\n'), removeBlock(0));
    expect([text, faithful]).toEqual(['\n---\n\nIkinci metin\n\n---\n\nson\n', true]);
    expect(load(text).doc.children.map((n) => n.type.name)).toEqual(['horizontalRule', 'paragraph', 'horizontalRule', 'paragraph']);
  });

  it('çizgiyle başlayan dosyaya ikinci çizgi eklenince aradaki metin bilgi bloğuna dönüşmez', () => {
    const { text, faithful } = change(load('---\n\nmetin\n\nbir\n\niki\n'), insertBlock(4, schema.nodes.horizontalRule!.create()));
    expect(faithful).toBe(true);
    expect(load(text).doc.textContent).toBe('metinbiriki');
    expect(load(text).doc.child(0).type.name).toBe('horizontalRule');
  });

  it('gerçek bilgi bloğu dosya başında kalır, boş olanı da silinmez', () => {
    expect(edit('---\na: 1\n---\n\neski\n', 'eski', 'yeni')).toBe('---\na: 1\n---\n\nyeni\n');
    expect(edit('---\n---\n\neski\n', 'eski', 'yeni')).toBe('---\n---\n\nyeni\n');
  });

  it('alıntı ya da liste içindeki tanım silinince onu kullanan metin sessizce bozulmaz', () => {
    const { faithful } = change(load('[x][a]\n\nara\n\nara 2\n\n> [a]: https://a.co\n\nson\n'), removeBlock(3));
    expect(faithful).toBe(false);
    expect(edit('eski [x][a]\n\nara\n\n> [a]: https://a.co\n', 'eski', 'yeni')).toBe('yeni [x][a]\n\nara\n\n> [a]: https://a.co\n');
  });
});

it('köşeli parantez içinde adres yazılınca kaydedilir', () => {
  expect(edit('eski\n', 'eski', 'Kaynak: [https://ornek.com]')).toBe('Kaynak: [https://ornek.com]\n');
});

it('satır içi kod, kaynakta bölünmüş satırın üzerinden geçince tek parça yazılır', () => {
  const { text, faithful } = change(load('bir\niki uc\n'), (tr) => tr.addMark(1, 8, schema.marks.code!.create()));
  expect([text, faithful]).toEqual(['`bir\niki` uc\n', true]);
});

describe('elle yazılan metin', () => {
  const typed = (value: string) => change(load(''), (tr) => tr.insertText(value, 1));

  it.each(['# başlık değil', '- madde değil', '1. sıra değil', '*yıldız*', '<b>etiket</b>', '[a](b)', '> alıntı', '`kod`', '---', 'a\\*b', '&amp;'])(
    'markdown gibi görünse de metin olarak kalır: %s',
    (value) => {
      const { text, faithful } = typed(value);
      expect(faithful).toBe(true);
      const { doc } = load(text);
      expect([doc.childCount, doc.firstChild!.type.name, doc.textContent]).toEqual([1, 'paragraph', value]);
    },
  );

  it('yazılan adres kaçışsız kalır, sondaki boşluk kod olarak yazılmaz', () => {
    expect(typed('Bkz https://ornek.com/a_b?x=1 ').text).toBe('Bkz https://ornek.com/a_b?x=1\n');
  });

  it('kalın yazının kenarındaki boşluk biçimin dışına alınır', () => {
    const strong = [schema.marks.strong!.create()];
    const paragraph = schema.nodes.paragraph!.create(null, [schema.text('a'), schema.text(' kalın ', strong), schema.text('b')]);
    expect(change(load(''), (tr) => tr.replaceWith(0, tr.doc.content.size, paragraph)).text).toBe('a **kalın** b\n');
  });

  it('tablo hücresinde satır sonu <br> olur, dikey çizgi tabloyu bölmez', () => {
    const { text, faithful } = change(load('| a |\n|---|\n| b |\n'), (tr) => {
      const pos = find(tr.doc, 'b') + 1;
      tr.insert(pos, schema.nodes.hardBreak!.create()).insertText('c|d', pos + 1);
    });
    expect(faithful).toBe(true);
    expect(load(text).doc.firstChild!.child(1).textContent).toBe('b<br>c|d');
  });
});

it('ifade edilemeyen düzen bildirilir', () => {
  const baseline = load('---\na: 1\n---\n\nb\n');
  const { faithful } = change(baseline, (tr) => tr.insert(0, schema.nodes.paragraph!.create(null, schema.text('üstte'))));
  expect(faithful).toBe(false);
});

it('kaynakta bulunamayan bir değişiklik, çok düzenlemeli blokta aramayı uzatmaz', () => {
  const source = '- aa aa aa aa\n'.repeat(6) + '- &copy;\n';
  const start = performance.now();
  const { text, faithful } = change(load(source), (tr) => {
    const spots: number[] = [];
    tr.doc.descendants((node, pos) => void (node.isText && spots.push(pos + 1)));
    for (const pos of spots.reverse()) tr.insertText('X', pos);
  });
  expect(performance.now() - start).toBeLessThan(1000);
  expect([faithful, text]).toEqual([true, '- aXa aa aa aa\n'.repeat(6) + '- ©X\n']);
}, 20_000);

it('5000 blokta tek değişiklik 1 saniyeden kısa sürer', () => {
  const source = Array.from({ length: 5000 }, (_, i) => `Paragraf ${i} **kalın** ve [bağlantı](https://ornek.com/${i}).`).join('\n\n') + '\n';
  const baseline = load(source);
  const start = performance.now();
  const { text } = change(baseline, replaceText('Paragraf 2500 ', 'Değişti 2500 '));
  expect(performance.now() - start).toBeLessThan(1000);
  expect(text).toBe(source.replace('Paragraf 2500 ', 'Değişti 2500 '));
});

describe('sonu kapatılmamış kod bloğu', () => {
  const source = 'Baş\n\n```js\nconst a = 1;\n';
  const added = schema.nodes.paragraph!.create(null, schema.text('Yeni'));
  const after = (change: (blocks: Node[]) => Node[]) => {
    const baseline = markdownToBaseline(source, '\n');
    return serializeDoc(baseline.doc.copy(Fragment.from(change([...baseline.doc.children]))), baseline);
  };

  it('arkasına bir şey eklenince kapatılır', () => {
    const { text, faithful } = after((blocks) => [...blocks, added]);
    expect(text).toBe('Baş\n\n```js\nconst a = 1;\n```\n\nYeni\n');
    expect(faithful).toBe(true);
  });

  it('içi de değişmişse yine kapatılır', () => {
    const code = schema.nodes.codeBlock!.create({ lang: 'js', meta: null }, schema.text('const a = 2;'));
    expect(after(([head]) => [head!, code, added]).text).toBe('Baş\n\n```js\nconst a = 2;\n```\n\nYeni\n');
  });

  it('sonda kaldıkça olduğu gibi durur', () => {
    expect(after((blocks) => [added, ...blocks]).text).toBe(`Yeni\n\n${source}`);
  });
});
