import { describe, expect, it } from 'vitest';
import { safeSrcset, safeUrl } from '../../src/markdown/safe-url.ts';

const BASE = 'file:///C:/Users/a/Downloads/README.md';
const SHARE = 'file://sunucu/pay/README.md';

describe('safeUrl', () => {
  it.each(['img/a%20b.png', '../a.png', '#baslik', 'https://ornek.com/a.png', 'http://ornek.com', 'diger.md#x'])(
    'olduğu gibi kalır: %s',
    (url) => expect(safeUrl(url, BASE)).toBe(url),
  );

  it.each([
    '\\\\kotu\\x.png', '/\\kotu/x.png', '\\/kotu/x.png', 'file://kotu/x.png', 'file:\\\\kotu\\x.png',
    ' \t\\\\kotu\\x.png', '/\t\\kotu/x.png', 'fi\nle://kotu/x.png', 'http://[bozuk',
  ])('başka bilgisayara bağlanan ya da bozuk adres atılır: %j', (url) => expect(safeUrl(url, BASE)).toBeNull());

  it('protokolsüz web adresi ağ paylaşımı yerine https olur', () => {
    expect(safeUrl('//img.ornek.com/a.png', BASE)).toBe('https://img.ornek.com/a.png');
    expect(safeUrl(' //img.ornek.com/a.png', BASE)).toBe('https://img.ornek.com/a.png');
  });

  it('ağ paylaşımından açılan belge kendi sunucusundaki dosyaları gösterebilir', () => {
    expect(safeUrl('img/a.png', SHARE)).toBe('img/a.png');
    expect(safeUrl('file://baska/a.png', SHARE)).toBeNull();
  });

  it('data: yalnızca resim olabilir', () => {
    expect(safeUrl('data:image/png;base64,AAAA', BASE)).toBe('data:image/png;base64,AAAA');
    expect(safeUrl('data:text/html,x', BASE)).toBeNull();
    expect(safeUrl('javascript:alert(1)', BASE)).toBeNull();
  });
});

describe('safeSrcset', () => {
  it('güvenli adayları ölçüleriyle korur, diğerlerini atar', () => {
    expect(safeSrcset('koyu.png 1x, https://ornek.com/b.png 2x', BASE)).toBe('koyu.png 1x, https://ornek.com/b.png 2x');
    expect(safeSrcset('https://ornek.com/a.png, file://kotu/x.png 2x,\\\\kotu\\y.png 3x', BASE)).toBe('https://ornek.com/a.png');
    expect(safeSrcset('file://kotu/x.png', BASE)).toBeNull();
  });
});
