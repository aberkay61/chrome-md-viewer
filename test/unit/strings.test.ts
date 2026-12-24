import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pickStrings } from '../../src/shared/strings.ts';

const [tr, en] = [pickStrings('tr'), pickStrings('en')];
const TURKISH = /[çğıöşüÇĞİÖŞÜ]/;

/** Bütün metinler, yollarıyla; parametreli olanlar örnek değerlerle çağrılır. */
function flatten(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value === 'function') return ['line', 'rect', 'x'].map((arg) => [`${path}(${arg})`, value(arg) as string]);
  return Object.entries(value as object).flatMap(([key, child]) => flatten(child, path ? `${path}.${key}` : key));
}

describe('strings', () => {
  it('tarayıcısı Türkçe olan Türkçe, diğer herkes İngilizce görür', () => {
    for (const language of ['tr', 'tr-TR', 'TR']) expect(pickStrings(language)).toBe(tr);
    for (const language of ['en', 'en-US', 'de', 'trv', '']) expect(pickStrings(language)).toBe(en);
  });

  it('iki dilde de aynı metinler var, İngilizcede Türkçe kalmamış', () => {
    expect(flatten(en).map(([path]) => path)).toEqual(flatten(tr).map(([path]) => path));
    expect(flatten(en).filter(([, text]) => TURKISH.test(text))).toEqual([]);
  });

  it('dosyaya yazılan başlık yorumu bozmaz', () => {
    for (const { notesHeader } of [tr, en]) expect(notesHeader).not.toMatch(/[\n>]/);
  });

  it('eklentinin adı ve açıklaması iki dilde de var', () => {
    const [enMessages, trMessages] = ['en', 'tr'].map((l) => JSON.parse(fs.readFileSync(`static/_locales/${l}/messages.json`, 'utf8')));
    expect(Object.keys(enMessages)).toEqual(Object.keys(trMessages));
    expect(JSON.stringify(enMessages)).not.toMatch(TURKISH);
  });
});
