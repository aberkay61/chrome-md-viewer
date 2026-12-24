import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64, decodeFile, encodeFile, fingerprint, sameBytes } from '../../src/shared/bytes.ts';

const utf8 = (s: string) => new TextEncoder().encode(s);
const bytes = (...b: number[]) => new Uint8Array(b);

describe('decodeFile / encodeFile', () => {
  it('UTF-8 dosya gidiş dönüşte birebir aynı kalır', () => {
    const original = utf8('ğüşİı\r\n');
    const file = decodeFile(original);
    expect(file).toEqual({ text: 'ğüşİı\r\n', encoding: 'utf-8', hasBom: false, damaged: false, eol: '\r\n' });
    expect(encodeFile(file.text, file.hasBom)).toEqual(original);
  });

  it("BOM metne karışmaz, yazarken geri gelir", () => {
    const original = bytes(0xef, 0xbb, 0xbf, ...utf8('# ğ\n'));
    const file = decodeFile(original);
    expect(file).toMatchObject({ text: '# ğ\n', encoding: 'utf-8', hasBom: true });
    expect(encodeFile(file.text, true)).toEqual(original);
  });

  it('UTF-8 olmayan dosya windows-1254 olarak okunur', () => {
    expect(decodeFile(bytes(0xfe, 0xfd))).toMatchObject({ text: 'şı', encoding: 'windows-1254', hasBom: false });
  });

  it('birkaç bozuk bayt içeren UTF-8 dosyada Türkçe karakterler bozulmaz, bozukluk bildirilir', () => {
    expect(decodeFile(bytes(...utf8('Türkçe şey '), 0xff))).toMatchObject({ text: 'Türkçe şey \uFFFD', encoding: 'utf-8', damaged: true });
    expect(decodeFile(utf8('Türkçe'))).toMatchObject({ damaged: false });
    // Windows-1254 "ğüşı": yarısı rastlantıyla geçerli görünse de UTF-8 sayılmaz.
    expect(decodeFile(bytes(0xf0, 0xfc, 0xfe, 0xfd))).toMatchObject({ text: 'ğüşı', encoding: 'windows-1254', damaged: false });
  });

  it('UTF-16 BOM tanınır', () => {
    expect(decodeFile(bytes(0xff, 0xfe, 0x41, 0x00))).toMatchObject({ text: 'A', encoding: 'utf-16le', hasBom: true });
    expect(decodeFile(bytes(0xfe, 0xff, 0x01, 0x1f))).toMatchObject({ text: 'ğ', encoding: 'utf-16be', hasBom: true });
  });

  it('karışık satır sonunda çoğunluk seçilir, metin değişmez', () => {
    expect(decodeFile(utf8('a\r\nb\r\nc\n'))).toMatchObject({ text: 'a\r\nb\r\nc\n', eol: '\r\n' });
    expect(decodeFile(utf8('a\nb\nc\r\n')).eol).toBe('\n');
    expect(decodeFile(utf8('tek satır')).eol).toBe('\n');
  });
});

describe('base64 ve karşılaştırma', () => {
  it('büyük veride de gidiş dönüş aynıdır', () => {
    const big = Uint8Array.from({ length: 200_000 }, (_, i) => i % 256);
    expect(sameBytes(base64ToBytes(bytesToBase64(big)), big)).toBe(true);
  });

  it('farklı uzunluk ya da içerik aynı sayılmaz', () => {
    expect(sameBytes(bytes(1, 2), bytes(1, 2))).toBe(true);
    expect(sameBytes(bytes(1, 2), bytes(1, 3))).toBe(false);
    expect(sameBytes(bytes(1, 2), bytes(1, 2, 3))).toBe(false);
  });
});

describe('fingerprint', () => {
  const text = (s: string) => new TextEncoder().encode(s);
  it('aynı içerik aynı, tek harf fark farklı özet verir', () => {
    expect(fingerprint(text('- [ ] iş'))).toBe(fingerprint(text('- [ ] iş')));
    const all = ['', 'a', 'b', 'ab', 'ba', '- [ ] iş', '- [x] iş', 'a\n', 'a\r\n', '\0', '\0\0'].map((s) => fingerprint(text(s)));
    expect(new Set(all).size).toBe(all.length);
  });
});
