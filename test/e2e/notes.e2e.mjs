import assert from 'node:assert/strict';
import fs from 'node:fs';
import { caret, edit } from './edit.e2e.mjs';
import { until } from './harness.mjs';
import { fakePicker } from './save.e2e.mjs';

const button = (label) => `::-p-xpath(//header//button[normalize-space()="${label}"])`;
const visible = (page, selector) => page.$eval(selector, (e) => e.getClientRects().length > 0).catch(() => false);
const dirty = (page) => visible(page, '.mdv-dirty');
const pen = (page, label) => page.click(`.mdv-pens [aria-label="${label}"]`);
const tool = (page) => page.$eval('.mdv-sheet', (e) => e.dataset.tool ?? null);
/** Boyalı metinler, renge göre. */
const painted = (page, color = 'yellow') =>
  page.evaluate((c) => [...(CSS.highlights.get(`mdv-${c}`) ?? [])].map((r) => r.toString()), color);
const strokes = (page) => page.$$eval('.mdv-ink path', (p) => p.filter((x) => x.style.display !== 'none').length);

async function press(page, ...keys) {
  for (const key of keys.slice(0, -1)) await page.keyboard.down(key);
  await page.keyboard.press(keys.at(-1));
  for (const key of keys.slice(0, -1).reverse()) await page.keyboard.up(key);
}

/** `text`in ekrandaki kutusu. */
const boxOf = (page, text) =>
  page.evaluate((t) => {
    const walker = document.createTreeWalker(document.querySelector('.mdv-doc'), NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = walker.currentNode.data.indexOf(t);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, at);
      range.setEnd(walker.currentNode, at + t.length);
      const r = range.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
    }
  }, text);

async function drag(page, ...points) {
  await page.mouse.move(...points[0]);
  await page.mouse.down();
  for (const point of points.slice(1)) await page.mouse.move(...point, { steps: 5 });
  await page.mouse.up();
}
async function sweep(page, text) {
  const b = await boxOf(page, text);
  await drag(page, [b.left + 1, b.y], [b.right - 1, b.y]);
}
async function circle(page, text) {
  const b = await boxOf(page, text);
  await drag(page, ...Array.from({ length: 24 }, (_, i) => [b.x + (b.right - b.left) * 0.7 * Math.cos(i / 3.6), b.y + 20 * Math.sin(i / 3.6)]));
}
/** Paneldeki kaydırıcıyı gerçek bir sürükleme gibi değiştirir. */
const slide = (page, label, value) =>
  page.$eval(`.mdv-pen-panel input[aria-label="${label}"]`, (input, v) => {
    input.value = v;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));
  }, String(value));
/** Hatırlanan kalemi ilk haline getirir; sonraki testler onunla başlar. */
async function reset(page) {
  if ((await tool(page)) !== 'ink') await pen(page, 'Çiz');
  await pen(page, 'Serbest çizgi');
  await pen(page, 'Kırmızı');
  await slide(page, 'Kalınlık', 2);
  await slide(page, 'Opaklık', 100);
}
/** Çizginin ortasının, sözcüğün ortasına uzaklığı. */
async function offset(page, text) {
  const word = await boxOf(page, text);
  const ink = await page.$eval('.mdv-ink path', (p) => { const r = p.getBoundingClientRect(); return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }; });
  return Math.hypot(ink.x - word.x, ink.y - word.y);
}

export const tests = {
  async 'metin düzenlemeye girmeden boyanır, dosyaya kaydedilir, açınca yerindedir'({ open, put }) {
    const file = put('karma.md');
    const before = fs.readFileSync(file, 'utf8');
    const page = await open(file);
    assert.equal(await visible(page, button('Üstüne kaydet')), false);
    await pen(page, 'Vurgula');
    await sweep(page, 'nem ve ışık');
    await until(async () => (await painted(page))[0] === 'nem ve ışık', 'boyanmadı');
    assert.equal(await dirty(page), true);
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'kaydetmeden dosya değişti');
    await page.click(button('Üstüne kaydet'));
    await until(async () => !(await dirty(page)), 'kaydedilmedi');
    const after = fs.readFileSync(file, 'utf8');
    assert.ok(after.startsWith(before), 'belgenin kendisi değişti');
    assert.match(after.slice(before.length), /^\r?\n<!-- mdv-notes[^>]*-->\r?\n$/);
    assert.equal(await visible(page, button('Üstüne kaydet')), false);
    await page.reload();
    await page.waitForSelector('.mdv-doc');
    assert.deepEqual(await painted(page), ['nem ve ışık']);
    assert.doesNotMatch(await page.$eval('.mdv-doc', (e) => e.textContent), /mdv-notes/);
  },

  async 'önce seçip sonra Vurgula demek de boyar; renk değişir, son renk hatırlanır'({ open, put }) {
    const file = put('karma.md');
    const page = await open(file);
    await sweep(page, 'sıcaklık');
    await pen(page, 'Vurgula');
    assert.deepEqual([await painted(page), await tool(page)], [['sıcaklık'], null]);
    await pen(page, 'Vurgula');
    await pen(page, 'Yeşil');
    await sweep(page, 'rapor verir');
    await until(async () => (await painted(page, 'green'))[0] === 'rapor verir', 'yeşil boyanmadı');
    // Üst üste gelen yerde yeni renk kalır.
    await sweep(page, 'sıcaklık');
    await until(async () => (await painted(page)).length === 0, 'eski renk altta kaldı');
    page.on('dialog', (d) => void d.accept());
    await page.reload();
    await page.waitForSelector('.mdv-doc');
    await pen(page, 'Vurgula');
    assert.equal(await page.$eval('.mdv-swatch[data-color="green"]', (b) => b.getAttribute('aria-pressed')), 'true');
    await pen(page, 'Sarı');
  },

  async 'çizgi, pencere daralınca da sözcüğün üstünde kalır'({ open, put }) {
    const page = await open(put('karma.md'));
    await pen(page, 'Çiz');
    await circle(page, 'kesilirse');
    assert.equal(await strokes(page), 1);
    assert.ok((await offset(page, 'kesilirse')) < 6, 'çizildiği yerde değil');
    await page.setViewport({ width: 620, height: 800 });
    await until(async () => (await offset(page, 'kesilirse')) < 6, 'çizgi sözcükten ayrıldı');
  },

  async 'opaklık, kalınlık, renk ve şekil çizime işler, dosyada kalır ve hatırlanır'({ open, put }) {
    const file = put('karma.md', undefined, 'Çok uzun bir adı olan toplantı notları ve kararlar belgesi.md');
    const page = await open(file);
    // Kaydedilmemiş çizim varken, en dar tek satırlık pencerede bile düğmeler yerinden oynamaz.
    await page.setViewport({ width: 1280, height: 860 });
    await pen(page, 'Vurgula');
    await sweep(page, 'rapor verir');
    await until(() => dirty(page), 'boyanmadı');
    await pen(page, 'Vurgula');
    const place = () => page.$eval('.mdv-pens [aria-label="Çiz"]', (b) => { const r = b.getBoundingClientRect(); return [r.left, r.top]; });
    const before = await place();
    await pen(page, 'Çiz');
    assert.deepEqual(await place(), before);
    await pen(page, 'Dikdörtgen');
    await pen(page, 'Kalınlık ve opaklık');
    await slide(page, 'Kalınlık', 10);
    await slide(page, 'Opaklık', 40);
    await page.click('.mdv-pen-panel input[type="checkbox"]');
    // Esc önce paneli kapatır, araç seçili kalır.
    await page.keyboard.press('Escape');
    assert.deepEqual([await visible(page, '.mdv-pen-panel'), await tool(page)], [false, 'ink']);
    await page.$eval('.mdv-custom input', (input) => { input.value = '#7c3aed'; input.dispatchEvent(new Event('input')); input.dispatchEvent(new Event('change')); });
    const b = await boxOf(page, 'kesilirse');
    await drag(page, [b.right + 8, b.bottom + 6], [b.left - 8, b.top - 6]);
    const drawn = () => page.$eval('.mdv-ink path', (p) => {
      const [s, r] = [getComputedStyle(p), p.getBoundingClientRect()];
      return [p.getAttribute('stroke-width'), s.opacity, s.stroke, s.fill, /^M\S+ \S+H\S+V\S+H\S+Z$/.test(p.getAttribute('d')), Math.round(r.width)];
    });
    const width = Math.round(b.right - b.left) + 16;
    const [stroke, opacity, color, fill, rect, drawnWidth] = await drawn();
    assert.deepEqual([stroke, opacity, color, fill, rect], ['10', '0.4', 'rgb(124, 58, 237)', 'rgb(124, 58, 237)', true]);
    assert.ok(Math.abs(drawnWidth - width) <= 2, `${drawnWidth} / ${width}`);
    const shown = await drawn();
    await page.click(button('Üstüne kaydet'));
    await until(async () => !(await dirty(page)), 'kaydedilmedi');
    await page.reload();
    await page.waitForSelector('.mdv-doc');
    assert.deepEqual(await drawn(), shown);
    assert.ok((await offset(page, 'kesilirse')) < 3, 'yeri değişti');
    await pen(page, 'Çiz');
    assert.deepEqual(
      await page.evaluate(() => [
        document.querySelector('.mdv-pens [aria-label="Dikdörtgen"]').getAttribute('aria-pressed'),
        ...[...document.querySelectorAll('.mdv-pen-panel input')].map((i) => (i.type === 'checkbox' ? i.checked : i.value)),
        document.querySelector('.mdv-custom').hasAttribute('data-on'),
      ]),
      ['true', '10', '40', true, true],
    );
    // Sonraki testler varsayılan kalemle başlasın.
    await pen(page, 'Kalınlık ve opaklık');
    await page.click('.mdv-pen-panel input[type="checkbox"]');
    await page.keyboard.press('Escape');
    await reset(page);
  },

  async 'düz çizgi, ok ve elips çizilir; yanlışlıkla tıklamak iz bırakmaz; panel çizmeye başlayınca kapanır'({ open, put }) {
    const page = await open(put('karma.md'));
    const b = await boxOf(page, 'kesilirse');
    await pen(page, 'Çiz');
    const kinds = { 'Düz çizgi': /^M\S+ \S+L\S+ \S+$/, Ok: /^M\S+ \S+L\S+ \S+M\S+ \S+L\S+ \S+L\S+ \S+$/, Elips: /A.*A.*Z$/ };
    for (const [name, shape] of Object.entries(kinds)) {
      await pen(page, name);
      await page.mouse.click(b.x, b.y);
      await pen(page, 'Kalınlık ve opaklık');
      assert.equal(await visible(page, '.mdv-pen-panel'), true);
      assert.equal(await visible(page, '.mdv-pen-panel input[type="checkbox"]'), name === 'Elips');
      await drag(page, [b.left, b.bottom + 60], [b.right + 60, b.bottom + 110]);
      assert.equal(await visible(page, '.mdv-pen-panel'), false);
      assert.match(await page.$eval('.mdv-ink path:last-child', (p) => p.getAttribute('d')), shape);
    }
    assert.equal(await strokes(page), 3);
    // Shift ile daire.
    await page.keyboard.down('Shift');
    await drag(page, [b.left, b.bottom + 130], [b.left + 80, b.bottom + 150]);
    await page.keyboard.up('Shift');
    const round = await page.$eval('.mdv-ink path:last-child', (p) => { const r = p.getBoundingClientRect(); return Math.abs(r.width - r.height); });
    assert.ok(round < 1, `daire değil: ${round}`);
    // İçi boş elipsin ortası silinmez, kenarı silinir.
    await pen(page, 'Silgi');
    await page.mouse.click(b.left + 40, b.bottom + 170);
    assert.equal(await strokes(page), 4);
    await page.mouse.click(b.left + 40, b.bottom + 130);
    assert.equal(await strokes(page), 3);
    await reset(page);
  },

  async 'silgi çizgiyi ve boyayı siler, Ctrl+Z geri getirir'({ open, put }) {
    const page = await open(put('karma.md'));
    await pen(page, 'Vurgula');
    await sweep(page, 'Sensörleri');
    await until(async () => (await painted(page)).length === 1, 'boyanmadı');
    await pen(page, 'Çiz');
    await circle(page, 'kesilirse');
    await pen(page, 'Silgi');
    const [a, b] = [await boxOf(page, 'kesilirse'), await boxOf(page, 'Sensörleri')];
    await drag(page, [a.x, a.y - 40], [a.x, a.y]);
    assert.equal(await strokes(page), 0);
    await drag(page, [b.x, b.y], [b.x + 2, b.y]);
    assert.deepEqual(await painted(page), []);
    await press(page, 'Control', 'z');
    await press(page, 'Control', 'z');
    assert.deepEqual([await strokes(page), (await painted(page)).length], [1, 1]);
    for (let i = 0; i < 2; i++) await press(page, 'Control', 'z');
    assert.equal(await dirty(page), false, 'hepsi geri alınınca değişiklik kalmamalı');
    await press(page, 'Control', 'y');
    assert.deepEqual([(await painted(page)).length, await dirty(page)], [1, true]);
  },

  async 'düzenlerken çizimler görünür ve metinle birlikte kayar'({ open, put }) {
    const file = put('karma.md');
    const page = await open(file);
    await pen(page, 'Vurgula');
    await sweep(page, 'rapor verir');
    await pen(page, 'Çiz');
    await circle(page, 'kesilirse');
    await edit(page);
    assert.deepEqual([await tool(page), await painted(page)], [null, ['rapor verir']]);
    await caret(page, 'p', 'küçük bir sunucu');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Araya giren yeni bir paragraf.');
    await until(async () => (await offset(page, 'kesilirse')) < 6 && (await painted(page))[0] === 'rapor verir', 'çizim yerinde kalmadı');
    await page.click(button('Üstüne kaydet'));
    await until(async () => !(await dirty(page)), 'kaydedilmedi');
    await page.reload();
    await page.waitForSelector('.mdv-doc');
    assert.match(await page.$eval('.mdv-doc', (e) => e.textContent), /Araya giren/);
    assert.deepEqual(await painted(page), ['rapor verir']);
    assert.ok((await offset(page, 'kesilirse')) < 6);
  },

  async 'düzenlemeden vazgeçince kaydedilmemiş çizimler kaybolmaz'({ open, put }) {
    const page = await open(put('karma.md'));
    await pen(page, 'Vurgula');
    await sweep(page, 'rapor verir');
    await edit(page);
    assert.equal(await visible(page, button('Bitti')), true);
    await caret(page, 'p', 'küçük bir sunucu');
    await page.keyboard.type(' silinecek');
    await page.click(button('Vazgeç'));
    await page.click('::-p-xpath(//dialog//button[normalize-space()="Değişiklikleri sil"])');
    await until(async () => (await page.$('.ProseMirror')) === null, 'okumaya dönmedi');
    assert.deepEqual([await painted(page), await dirty(page)], [['rapor verir'], true]);
  },

  async 'okurken Kaydet çizimleri yeni dosyaya yazar, açık olan dosya değişmez'({ open, put, downloadsDir }) {
    const file = put('basliksiz.md');
    const before = fs.readFileSync(file, 'utf8');
    const copy = `${downloadsDir}/cizimli.md`;
    const page = await open(file);
    await pen(page, 'Vurgula');
    await sweep(page, 'İkinci');
    await until(async () => (await painted(page)).length === 1, 'boyanmadı');
    const picker = await fakePicker(page, 'showSaveFilePicker', copy);
    await page.click(button('Kaydet'));
    await picker.flush();
    await until(async () => !(await dirty(page)), 'kaydedilmedi');
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.match(fs.readFileSync(copy, 'utf8'), /mdv-notes/);
    assert.equal(await visible(page, button('Üstüne kaydet')), true);
  },

  async 'yazdırırken çizgi kâğıttaki yerine kayar'({ open, put }) {
    const page = await open(put('karma.md'));
    await page.setViewport({ width: 1600, height: 900 });
    await pen(page, 'Çiz');
    await circle(page, 'kesilirse');
    // Yazdırma düzeni bir kare beklemeden kurulur; konum da beklemeden doğru olmalı.
    const cdp = await page.createCDPSession();
    await page.evaluate(() => {
      matchMedia('print').addEventListener('change', () => {
        const p = document.querySelector('.mdv-ink path').getBoundingClientRect();
        const h = document.querySelector('.mdv-doc > p').getBoundingClientRect();
        document.documentElement.dataset.printed ??= String(Math.round(p.top - h.top));
      });
    });
    const screen = await page.evaluate(() => Math.round(document.querySelector('.mdv-ink path').getBoundingClientRect().top - document.querySelector('.mdv-doc > p').getBoundingClientRect().top));
    await cdp.send('Page.printToPDF', { paperWidth: 16.7, paperHeight: 11 });
    const printed = await until(() => page.evaluate(() => document.documentElement.dataset.printed), 'yazdırma olayı gelmedi');
    assert.ok(Math.abs(Number(printed) - screen) <= 3, `ekranda ${screen}, kâğıtta ${printed}`);
  },

  async 'kaydedilmemiş çizim varken sekme kapanmadan uyarır'({ open, put }) {
    const page = await open(put('karma.md'));
    let warned = 0;
    page.on('dialog', (d) => { warned++; void d.accept(); });
    await pen(page, 'Çiz');
    await circle(page, 'kesilirse');
    await page.reload();
    assert.equal(warned, 1);
  },

  async 'araç seçiliyken bağlantı açılmaz; araç düğmeleri yerinden oynamaz'({ open, put }) {
    const page = await open(put('karma.md'));
    const left = () => page.$eval('.mdv-pens [aria-label="Vurgula"]', (b) => b.getBoundingClientRect().left);
    const before = await left();
    await pen(page, 'Vurgula');
    assert.equal(await left(), before);
    const link = await boxOf(page, 'kuyrukta');
    await page.mouse.click(link.x, link.y);
    await sweep(page, 'kuyrukta');
    await until(async () => (await painted(page))[0] === 'kuyrukta', 'bağlantı boyanmadı');
    assert.equal(await page.evaluate(() => location.hash), '');
    assert.equal(await left(), before);
  },

  async 'Esc: önce aracı bırakır, değişiklik yoksa düzenlemeden çıkar, varsa sorar'({ open, put }) {
    const page = await open(put('karma.md'));
    await pen(page, 'Çiz');
    await page.keyboard.press('Escape');
    assert.equal(await tool(page), null);
    await edit(page);
    await page.keyboard.press('Escape');
    await until(async () => (await page.$('.ProseMirror')) === null, 'Esc düzenlemeden çıkarmadı');
    assert.equal(await page.$('dialog'), null);
    await edit(page);
    await caret(page, 'td', 'İki ölçüm');
    await page.click('.mdv-tools [aria-label^="Tablo"]');
    await page.keyboard.press('Escape');
    assert.deepEqual([await visible(page, '[role="menu"]'), await visible(page, '.ProseMirror')], [false, true]);
    await page.keyboard.type('x');
    await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[open]');
    await page.keyboard.press('Escape');
    await until(async () => (await page.$('dialog')) === null, 'soru kapanmadı');
    assert.equal(await visible(page, '.ProseMirror'), true);
  },

  async 'belge pencereyi doldurur, içindekiler dardır, gizlenir ve hatırlanır'({ open, put }) {
    const file = put('karma.md');
    const page = await open(file);
    await page.setViewport({ width: 1920, height: 950 });
    const box = (s) => page.$eval(s, (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; });
    const toc = await box('.mdv-toc');
    assert.ok(toc.left === 0 && toc.width <= 200, `içindekiler ${toc.width} piksel`);
    const doc = await box('.mdv-doc');
    assert.ok(doc.width >= 1920 - toc.width - 130, `belge ${doc.width} piksel`);
    assert.equal(await page.$eval('.mdv-doc p', (p) => getComputedStyle(p).fontSize), '15px');
    await page.click('.mdv-contents');
    assert.equal(await visible(page, '.mdv-toc'), false);
    assert.ok((await box('.mdv-doc')).width >= 1780);
    await page.reload();
    await page.waitForSelector('.mdv-doc');
    assert.equal(await visible(page, '.mdv-toc'), false);
    await page.click('.mdv-contents');
    assert.equal(await visible(page, '.mdv-toc'), true);
  },
};
