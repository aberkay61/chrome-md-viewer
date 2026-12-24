import { type Command, EditorState, TextSelection } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import * as commands from '../../src/editor/commands.ts';
import { markdownToBaseline } from '../../src/editor/from-markdown.ts';
import { serializeDoc } from '../../src/editor/serialize.ts';

/** `select`: `[söz]` seçim, `sö|z` imleç. Komutlar sırayla çalışır, belge markdown olarak döner. */
function run(source: string, select: string, ...steps: Command[]) {
  const baseline = markdownToBaseline(source, '\n');
  let state = EditorState.create({ doc: baseline.doc });
  const word = select.replace(/[[\]|]/g, '');
  let at = -1;
  state.doc.descendants((node, pos) => {
    if (at < 0 && node.isText && node.text!.includes(word)) at = pos + node.text!.indexOf(word);
  });
  if (at < 0) throw new Error(`belgede yok: ${word}`);
  const [from, to] = select.startsWith('[') ? [at, at + word.length] : [at + select.indexOf('|'), at + select.indexOf('|')];
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
  let handled = true;
  for (const step of steps) handled = step(state, (tr) => (state = state.apply(tr))) && handled;
  state.doc.check();
  return { state, handled, text: serializeDoc(state.doc, baseline).text };
}

const text = (source: string, select: string, ...steps: Command[]) => run(source, select, ...steps).text;

describe('metin düzeyi ve biçimler', () => {
  it('paragraf başlığa, başlık paragrafa döner', () => {
    expect(text('ab\n', 'a|b', commands.setHeading(2))).toBe('## ab\n');
    expect(text('### ab\n', 'a|b', commands.setHeading(0))).toBe('ab\n');
    expect(text('# ab\n', 'a|b', commands.setHeading(6))).toBe('###### ab\n');
  });

  it.each([
    ['strong', '**orta**'],
    ['em', '*orta*'],
    ['strike', '~~orta~~'],
    ['code', '`orta`'],
  ] as const)('%s açılır ve kapanır', (mark, expected) => {
    expect(text('bir orta son\n', '[orta]', commands.toggleFormat(mark))).toBe(`bir ${expected} son\n`);
    expect(text('bir orta son\n', '[orta]', commands.toggleFormat(mark), commands.toggleFormat(mark))).toBe('bir orta son\n');
  });

  it('bağlantı eklenir, değişir, kaldırılır', () => {
    expect(text('bir orta son\n', '[orta]', commands.setLink('https://a.co'))).toBe('bir [orta](https://a.co) son\n');
    expect(text('a  b\n', 'a | b', commands.setLink('https://a.co'))).toBe('a https://a.co b\n');
    const { state } = run('bir orta son\n', '[orta]', commands.setLink('https://a.co'));
    expect(commands.activeLink(state)).toBe('https://a.co');
    expect(text('bir orta son\n', '[orta]', commands.setLink('https://a.co'), commands.setLink('https://b.co'))).toBe('bir [orta](https://b.co) son\n');
    expect(text('bir orta son\n', '[orta]', commands.setLink('https://a.co'), commands.setLink(null))).toBe('bir orta son\n');
  });

  it('kod bloğu ve alıntı açılır ve kapanır', () => {
    expect(text('ab\n', 'a|b', commands.toggleCodeBlock)).toBe('```\nab\n```\n');
    expect(text('ab\n', 'a|b', commands.toggleCodeBlock, commands.toggleCodeBlock)).toBe('ab\n');
    expect(text('ab\n', 'a|b', commands.toggleBlockquote)).toBe('> ab\n');
    expect(text('> ab\n', 'a|b', commands.toggleBlockquote)).toBe('ab\n');
  });
});

describe('listeler', () => {
  it('paragraf listeye, liste paragrafa döner', () => {
    expect(text('ab\n', 'a|b', commands.toggleList('bullet'))).toBe('- ab\n');
    expect(text('ab\n', 'a|b', commands.toggleList('ordered'))).toBe('1. ab\n');
    expect(text('ab\n', 'a|b', commands.toggleList('task'))).toBe('- [ ] ab\n');
    expect(text('* ab\n', 'a|b', commands.toggleList('bullet'))).toBe('ab\n');
    expect(text('- [ ] ab\n', 'a|b', commands.toggleList('task'))).toBe('ab\n');
  });

  it('liste türü bütün liste için değişir', () => {
    expect(text('- bir\n- iki\n', 'i|ki', commands.toggleList('ordered'))).toBe('1. bir\n2. iki\n');
    expect(text('1. bir\n2. iki\n', 'i|ki', commands.toggleList('task'))).toBe('- [ ] bir\n- [ ] iki\n');
    expect(text('- [x] bir\n- [ ] iki\n', 'i|ki', commands.toggleList('bullet'))).toBe('- bir\n- iki\n');
  });

  it('Enter yeni madde açar; görevde yeni madde işaretsizdir', () => {
    expect(text('- biriki\n', 'biriki|', commands.enter, (s, d) => (d?.(s.tr.insertText('x')), true))).toBe('- biriki\n- x\n');
    expect(text('- [x] biriki\n', 'biriki|', commands.enter, (s, d) => (d?.(s.tr.insertText('x')), true))).toBe('- [x] biriki\n- [ ] x\n');
  });

  it('boş maddede Enter listeden çıkar', () => {
    const { state } = run('- bir\n', 'bir|', commands.enter, commands.enter);
    expect(state.doc.children.map((n) => n.type.name)).toEqual(['bulletList', 'paragraph']);
  });

  it('Tab ve Shift+Tab maddeyi iç içe alır ve çıkarır', () => {
    expect(text('- bir\n- iki\n', 'i|ki', commands.tab)).toBe('- bir\n  - iki\n');
    expect(text('- bir\n  - iki\n', 'i|ki', commands.shiftTab)).toBe('- bir\n- iki\n');
  });

  it('Tab liste dışında da odağı kaçırmaz ama belgeyi değiştirmez', () => {
    expect(run('ab\n', 'a|b', commands.tab)).toMatchObject({ handled: true, text: 'ab\n' });
  });
});

describe('tablo', () => {
  const table = '| a | b |\n|---|---|\n| c | d |\n';
  const cells = (state: EditorState) => state.doc.firstChild!.children.map((r) => r.children.map((c) => c.textContent));

  it('3×3 eklenir, ilk satır başlıktır, imleç ilk hücrededir', () => {
    const { state } = run('ab\n', 'a|b', commands.insertTable);
    const added = state.doc.child(1);
    expect(added.children.map((r) => r.children.map((c) => c.type.name))).toEqual([
      ['table_header', 'table_header', 'table_header'],
      ['table_cell', 'table_cell', 'table_cell'],
      ['table_cell', 'table_cell', 'table_cell'],
    ]);
    expect(state.selection.$from.parent).toBe(added.child(0).child(0));
  });

  /** İmleci `d` hücresine koyar. */
  const inD = (...steps: Command[]) => {
    const baseline = markdownToBaseline(table, '\n');
    let state = EditorState.create({ doc: baseline.doc });
    let at = 0;
    state.doc.descendants((n, pos) => void (n.isText && n.text === 'd' && (at = pos)));
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at + 1)));
    for (const step of steps) step(state, (tr) => (state = state.apply(tr)));
    return state;
  };

  it('satır ve sütun eklenir, silinir', () => {
    expect(cells(inD(commands.addRowAfter))).toEqual([['a', 'b'], ['c', 'd'], ['', '']]);
    expect(cells(inD(commands.addColumnAfter))).toEqual([['a', 'b', ''], ['c', 'd', '']]);
    expect(cells(inD(commands.deleteRow))).toEqual([['a', 'b']]);
    expect(cells(inD(commands.deleteColumn))).toEqual([['a'], ['c']]);
    expect(inD(commands.deleteTable).doc.textContent).toBe('');
  });

  it('hücrede Enter hiçbir şeyi değiştirmez', () => {
    expect(inD(commands.enter).doc.eq(inD().doc)).toBe(true);
  });

  it('Tab sonraki hücreye geçer, son hücrede yeni satır açar', () => {
    const state = inD(commands.shiftTab);
    expect(state.selection.$from.parent.textContent).toBe('c');
    expect(cells(inD(commands.tab))).toEqual([['a', 'b'], ['c', 'd'], ['', '']]);
  });

  it('araç çubuğu tablo içinde olduğunu bilir', () => {
    expect(commands.formats(inD())).toMatchObject({ table: true, list: null });
  });
});

it('etkin biçimler', () => {
  expect(commands.formats(run('## ab\n', 'a|b').state)).toMatchObject({ heading: 2, table: false, blockquote: false });
  expect(commands.formats(run('> - [ ] ab\n', 'a|b').state)).toMatchObject({ heading: 0, list: 'task', blockquote: true });
  expect(commands.formats(run('bir orta son\n', '[orta]', commands.toggleFormat('strong')).state).marks).toEqual(['strong']);
});

it('son blok kod ya da tablo ise altına yazılabilir', () => {
  const { state } = run('```\nab\n```\n', 'a|b', commands.continueBelow);
  expect(state.doc.lastChild!.type.name).toBe('paragraph');
  expect(state.selection.$from.parent).toBe(state.doc.lastChild);
});
