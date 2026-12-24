// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { findAnchor, renderMarkdown } from '../../src/markdown/render.ts';

function render(source: string) {
  const { body, toc } = renderMarkdown(source, 'file:///C:/a/README.md');
  const root = document.createElement('div');
  root.append(body);
  return { root, toc, html: root.innerHTML, $: (s: string) => root.querySelector<HTMLElement>(s) };
}

describe('GitHub tarzı markdown', () => {
  it('tablo hizasıyla birlikte görünür', () => {
    const { $ } = render('| A | B |\n|---|--:|\n| 1 | 2 |\n');
    expect($('tbody td:nth-child(2)')!.textContent).toBe('2');
    expect($('tbody td:nth-child(2)')!.getAttribute('align')).toBe('right');
  });

  it('görev listesi ve üstü çizili', () => {
    const { root, $ } = render('- [x] bitti\n- [ ] ~~kaldı~~\n');
    expect([...root.querySelectorAll('input')].map((i) => i.checked)).toEqual([true, false]);
    expect($('del')!.textContent).toBe('kaldı');
  });

  it('dipnot bağlantısı nota gider, dipnot başlığı içindekilere girmez', () => {
    const { root, toc, $ } = render('Metin[^1]\n\n[^1]: Not metni\n');
    const target = findAnchor(root, $('sup a')!.getAttribute('href')!);
    expect(target!.textContent).toContain('Not metni');
    expect(toc).toEqual([]);
  });

  it('dosya başındaki bilgi bloğu görünmez', () => {
    expect(render('---\ntitle: a\n---\n# B\n').root.textContent!.trim()).toBe('B');
  });

  it('dili bilinen kod renklendirilir, mermaid kod olarak kalır', () => {
    expect(render('```js\nconst a = 1;\n```\n').$('code .hljs-keyword')!.textContent).toBe('const');
    expect(render('```mermaid\ngraph TD; A-->B\n```\n').$('pre code')!.textContent).toBe('graph TD; A-->B\n');
  });
});

it('yüz binlerce satırlık dosya da gösterilir', () => {
  const { root } = render('a\n\n'.repeat(70_000));
  expect(root.childNodes.length).toBeGreaterThan(130_000);
}, 30_000);

describe('görev kutusu kaynaktaki yerini bilir', () => {
  const places = (source: string) =>
    [...render(source).root.querySelectorAll<HTMLElement>('li[data-task]')].map((li) => source.slice(Number(li.dataset.task)).slice(0, 5));

  it.each([
    ['- [ ] a\n- [x] b\n- düz\n', ['[ ] a', '[x] b']],
    ['1) [X] a\n\n   - [ ] b\n', ['[X] a', '[ ] b']],
    ['> * [ ] a\n', ['[ ] a']],
    ['---\nx: 1\n---\r\n\r\n- [ ] a\r\n+ [x] b\r\n', ['[ ] a', '[x] b']],
    ['- a [ ] b\n', []],
  ])('%j', (source, expected) => expect(places(source)).toEqual(expected));
});

it.each(['', '\n\n', '---\na: 1\n---\n'])('gösterilecek bir şey yoksa boş görünür: %j', (source) => {
  expect(render(source).root.textContent!.trim()).toBe('');
});

describe('README içindeki HTML', () => {
  it('ortalanmış başlık, resim ölçüsü ve details korunur', () => {
    const { $ } = render(
      '<div align="center">\n\n# Ad\n\n<img src="logo.png" width="120">\n\n</div>\n\n<details><summary>Aç</summary>\n\n**içerik**\n\n</details>\n',
    );
    expect($('div[align=center] > h1')!.textContent).toBe('Ad');
    expect($('div[align=center] img')!.getAttribute('width')).toBe('120');
    expect($('details strong')!.textContent).toBe('içerik');
  });

  it('göreli resim yolu değişmez, gömülü resim kalır', () => {
    expect(render('![x](img/a%20b.png)').$('img')!.getAttribute('src')).toBe('img/a%20b.png');
    expect(render('![x](data:image/png;base64,AAAA)').$('img')!.getAttribute('src')).toBe('data:image/png;base64,AAAA');
  });
});

describe('güvenlik', () => {
  it.each([
    '<script>alert(1)</script>',
    '<img src="x" onerror="alert(1)">',
    '<a href="javascript:alert(1)">a</a>',
    '[a](javascript:alert(1))',
    '[a](data:text/html,<script>alert(1)</script>)',
    '<iframe src="https://ornek.com"></iframe>',
    '<style>body{display:none}</style>',
    '<form action="https://ornek.com"><button>a</button></form>',
    '<svg><script>alert(1)</script></svg>',
  ])('%s', (source) => {
    const { root } = render(source);
    expect(root.querySelector('script,iframe,style,form,button,svg,[onerror]')).toBeNull();
    expect(root.querySelector('a')?.getAttribute('href') ?? null).toBeNull();
  });
});

describe('ağ paylaşımına bağlantı (oturum bilgisi sızıntısı)', () => {
  it.each([
    '![x](//kotu/x.png)',
    '![x](file://kotu/x.png)',
    '![x](<\\\\\\\\kotu\\x.png>)',
    '<img src="\\\\kotu\\x.png">',
    '<img src="/\\kotu/x.png">',
    '<picture><source srcset="file://kotu/x.png"><img src="a.png"></picture>',
    '<picture><source srcset="//kotu/x.png 2x"><img src="a.png"></picture>',
    '[x](file://kotu/pay)',
    '<a href="\\\\kotu\\pay">x</a>',
  ])('%s', (source) => {
    const { root } = render(source);
    for (const el of root.querySelectorAll('[src],[srcset],[href]')) {
      for (const name of ['src', 'srcset', 'href']) {
        const value = el.getAttribute(name)?.split(' ')[0];
        if (value) expect(new URL(value, 'file:///C:/a/README.md').href).toMatch(/^(https:|file:\/\/\/)/);
      }
    }
  });
});

describe('içindekiler', () => {
  it('başlıkları sırası ve düzeyiyle verir', () => {
    const { toc } = render('# Proje\n\n## Kurulum `npm`\n\n## Kurulum `npm`\n\n#\n');
    expect(toc).toEqual([
      { id: 'proje', text: 'Proje', depth: 1 },
      { id: 'kurulum-npm', text: 'Kurulum npm', depth: 2 },
      { id: 'kurulum-npm-1', text: 'Kurulum npm', depth: 2 },
    ]);
  });

  it('Türkçe başlığa verilen bağlantı başlığı bulur', () => {
    const { root, toc, $ } = render('[git](#kurulum-şekli)\n\n## Kurulum Şekli\n');
    expect(toc[0]!.id).toBe('kurulum-şekli');
    expect(findAnchor(root, $('a')!.getAttribute('href')!)).toBe($('h2'));
  });

  it('elle konmuş <a name> hedefini bulur, bozuk adreste hata vermez', () => {
    const { root, $ } = render('<a name="hedef"></a>\n\nmetin\n');
    expect(findAnchor(root, '#hedef')).toBe($('a'));
    expect(findAnchor(root, '#%E0%A4%A')).toBeNull();
    expect(findAnchor(root, '#')).toBeNull();
  });
});
