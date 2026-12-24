// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { enrich, type Library } from '../../src/content/rich.ts';
import { createReading } from '../../src/content/reading.ts';

const article = (source: string) => createReading(source, 'file:///C:/a.md', () => true).article;
const library = (): Library => ({
  formula: vi.fn(async () => (tex: string, display: boolean) => {
    if (tex === 'bozuk') throw new Error('anlaşılmadı');
    return document.createTextNode(`[${display ? 'blok' : 'satır'} ${tex}]`);
  }),
  diagram: vi.fn(async () => async (source: string, dark: boolean) => {
    if (source.includes('bozuk')) throw new Error('satır 2');
    return { url: `data:image/svg+xml,${dark ? 'koyu' : 'acik'}`, width: 300, height: 200 };
  }),
});

it('gerekmiyorsa hiçbir kütüphane yüklenmez', async () => {
  const lib = library();
  await enrich(article('# Düz\n\n`kod`\n\n```js\na\n```\n'), lib);
  expect(lib.formula).not.toHaveBeenCalled();
  expect(lib.diagram).not.toHaveBeenCalled();
});

it('formüller yerinde gösterilir', async () => {
  const doc = article('Alan $x^2$ ve $$y$$\n\n$$\nz\n$$\n');
  await enrich(doc, library());
  expect(doc.textContent!.replace(/\s+/g, ' ').trim()).toBe('Alan [satır x^2] ve [blok y] [blok z]');
  expect(doc.querySelector('.mdv-math')!.getAttribute('aria-label')).toBe('x^2');
});

it('çözülemeyen formül kaynak haliyle kalır, nedeni yazar', async () => {
  const doc = article('Bak: $bozuk$ ve $x$\n');
  await enrich(doc, library());
  expect(doc.textContent!.trim()).toBe('Bak: bozuk ve [satır x]');
  expect(doc.querySelector<HTMLElement>('.mdv-math')!.title).toContain('anlaşılmadı');
});

it('diyagram, açık ve koyu tema için resim olur; kaynağı kopyalanabilir', async () => {
  const doc = article('```mermaid\ngraph TD; A-->B\n```\n');
  await enrich(doc, library());
  const images = [...doc.querySelectorAll<HTMLImageElement>('.mdv-diagram img')];
  expect(images.map((i) => [i.className, i.getAttribute('src'), i.width])).toEqual([
    ['mdv-on-light', 'data:image/svg+xml,acik', 300],
    ['mdv-on-dark', 'data:image/svg+xml,koyu', 300],
  ]);
  expect(doc.querySelector('pre')!.hidden).toBe(true);
  expect(doc.querySelector('.mdv-copy')).not.toBeNull();
});

it('çizilemeyen diyagram kod olarak kalır, nedeni altında yazar; ötekiler çizilir', async () => {
  const doc = article('```mermaid\nbozuk\n```\n\n```mermaid\ngraph TD; A-->B\n```\n');
  await enrich(doc, library());
  const [bad, good] = [...doc.querySelectorAll('.mdv-code')];
  expect(bad!.querySelector('pre')!.hidden).toBe(false);
  expect(bad!.querySelector('.mdv-code-note')!.textContent).toContain('satır 2');
  expect(good!.querySelector('.mdv-diagram')).not.toBeNull();
});

it('kütüphane yüklenemezse belge olduğu gibi kalır', async () => {
  const doc = article('$x$\n\n```mermaid\ngraph TD\n```\n');
  await enrich(doc, { formula: async () => Promise.reject(new Error('yok')), diagram: async () => Promise.reject(new Error('yok')) });
  expect(doc.querySelector('pre')!.hidden).toBe(false);
  expect(doc.textContent).toContain('graph TD');
});

it('görev kutusu tıklanınca kaynaktaki yeri bildirilir; kabul edilmezse geri döner', () => {
  const calls: [number, boolean][] = [];
  let accept = true;
  const source = '- [ ] a\n- [x] b\n';
  const { article: doc } = createReading(source, 'file:///C:/a.md', (at, done) => (calls.push([at, done]), accept));
  document.body.append(doc);
  const [a, b] = [...doc.querySelectorAll('input')];
  expect([a!.disabled, a!.getAttribute('aria-label')]).toEqual([false, 'a']);
  a!.click();
  expect([calls, a!.checked]).toEqual([[[2, true]], true]);
  accept = false;
  b!.click();
  expect([calls[1], b!.checked]).toEqual([[source.lastIndexOf('['), false], true]);
});
