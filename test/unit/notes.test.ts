import { describe, expect, it } from 'vitest';
import { joinNotes, type Note, splitNotes } from '../../src/notes/notes.ts';

const highlight: Note = { kind: 'highlight', color: 'yellow', from: [3, 'abc', 'def'], to: [6, 'def', 'ghi'] };
const ink: Note = { kind: 'ink', color: 'red', width: 4, at: [0, '', 'abc'], points: [0, 0, 12.5, -3] };
const shape: Note = { ...ink, color: '#7c3aed', opacity: 0.35, shape: 'ellipse', fill: true };
const notes = [highlight, ink, shape];

describe('çizimler dosyanın sonunda görünmez bir yorumda durur', () => {
  it.each([
    ['LF', '# a\n\nb\n', '\n'],
    ['CRLF', '# a\r\n\r\nb\r\n', '\r\n'],
    ['sonda boş satırlar', 'a\n\n\n', '\n'],
    ['boş dosya', '', '\n'],
    ['bilgi bloğu', '---\na: 1\n---\n\nb\n', '\n'],
  ] as const)('eklenip ayrılınca belge birebir aynı kalır: %s', (_, body, eol) => {
    const text = joinNotes(body, notes, eol);
    expect(text.startsWith(body)).toBe(true);
    expect(splitNotes(text)).toEqual({ body, notes });
    if (eol === '\r\n') expect(text.replaceAll('\r\n', '')).not.toContain('\n');
  });

  it('çizim yoksa dosyaya hiçbir şey eklenmez', () => {
    expect(joinNotes('a', [], '\n')).toBe('a');
    expect(splitNotes('a\n')).toEqual({ body: 'a\n', notes: [] });
  });

  it('sonunda satır sonu olmayan dosyada yorum kendi satırında başlar', () => {
    const text = joinNotes('- a', notes, '\n');
    expect(text).toMatch(/^- a\n\n<!-- mdv-notes/);
    expect(splitNotes(text)).toEqual({ body: '- a\n', notes });
  });

  it('alıntılanan metin yorumu erken kapatamaz', () => {
    const tricky: Note = { ...highlight, from: [0, '--><script>', '--!>'], to: [5, '-->', '`'] };
    const text = joinNotes('a\n', [tricky], '\n');
    expect(text.match(/-->|--!>/g)).toEqual(['-->']);
    expect(splitNotes(text).notes).toEqual([tricky]);
  });

  it('başka bir programla yorumun altına yazılan metin kaybolmaz', () => {
    expect(splitNotes(`${joinNotes('a\n', notes, '\n')}\nyeni\n`)).toEqual({ body: 'a\n\nyeni\n', notes });
  });
});

describe('geçersiz veri çizim sayılmaz, metinde olduğu gibi kalır', () => {
  const block = (line: string) => `a\n\n<!-- mdv-notes: x\n${line}\n-->\n`;
  it.each([
    ['bozuk JSON', '{'],
    ['bilinmeyen tür', '{"kind":"script"}'],
    ['bilinmeyen renk', JSON.stringify({ ...ink, color: 'url(x)' })],
    ['sayı olmayan nokta', JSON.stringify({ ...ink, points: [0, 'M0'] })],
    ['tek sayıda koordinat', JSON.stringify({ ...ink, points: [0, 1, 2] })],
    ['aşırı büyük sayı', JSON.stringify({ ...ink, points: [0, 1e300] })],
    ['aşırı kalınlık', JSON.stringify({ ...ink, width: 5000 })],
    ['renk gibi görünen metin', JSON.stringify({ ...ink, color: '#fff;x:url(y)' })],
    ['görünmez opaklık', JSON.stringify({ ...ink, opacity: 0 })],
    ['sayı olmayan opaklık', JSON.stringify({ ...ink, opacity: '1' })],
    ['bilinmeyen şekil', JSON.stringify({ ...ink, shape: 'star' })],
    ['ikiden çok noktalı şekil', JSON.stringify({ ...ink, shape: 'rect', points: [0, 0, 1, 1, 2, 2] })],
    ['listede olmayan vurgu rengi', JSON.stringify({ ...highlight, color: '#7c3aed' })],
    ['bozuk yer', JSON.stringify({ ...highlight, from: [-1, '', ''] })],
  ])('%s', (_, line) => {
    expect(splitNotes(block(line))).toEqual({ body: block(line), notes: [] });
  });

  it('dosyadaki fazladan alanlar taşınmaz', () => {
    expect(splitNotes(block(JSON.stringify({ ...ink, onclick: 'x' }))).notes).toEqual([ink]);
  });
});
