import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { until } from './harness.mjs';

const text = (page, selector) => page.$eval(selector, (e) => e.textContent.trim());
const visible = (page, selector) => page.$eval(selector, (e) => e.getClientRects().length > 0).catch(() => false);
const button = (label) => `::-p-xpath(//header//button[normalize-space()="${label}"])`;

export async function edit(page) {
  await page.click(button('Düzenle'));
  await page.waitForSelector('.mdv-editing .ProseMirror');
}

/** İmleci, metni içeren ilk öğenin sonuna koyar. */
export async function caret(page, selector, contains) {
  const handle = await page.evaluateHandle(
    (s, c) => [...document.querySelectorAll(`.ProseMirror ${s}`)].find((e) => e.textContent.includes(c)),
    selector,
    contains,
  );
  await handle.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await handle.click();
  await page.keyboard.press('End');
}

const dirty = (page) => visible(page, '.mdv-dirty');

/** Kullanıcının panosuna dokunmadan keser ya da yapıştırır. */
const clipboardEvent = (page, type, data = {}) =>
  page.evaluate(
    (t, d) => {
      const clipboardData = new DataTransfer();
      for (const [format, value] of Object.entries(d)) clipboardData.setData(format, value);
      document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent(t, { clipboardData, bubbles: true, cancelable: true }));
      return Object.fromEntries([...clipboardData.types].map((format) => [format, clipboardData.getData(format)]));
    },
    type,
    data,
  );

export const tests = {
  async 'belgenin tamamı kesilip geri yapıştırılınca dosyayla aynı kalır'({ open, put }) {
    const page = await open(put('karma.md'));
    await edit(page);
    const before = await text(page, '.ProseMirror');
    await page.focus('.ProseMirror');
    await page.keyboard.down('Control');
    await page.keyboard.press('a');
    await page.keyboard.up('Control');
    const data = await clipboardEvent(page, 'cut');
    await until(async () => (await text(page, '.ProseMirror')) === '' && dirty(page), 'kesilmedi');
    await clipboardEvent(page, 'paste', data);
    await until(async () => (await text(page, '.ProseMirror')) === before, 'metin geri gelmedi');
    await until(async () => !(await dirty(page)), 'yapıştırılan içerik dosyadakiyle aynı değil');
  },

  async '1500 başlıklı belgede yazmak takılmaz'({ open, downloadsDir }) {
    const file = path.join(downloadsDir, 'cok-baslik.md');
    fs.writeFileSync(file, Array.from({ length: 1500 }, (_, i) => `## Başlık ${i}\n\nParagraf ${i}\n`).join('\n'));
    const page = await open(file);
    await edit(page);
    await caret(page, 'p', 'Paragraf 0');
    const start = performance.now();
    await page.keyboard.type('x'.repeat(20));
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const perKey = (performance.now() - start) / 20;
    assert.equal(await text(page, '.ProseMirror p'), `Paragraf 0${'x'.repeat(20)}`);
    assert.ok(perKey < 100, `tuş başına ${Math.round(perKey)} ms`);
  },

  async 'Düzenle belgenin tamamını düzenlenir yapar, ekrandaki yer değişmez'({ open, put }) {
    const page = await open(put('karma.md'));
    await page.evaluate(() => document.getElementById('ayarlar').scrollIntoView());
    const top = (scope) => page.evaluate((s) => [...document.querySelectorAll(`${s} h2`)].find((h) => h.textContent === 'Ayarlar').getBoundingClientRect().top, scope);
    const before = await top('.mdv-doc');
    await edit(page);
    const after = await top('.ProseMirror');
    assert.ok(Math.abs(after - before) <= 40, `başlık ${before} → ${after}`);
    assert.equal(await page.$eval('.ProseMirror', (e) => e.isContentEditable), true);
    assert.equal(await page.$$eval('.ProseMirror table tr', (r) => r.length), 4);
    assert.doesNotMatch(await text(page, '.ProseMirror h2'), /#/);
    assert.equal(await page.$$eval('.ProseMirror .mdv-tight > li > p', (p) => p.every((x) => getComputedStyle(x).marginBottom === '0px')), true);
  },

  async 'değişiklik işareti yazınca çıkar, geri alınca kaybolur'({ open, put }) {
    const page = await open(put('basliksiz.md'));
    await edit(page);
    assert.equal(await dirty(page), false);
    assert.equal(await visible(page, button('Bitti')), true);
    await caret(page, 'p', 'İkinci');
    await page.keyboard.type(' ek');
    await until(() => dirty(page), 'işaret çıkmadı');
    assert.equal(await visible(page, button('Vazgeç')), true);
    assert.equal(await visible(page, button('Bitti')), false);
    await page.keyboard.down('Control');
    await page.keyboard.press('z');
    await page.keyboard.up('Control');
    await until(async () => !(await dirty(page)), 'işaret kaybolmadı');
    await page.click(button('Bitti'));
    await page.waitForSelector('.mdv-doc');
    assert.equal(await page.$('.ProseMirror'), null);
  },

  async 'Vazgeç sorar, onaylanınca değişiklikler silinir'({ open, put }) {
    const file = put('basliksiz.md');
    const page = await open(file);
    await edit(page);
    await caret(page, 'p', 'İkinci');
    await page.keyboard.type(' SİLİNECEK');
    const choose = async (label) => {
      await page.click(button('Vazgeç'));
      await page.waitForSelector('dialog[open]');
      assert.match(await text(page, 'dialog'), /Kaydedilmemiş değişiklikler silinsin mi\?/);
      await page.click(`::-p-xpath(//dialog//button[normalize-space()="${label}"])`);
    };
    await choose('Düzenlemeye dön');
    assert.match(await text(page, '.ProseMirror'), /SİLİNECEK/);
    await page.click(button('Vazgeç'));
    await page.waitForSelector('dialog[open]');
    await page.keyboard.press('Escape');
    await until(async () => !(await page.$('dialog')), 'Esc pencereyi kapatmadı');
    assert.match(await text(page, '.ProseMirror'), /SİLİNECEK/);
    await choose('Değişiklikleri sil');
    await page.waitForSelector('.mdv-doc');
    assert.doesNotMatch(await text(page, '.mdv-doc'), /SİLİNECEK/);
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /SİLİNECEK/);
  },

  async 'kaydedilmemiş değişiklik varken sekme kapanmadan uyarır'({ open, put }) {
    const page = await open(put('basliksiz.md'));
    let warned = 0;
    page.on('dialog', (d) => { warned++; void d.accept(); });
    await edit(page);
    await page.reload();
    await page.waitForSelector('.mdv-doc');
    assert.equal(warned, 0, 'değişiklik yokken uyardı');
    await edit(page);
    await caret(page, 'p', 'İkinci');
    await page.keyboard.type('x');
    await page.reload();
    assert.equal(warned, 1);
  },

  async 'HTML ve bilgi bloğu metin kutusunda, küçük parçalar kilitli'({ open, put }) {
    const page = await open(put('karma.md'));
    await edit(page);
    assert.match(await text(page, '.mdv-raw[data-kind="yaml"] code'), /^title: Ölçüm istasyonu/);
    await caret(page, '.mdv-raw code', 'Ölçüm istasyonu');
    await page.keyboard.type('X');
    assert.match(await text(page, '.mdv-raw[data-kind="yaml"] code'), /X/);
    const chips = () => page.$$eval('.ProseMirror .mdv-chip', (c) => c.map((x) => x.textContent));
    const before = await chips();
    assert.deepEqual(before.slice(0, 2), ['[^1]', '<kbd>']);
    await page.click('.ProseMirror .mdv-chip');
    await page.keyboard.press('Delete');
    await until(async () => (await chips()).length === before.length - 1, 'parça tek seferde silinmedi');
  },

  async 'görev kutusu tıklanınca işaretlenir'({ open, put }) {
    const page = await open(put('karma.md'));
    await edit(page);
    const states = () => page.$$eval('.ProseMirror input[type=checkbox]', (b) => b.map((x) => x.checked));
    assert.deepEqual(await states(), [true, true, false, false]);
    // Kutu, yanındaki yazının ilk satırıyla aynı hizada durur.
    const offset = await page.$eval('.ProseMirror .task-list-item', (li) => {
      const middle = (r) => r.top + r.height / 2;
      return middle(li.querySelector('input').getBoundingClientRect()) - middle(li.querySelector('p').getBoundingClientRect());
    });
    assert.ok(Math.abs(offset) <= 2, `kutu ${offset} piksel kaymış`);
    const box = (await page.$$('.ProseMirror input[type=checkbox]'))[2];
    await box.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await box.click();
    await until(async () => (await states())[2] === true, 'işaretlenmedi');
    assert.equal(await dirty(page), true);
  },

  async 'araç çubuğu biçimi uygular ve etkin olanı gösterir'({ open, put }) {
    const page = await open(put('basliksiz.md'));
    await edit(page);
    await caret(page, 'p', 'İkinci');
    await page.keyboard.down('Shift');
    await page.keyboard.press('Home');
    await page.keyboard.up('Shift');
    await page.click('.mdv-tools [aria-label^="Kalın"]');
    assert.match(await text(page, '.ProseMirror strong'), /İkinci paragraf/);
    assert.equal(await page.$eval('.mdv-tools [aria-label^="Kalın"]', (b) => b.getAttribute('aria-pressed')), 'true');
    await page.select('.mdv-tools select', '2');
    assert.match(await text(page, '.ProseMirror h2'), /İkinci paragraf/);
    // Yeni başlık içindekilere de girer.
    await until(async () => (await page.$$eval('.mdv-toc a', (a) => a.map((x) => x.textContent))).length === 1, 'içindekiler güncellenmedi');
  },

  async 'bağlantı eklenir; bağlantıya tıklamak sayfadan çıkarmaz'({ open, put }) {
    const page = await open(put('karma.md'));
    await edit(page);
    const url = page.url();
    await page.evaluate(() => document.querySelector('.ProseMirror p a').scrollIntoView({ block: 'center' }));
    await page.click('.ProseMirror p a');
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(page.url(), url);
    await caret(page, 'h2', 'Kurulum');
    await page.keyboard.down('Shift');
    await page.keyboard.press('Home');
    await page.keyboard.up('Shift');
    await page.click('.mdv-tools [aria-label^="Bağlantı"]');
    await page.waitForSelector('dialog[open] input');
    await page.keyboard.type('https://ornek.com/yeni');
    await page.keyboard.press('Enter');
    await until(() => page.$('.ProseMirror h2 a[href="https://ornek.com/yeni"]'), 'bağlantı eklenmedi');
  },

  async 'tablo eklenir, içindeyken satır ve sütun menüsü açılır'({ open, put }) {
    const page = await open(put('basliksiz.md'));
    await edit(page);
    await caret(page, 'p', 'İkinci');
    await page.click('.mdv-tools [aria-label^="Tablo"]');
    await page.waitForSelector('.ProseMirror table');
    await page.keyboard.type('Ad');
    assert.equal(await text(page, '.ProseMirror th'), 'Ad');
    await page.click('.mdv-tools [aria-label^="Tablo"]');
    await page.click('::-p-xpath(//*[@role="menu"]//button[normalize-space()="Altına satır ekle"])');
    assert.equal(await page.$$eval('.ProseMirror tr', (r) => r.length), 4);
    assert.equal(await visible(page, '[role="menu"]'), false);
    await page.click('.mdv-tools [aria-label^="Tablo"]');
    assert.equal(await visible(page, '[role="menu"]'), true);
    await page.click('.mdv-theme');
    assert.equal(await visible(page, '[role="menu"]'), false, 'dışarı tıklayınca kapanmadı');
  },

  async 'web sayfasından yapıştırılan içerik temizlenir'({ open, put }) {
    const page = await open(put('basliksiz.md'));
    await edit(page);
    await caret(page, 'p', 'İkinci');
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData(
        'text/html',
        '<h2 style="color:red">Yapışan</h2><p>a <b>kalın</b><script>document.documentElement.dataset.hacked=1</script><img src="//kotu/x.png" onerror="document.documentElement.dataset.hacked=1"></p>',
      );
      document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await until(async () => (await page.$$('.ProseMirror strong')).length === 1, 'yapıştırılmadı');
    assert.equal(await page.$('.ProseMirror script, .ProseMirror [style*=red], .ProseMirror [onerror]'), null);
    assert.equal(await page.$eval('.ProseMirror img:not(.ProseMirror-separator)', (i) => i.getAttribute('src')), 'https://kotu/x.png');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.hacked ?? null), null);
  },

  async 'son blok tablo ise altındaki boşluğa tıklayıp yazılır'({ open, downloadsDir }) {
    const file = `${downloadsDir}/tablo.md`;
    fs.writeFileSync(file, '| a |\n|---|\n| b |\n');
    const page = await open(file);
    await edit(page);
    const box = await (await page.$('.mdv-sheet')).boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + 400);
    await page.keyboard.type('altta');
    assert.equal(await text(page, '.ProseMirror > p:last-child'), 'altta');
  },
};
