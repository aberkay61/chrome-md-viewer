// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { TextMap } from '../../src/notes/anchor.ts';

const root = (html: string) => {
  const div = document.createElement('div');
  div.innerHTML = html;
  return div;
};
const map = (html: string) => new TextMap(root(html), '.atla');
/** `word`ün başladığı yer. */
const placeOf = (m: TextMap, word: string, nth = 0) => {
  let at = -1;
  for (let i = 0; i <= nth; i++) at = m.text.indexOf(word, at + 1);
  return m.place(at);
};
const found = (m: TextMap, place: ReturnType<TextMap['place']>, length = 6) => {
  const at = m.find(place);
  return at === null ? null : m.text.slice(at, at + length);
};

describe('metin haritası', () => {
  it('boşlukları ve atlanan öğeleri saymaz', () => {
    expect(map('<p>bir  iki\n üç</p>\n<button class="atla">Kopyala</button><pre>a b</pre>').text).toBe('birikiüçab');
  });

  it('seçimi harf sırasına, sırayı yeniden seçime çevirir', () => {
    const div = root('<p>bir <b>iki</b> üç</p><p>dört</p>');
    const m = new TextMap(div, '.atla');
    const range = document.createRange();
    range.setStart(div.querySelector('b')!.firstChild!, 1);
    range.setEnd(div.lastChild!, 0);
    expect(m.span(range)).toEqual([4, 8]);
    expect(m.range(4, 8)!.toString()).toBe('ki üç');
    expect(m.range(3, 12)!.toString()).toBe('iki üçdört');
  });

  it('boş ya da belge dışındaki seçim null verir', () => {
    const m = map('<p>a b</p>');
    const range = document.createRange();
    range.selectNodeContents(root('<p>x</p>'));
    expect(m.span(range)).toBeNull();
    expect(m.range(2, 2)).toBeNull();
  });
});

describe('belge değişince yer yeniden bulunur', () => {
  const long = '<p>Sensör doğrudan güneş alıyorsa değerler yüksek çıkar.</p><p>Gölgede ve yerden yüksekte ölç.</p>';
  it('önüne metin eklenince', () => {
    const place = placeOf(map(long), 'güneş');
    expect(found(map(`<h1>Yeni başlık</h1>${long}`), place, 5)).toBe('güneş');
  });

  it('yakınındaki bir sözcük değişince', () => {
    const place = placeOf(map(long), 'değerler');
    expect(found(map(long.replace('güneş', 'ışık')), place, 8)).toBe('değerler');
    expect(found(map(long.replace('yüksek çıkar', 'fazla olur')), place, 8)).toBe('değerler');
  });

  it('aynı metin çok kez geçiyorsa sırası en yakın olan', () => {
    const rows = (n: number) => '<li>aynı satır</li>'.repeat(n);
    const place = placeOf(map(rows(40)), 'aynı', 20);
    expect(map(rows(40)).find(place)).toBe(20 * 9);
    expect(map(`<p>x</p>${rows(40)}`).find(place)).toBe(20 * 9 + 1);
  });

  it('metin silinmişse null', () => {
    expect(map('<p>Bambaşka bir belge.</p>').find(placeOf(map(long), 'güneş'))).toBeNull();
  });
});
