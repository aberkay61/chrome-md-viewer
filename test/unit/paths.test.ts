import { describe, expect, it } from 'vitest';
import { fileUrlToPath, relativeInside } from '../../src/background/paths.ts';

describe('fileUrlToPath', () => {
  it.each([
    ['file:///C:/Users/a/Downloads/%C3%B6zet%20%232.md#x', 'C:\\Users\\a\\Downloads\\özet #2.md'],
    ['file:///C:/a/README%20(1).md?x=1', 'C:\\a\\README (1).md'],
    ['file:///C:/a/%2520.md', 'C:\\a\\%20.md'],
    ['file://sunucu/pay/a.md', '\\\\sunucu\\pay\\a.md'],
  ])('%s', (url, path) => expect(fileUrlToPath(url)).toBe(path));
});

describe('relativeInside', () => {
  const dir = 'C:\\Users\\a\\Downloads';

  it('içerideki yolu büyük küçük harfe bakmadan bulur', () => {
    expect(relativeInside(dir, 'c:\\users\\a\\downloads\\alt\\X.md')).toBe('alt/X.md');
    expect(relativeInside(dir + '\\', dir + '\\README (1).md')).toBe('README (1).md');
  });

  it('benzer adlı komşu klasör içeride sayılmaz', () => {
    expect(relativeInside(dir, 'C:\\Users\\a\\Downloads2\\x.md')).toBeNull();
    expect(relativeInside(dir, 'C:\\Users\\a\\x.md')).toBeNull();
  });

  it.each(['a%20.md', 'a%b\\x.md', 'a~b.md', 'a\u200db.md', '.gizli.md', 'alt.\\x.md', ' x.md', 'alt \\x.md', '..\\x.md'])(
    'tarayıcının değiştireceği ad güvensizdir: %j',
    (rel) => expect(relativeInside('C:\\D', 'C:\\D\\' + rel)).toBeNull(),
  );
});
