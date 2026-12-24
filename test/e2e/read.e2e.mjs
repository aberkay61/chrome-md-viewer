import assert from 'node:assert/strict';
import { inExtension, until } from './harness.mjs';

const text = (page, selector) => page.$eval(selector, (e) => e.textContent.trim());
const headingTop = (page, id) => page.evaluate((id) => document.getElementById(id).getBoundingClientRect().top, id);
const nearTop = (page, id) => until(async () => { const t = await headingTop(page, id); return t >= 0 && t < 160; }, `#${id} üste kaymadı`);

export const tests = {
  async 'belge biçimli görünür, sekme adı dosya adıdır'({ open, put }) {
    const page = await open(put('karma.md'));
    assert.equal(await text(page, '.mdv-doc h1'), 'Ölçüm İstasyonu');
    assert.equal(await page.$$eval('.mdv-doc table tbody tr', (r) => r.length), 3);
    assert.match(await text(page, '.mdv-doc'), /Bahçedeki sensörlerden.*Şarj göstergesi/s);
    assert.equal(await page.title(), 'karma.md');
    assert.equal(await text(page, '.mdv-name'), 'karma.md');
    assert.equal(await page.$('body > pre'), null);
  },

  async 'indirilen dosyalara özgü adlar'({ open, put, downloadsDir }) {
    for (const name of ['README (1).md', 'özet #2.md', 'yüzde %20.md', 'BÜYÜK.MD']) {
      const page = await open(put('karma.md', downloadsDir, name));
      assert.equal(await text(page, '.mdv-name'), name);
      assert.equal(await text(page, '.mdv-doc h1'), 'Ölçüm İstasyonu');
    }
  },

  async 'göreli resim yüklenir'({ open, put }) {
    put('logo.svg');
    const page = await open(put('karma.md'));
    await until(() => page.$eval('.mdv-doc img', (i) => i.complete && i.naturalWidth > 0), 'resim yüklenmedi');
  },

  async 'içindekiler tıklanınca başlığa gider ve etkin başlığı gösterir'({ open, put }) {
    const page = await open(put('karma.md'));
    assert.deepEqual(await page.$$eval('.mdv-toc a', (a) => a.map((x) => x.textContent)), [
      'Ölçüm İstasyonu', 'Kurulum', 'Yapılacaklar', 'Ayarlar', 'Kuyruk',
    ]);
    await page.click('.mdv-toc a[href="#ayarlar"]');
    await nearTop(page, 'ayarlar');
    await until(async () => (await text(page, '.mdv-toc [aria-current]')) === 'Ayarlar', 'etkin başlık işaretlenmedi');
  },

  async 'adresteki #başlık ve metin içi bağlantı başlığa gider'({ open, put }) {
    const page = await open(put('karma.md'), '#ayarlar');
    await nearTop(page, 'ayarlar');
    await page.evaluate(() => scrollTo(0, 0));
    await page.click('.mdv-doc a[href="#kuyruk"]');
    await until(() => page.evaluate(() => scrollY > 300), 'bağlantı kaydırmadı');
    await page.evaluate(() => scrollTo(0, 0));
    await page.click('.mdv-doc sup a');
    await until(() => page.evaluate(() => scrollY > 300), 'dipnot bağlantısı kaydırmadı');
  },

  async 'Kopyala kodu kopyalar'({ open, put }) {
    const page = await open(put('karma.md'));
    // Gerçek panoya dokunmamak için yazma çağrısı yakalanır.
    await inExtension(page, () => {
      navigator.clipboard.writeText = async (t) => void (document.documentElement.dataset.copied = t);
    });
    await page.hover('.mdv-code');
    await page.click('.mdv-code button');
    await until(async () => (await text(page, '.mdv-code button')) === 'Kopyalandı', 'geri bildirim yok');
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.copied),
      'git clone https://github.com/ornek/istasyon.git\ncd istasyon && npm install',
    );
  },

  async 'tema değişir ve hatırlanır'({ open, put }) {
    const file = put('karma.md');
    const page = await open(file);
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    const before = await theme();
    await page.click('.mdv-theme');
    const after = await theme();
    assert.notEqual(after, before);
    await page.reload();
    await page.waitForSelector('.mdv-doc');
    assert.equal(await theme(), after);
    await page.click('.mdv-theme');
  },

  async 'belgedeki betik çalışmaz'({ open, put }) {
    const page = await open(put('zararli.md'));
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(await page.evaluate(() => document.documentElement.dataset.hacked ?? null), null);
    assert.match(await text(page, '.mdv-doc'), /Son satır\./);
  },

  async 'başlıksız belgede ve dar pencerede içindekiler yok'({ open, put }) {
    const visible = (page) => page.$eval('.mdv-toc', (e) => e.offsetWidth > 0).catch(() => false);
    const wide = await open(put('karma.md'));
    assert.equal(await visible(wide), true);
    await wide.setViewport({ width: 880, height: 800 });
    assert.equal(await visible(wide), false);
    assert.equal(await wide.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'yatay taşma var');
    const page = await open(put('basliksiz.md'));
    assert.equal(await visible(page), false);
  },

  async 'yazdırmada yalnızca belge görünür'({ open, put }) {
    const page = await open(put('karma.md'));
    await page.emulateMediaType('print');
    const shown = (s) => page.$eval(s, (e) => e.getClientRects().length > 0);
    assert.deepEqual([await shown('.mdv-bar'), await shown('.mdv-toc'), await shown('.mdv-doc h1')], [false, false, true]);
  },

  async 'eklenti simgesi dosya erişiminin durumunu söyler'({ browser }) {
    const [[id]] = await browser.extensions();
    const page = await browser.newPage();
    await page.goto(`chrome-extension://${id}/popup.html`);
    await page.waitForSelector('#ready:not([hidden])', { timeout: 3000 });
    assert.equal(await page.$eval('#blocked', (e) => e.hidden), true);
  },
};
