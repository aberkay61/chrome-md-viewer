import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { caret, edit } from './edit.e2e.mjs';
import { until } from './harness.mjs';

const button = (label) => `::-p-xpath(//header//button[normalize-space()="${label}"])`;
const visible = (page, selector) => page.$eval(selector, (e) => e.getClientRects().length > 0).catch(() => false);
const text = (page, selector) => page.$eval(selector, (e) => e.innerText.trim()).catch(() => null);
const doc = (page) => text(page, '.mdv-doc');
const read = (file) => fs.readFileSync(file, 'utf8');
/** Yoklama 2 saniyede birdir. */
const soon = (check, message) => until(check, message, 9000);

/** Eklentinin arka planı dosyayı okuyamaz hale gelir; dönen işlev eski haline getirir. */
async function blockReading(browser) {
  const worker = await (await browser.waitForTarget((t) => t.type() === 'service_worker')).worker();
  await worker.evaluate(() => {
    globalThis.realFetch ??= globalThis.fetch;
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  });
  return () => worker.evaluate(() => { globalThis.fetch = globalThis.realFetch; });
}

export const tests = {
  async 'arka plan dosyayı okuyamasa da belge biçimli açılır; okunabilince aslına geçer'({ open, put, browser }) {
    const file = put('basliksiz.md');
    fs.writeFileSync(file, '# Başlık\r\n\r\nİlk **satır**.\r\n');
    await open(put('karma.md')); // arka plan uyansın
    const restore = await blockReading(browser);
    let page;
    try {
      page = await open(file);
      assert.equal(await text(page, '.mdv-doc h1'), 'Başlık');
      assert.equal(await text(page, '.mdv-doc strong'), 'satır');
      assert.match(await text(page, '.mdv-strip'), /Dosyanın aslı okunamıyor/);
    } finally {
      await restore();
    }
    await soon(async () => !(await visible(page, '.mdv-strip')), 'aslı okununca uyarı kalkmadı');
    await edit(page);
    await caret(page, 'p', 'İlk');
    await page.keyboard.type(' yeni');
    await page.click(button('Üstüne kaydet'));
    await until(() => read(file) === '# Başlık\r\n\r\nİlk **satır**. yeni\r\n', 'satır sonları korunmadı');
  },

  async 'silinen dosya açık sayfada kalır, yeni dosyaya kaydedilebilir'({ open, put, browser }) {
    await open(put('karma.md'));
    const file = put('basliksiz.md');
    const restore = await blockReading(browser);
    try {
      const page = await open(file);
      fs.rmSync(file);
      assert.equal(await visible(page, '.mdv-strip ::-p-xpath(.//button[text()="Kaydet"])'), true);
      await edit(page);
      assert.equal(await visible(page, '.ProseMirror'), true);
    } finally {
      await restore();
    }
  },

  async 'başka program değiştirince yeni hali açılır, okunan yer korunur'({ open, put }) {
    const file = put('karma.md');
    const page = await open(file);
    await page.evaluate(() => document.getElementById('ayarlar').scrollIntoView());
    await new Promise((r) => setTimeout(r, 200));
    const top = () => page.evaluate(() => document.getElementById('ayarlar').getBoundingClientRect().top);
    const before = await top();
    fs.writeFileSync(file, read(file).replace('## Kurulum\n', 'Dışarıdan eklendi.\n\nBir tane daha.\n\n## Kurulum\n'));
    await soon(async () => (await doc(page)).includes('Dışarıdan eklendi.'), 'yeni hali açılmadı');
    assert.ok(Math.abs((await top()) - before) < 3, `yer kaydı: ${before} → ${await top()}`);
    assert.match(await text(page, '.mdv-toast'), /başka bir yerde değişti/);
    assert.equal(await visible(page, '.mdv-dirty'), false);
  },

  async 'kaydedilmemiş değişiklik varken sorar; istenmeden hiçbir şey silinmez'({ open, put }) {
    const file = put('basliksiz.md');
    const page = await open(file);
    await edit(page);
    await caret(page, 'p', 'İkinci');
    await page.keyboard.type(' BENİM');
    fs.writeFileSync(file, 'Başkası yazdı.\n');
    await soon(() => visible(page, '.mdv-strip'), 'sorulmadı');
    assert.match(await doc(page), /BENİM/);
    await page.click(button('Benimki kalsın'));
    assert.equal(await visible(page, '.mdv-strip'), false);
    await new Promise((r) => setTimeout(r, 2600));
    assert.equal(await visible(page, '.mdv-strip'), false, 'aynı değişiklik ikinci kez soruldu');
    assert.match(await doc(page), /BENİM/);
    assert.equal(read(file), 'Başkası yazdı.\n');
    fs.writeFileSync(file, 'Yine yazdı.\n');
    await soon(() => visible(page, '.mdv-strip'), 'yeni değişiklik sorulmadı');
    await page.click(button('Yeni halini aç'));
    await until(async () => (await doc(page)) === 'Yine yazdı.', 'yeni hali açılmadı');
    assert.equal(await visible(page, '.ProseMirror'), true, 'düzenleme kapandı');
  },

  async 'kendi kaydımız dışarıdan değişiklik sayılmaz'({ open, put }) {
    const file = put('basliksiz.md');
    const page = await open(file);
    await edit(page);
    await caret(page, 'p', 'İkinci');
    await page.keyboard.type(' bir');
    await page.click(button('Üstüne kaydet'));
    await until(() => / bir/.test(read(file)), 'kaydedilmedi');
    await until(async () => !(await visible(page, '.mdv-dirty')), 'kaydedilmemiş görünüyor');
    await page.keyboard.type(' iki');
    await new Promise((r) => setTimeout(r, 4600));
    assert.equal(await visible(page, '.mdv-strip'), false);
    assert.match(await doc(page), / bir iki/);
  },

  async 'okurken görev kutusu işaretlenir, yalnızca o karakter değişir'({ open, put }) {
    const file = put('karma.md');
    const before = read(file);
    const page = await open(file);
    const boxes = await page.$$('.mdv-doc li[data-task] input');
    assert.equal(boxes.length, 4);
    assert.equal(await visible(page, button('Üstüne kaydet')), false);
    await boxes[3].click();
    assert.equal(read(file), before, 'kaydetmeden yazıldı');
    assert.equal(await visible(page, '.mdv-dirty'), true);
    await page.click(button('Üstüne kaydet'));
    await until(() => read(file) === before.replace('- [ ] Şarj', '- [x] Şarj'), 'beklenen metin yazılmadı');
    await until(async () => !(await visible(page, '.mdv-dirty')), 'kaydedilmemiş görünüyor');
    await (await page.$$('.mdv-doc li[data-task] input'))[3].click();
    await edit(page);
    await page.keyboard.press('Escape');
    await until(async () => !(await visible(page, '.ProseMirror')), 'Esc düzenlemeden çıkarmadı');
    assert.equal(await page.$$eval('.mdv-doc li[data-task] input', (b) => b[3].checked), false, 'işaret kayboldu');
    assert.equal(await visible(page, '.mdv-dirty'), true);
  },

  async 'diyagram ve formül çizilir, bozuk diyagram kod olarak kalır'({ open, put }) {
    const page = await open(put('zengin.md'));
    await soon(() => page.$$eval('.mdv-diagram img', (i) => i.length === 4 && i.every((x) => x.complete && x.naturalWidth > 100)), 'diyagram çizilmedi');
    assert.equal(await page.$$eval('.mdv-math .katex', (k) => k.length), 2);
    assert.match(await doc(page), /fiyatı 5\$ ile 10\$ arasında/);
    await until(() => page.evaluate(() => [...document.fonts].some((f) => f.family.includes('KaTeX') && f.status === 'loaded')), 'formül yazı tipi yüklenmedi');
    assert.match(await text(page, '.mdv-code-note'), /Diyagram çizilemedi/);
    const shown = () => page.$$eval('.mdv-diagram img', (i) => i.filter((x) => x.getClientRects().length).map((x) => x.className));
    const first = await shown();
    await page.click('.mdv-theme');
    assert.notDeepEqual(await shown(), first);
    await page.emulateMediaType('print');
    assert.deepEqual(await shown(), ['mdv-on-light', 'mdv-on-light']);
    await page.emulateMediaType('screen');
    await page.click('.mdv-theme');
  },

  async 'formüllü belge düzenlenip kaydedilince formül ve diyagram aynen kalır'({ open, put }) {
    const file = put('zengin.md');
    const before = read(file);
    const page = await open(file);
    await edit(page);
    await caret(page, 'p', 'Ortalama');
    await page.keyboard.type(' Kolay.');
    await page.click(button('Üstüne kaydet'));
    await until(() => read(file) === before.replace('10$ arasında.', '10$ arasında. Kolay.'), 'beklenen metin yazılmadı');
  },

  async 'çok büyük dosya açılır'({ put, browser }) {
    const file = put('basliksiz.md');
    fs.writeFileSync(file, 'satır metni\n\n'.repeat(70_000));
    const page = await browser.newPage();
    await page.goto(pathToFileURL(file).href);
    await page.waitForSelector('.mdv-doc, .mdv-notice', { timeout: 20_000 });
    assert.equal(await page.evaluate(() => document.querySelectorAll('.mdv-doc p').length), 70_000);
  },
};
