import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { caret, edit } from './edit.e2e.mjs';
import { inExtension, until } from './harness.mjs';

const read = (file) => fs.readFileSync(file, 'utf8');
const shown = (page, selector) => page.$eval(selector, (e) => e.getClientRects().length > 0).catch(() => false);
const toast = (page, pattern) =>
  until(() => page.$eval('.mdv-toast', (e) => e.textContent).then((t) => pattern.test(t) && t, () => false), `bildirim çıkmadı: ${pattern}`);
const button = (label) => `::-p-xpath(//header//button[normalize-space()="${label}"])`;
const disabled = (page, label) => page.$eval(button(label), (b) => b.disabled);

async function press(page, ...keys) {
  for (const key of keys.slice(0, -1)) await page.keyboard.down(key);
  await page.keyboard.press(keys.at(-1));
  for (const key of keys.slice(0, -1).reverse()) await page.keyboard.up(key);
}

async function question(page, pattern, answer) {
  await page.waitForSelector('dialog[open]', { timeout: 8000 });
  assert.match(await page.$eval('dialog', (d) => d.textContent), pattern);
  if (answer) await page.click(`::-p-xpath(//dialog//button[normalize-space()="${answer}"])`);
}

/**
 * Sistemin dosya penceresi otomatik sürülemez; yerine, seçilen dosyayı gerçekten diske yazan bir taklit konur.
 * Dönen `calls`, pencerenin hangi seçeneklerle ve kullanıcı hareketi sayılırken mi açıldığını verir.
 */
export async function fakePicker(page, kind, file) {
  const name = path.basename(file);
  const content = fs.existsSync(file) ? fs.readFileSync(file).toString('base64') : '';
  await inExtension(
    page,
    (kind, name, content) => {
      const state = (globalThis.fakePick = { calls: [], bytes: Uint8Array.from(atob(content), (c) => c.charCodeAt(0)), pending: null });
      const handle = {
        name,
        getFile: async () => new File([state.bytes], name),
        createWritable: async () => {
          const parts = [];
          return {
            write: async (b) => void parts.push(b.slice()),
            abort: async () => {},
            close: () =>
              new Promise((resolve) => {
                void new Blob(parts).arrayBuffer().then((all) => {
                  state.bytes = new Uint8Array(all);
                  state.pending = { base64: btoa(String.fromCharCode(...state.bytes)) };
                  state.flushed = resolve;
                });
              }),
          };
        },
      };
      globalThis[kind] = async (options) => {
        state.calls.push({ suggestedName: options.suggestedName, active: navigator.userActivation.isActive });
        return kind === 'showOpenFilePicker' ? [handle] : handle;
      };
    },
    kind,
    name,
    content,
  );
  return {
    calls: () => inExtension(page, () => globalThis.fakePick.calls),
    /** Yazılanı gerçek dosyaya aktarır ve yazma işlemini bitirir. */
    async flush() {
      const pending = await until(() => inExtension(page, () => globalThis.fakePick.pending), 'dosyaya yazılmadı');
      fs.writeFileSync(file, Buffer.from(pending.base64, 'base64'));
      await inExtension(page, () => {
        globalThis.fakePick.pending = null;
        globalThis.fakePick.flushed();
      });
    },
  };
}

async function change(page, text) {
  await caret(page, 'p', 'İkinci');
  await page.keyboard.type(text);
}

const overwrites = (fixture, as) =>
  async function ({ open, put, downloadsDir }) {
    const file = put(fixture, downloadsDir, as);
    const before = read(file);
    const page = await open(file);
    await edit(page);
    await caret(page, 'h2', 'Ayarlar');
    await page.keyboard.type(' tablosu');
    await press(page, 'Control', 's');
    await toast(page, /^Kaydedildi$/);
    assert.equal(read(file), before.replace('## Ayarlar', '## Ayarlar tablosu'));
    assert.equal(await page.$eval('.ProseMirror', (e) => e.isContentEditable), true);
    assert.equal(await shown(page, '.mdv-dirty'), false);
    assert.equal(await disabled(page, 'Üstüne kaydet'), true);
    assert.deepEqual(fs.readdirSync(downloadsDir).filter((f) => /md-viewer|\(\d\)\.md\.|crdownload/.test(f)), []);
    // Bitti deyince okuma ekranı kaydedilen hali gösterir.
    await page.click(button('Bitti'));
    await page.waitForSelector('.mdv-doc:not(.ProseMirror)');
    assert.equal(await page.$$eval('.mdv-doc h2', (h) => h.some((x) => x.textContent === 'Ayarlar tablosu')), true);
  };

export const tests = {
  'Ctrl+S dosyanın üzerine yazar, yalnızca değişen kelime değişir': overwrites('karma.md', 'karma.md'),
  'README (1).md': overwrites('karma.md', 'README (1).md'),
  'özet #2.md': overwrites('karma.md', 'özet #2.md'),
  'noktalama ve emoji içeren ad': overwrites('karma.md', 'Rapor — “özet” 😀❤️ [son] & ekler, v1.2.md'),

  async 'tarayıcının değiştireceği adda başka dosyayı ezmez, seçtirir'({ open, put, downloadsDir }) {
    const other = put('karma.md', downloadsDir, 'yüzde_20.md');
    const before = read(other);
    const page = await open(put('basliksiz.md', downloadsDir, 'yüzde%20.md'));
    await edit(page);
    await change(page, ' ek');
    await press(page, 'Control', 's');
    await question(page, /bir kez seçmen gerekiyor/, 'Vazgeç');
    assert.equal(read(other), before);
    assert.equal(await shown(page, '.mdv-dirty'), true);
  },

  async 'alt klasördeki dosyaya da soru sormadan yazar'({ open, put, downloadsDir }) {
    const dir = path.join(downloadsDir, 'Proje Notları');
    fs.mkdirSync(dir, { recursive: true });
    const file = put('basliksiz.md', dir);
    const page = await open(file);
    await edit(page);
    await change(page, ' ek');
    await page.click(button('Üstüne kaydet'));
    await toast(page, /^Kaydedildi$/);
    assert.match(read(file), /şğıİöçü\. ek/);
  },

  async "başka klasördeki aynı adlı dosya İndirilenler'dekine karışmaz"({ open, put, downloadsDir, outsideDir }) {
    const inside = put('karma.md', downloadsDir, 'README.md');
    const outside = put('basliksiz.md', outsideDir, 'README.md');
    const [insideBefore, outsideBefore] = [read(inside), read(outside)];
    const page = await open(outside);
    await edit(page);
    await change(page, ' ek');
    const picker = await fakePicker(page, 'showOpenFilePicker', outside);
    await press(page, 'Control', 's');
    await question(page, /bir kez seçmen gerekiyor/, 'Dosyayı seç');
    await picker.flush();
    await toast(page, /^Kaydedildi$/);
    assert.equal(read(inside), insideBefore);
    assert.equal(read(outside), `${outsideBefore.trimEnd()} ek${outsideBefore.slice(outsideBefore.trimEnd().length)}`);
    // İkinci kayıtta yeniden seçtirmez.
    await change(page, ' daha');
    await press(page, 'Control', 's');
    await picker.flush();
    await until(async () => !(await shown(page, '.mdv-dirty')), 'ikinci kayıt bitmedi');
    assert.deepEqual(await picker.calls(), [{ active: true }]);
    assert.match(read(outside), / ek daha/);
    assert.equal(read(inside), insideBefore);
  },

  async 'Kaydet yeni dosyaya yazar, açık olan dosya değişmez'({ open, put, downloadsDir }) {
    const file = put('basliksiz.md', downloadsDir, 'asil.md');
    const before = read(file);
    const copy = path.join(downloadsDir, 'yeni.md');
    const page = await open(file);
    await edit(page);
    await change(page, ' ek');
    const picker = await fakePicker(page, 'showSaveFilePicker', copy);
    await page.click(button('Kaydet'));
    await picker.flush();
    await toast(page, /^Yeni dosyaya kaydedildi: yeni\.md\. Açık olan dosya değişmedi\.$/);
    assert.equal(read(file), before);
    assert.match(read(copy), / ek/);
    assert.equal(await shown(page, '.mdv-dirty'), false);
    assert.equal(await disabled(page, 'Üstüne kaydet'), false);
    await press(page, 'Control', 'Shift', 's');
    await until(async () => (await picker.calls()).length === 2, 'kısayol pencereyi açmadı');
    await picker.flush();
    assert.deepEqual(await picker.calls(), Array(2).fill({ suggestedName: 'asil (kopya).md', active: true }));
    await until(async () => !(await disabled(page, 'Üstüne kaydet')), 'üstüne kaydet açılmadı');
    await press(page, 'Control', 's');
    await until(() => / ek/.test(read(file)), 'kopyadan sonra üstüne kaydet yazmadı');
  },

  async 'dosya dışarıdan değişmişse üzerine yazmadan sorar'({ open, put }) {
    const file = put('basliksiz.md');
    const page = await open(file);
    await edit(page);
    await change(page, ' benim');
    fs.writeFileSync(file, 'Başkası yazdı.\n');
    await press(page, 'Control', 's');
    await question(page, /başka bir yerde değişmiş/, 'Vazgeç');
    assert.equal(read(file), 'Başkası yazdı.\n');
    assert.equal(await shown(page, '.mdv-dirty'), true);
    await press(page, 'Control', 's');
    await question(page, /başka bir yerde değişmiş/, 'Üzerine yaz');
    await toast(page, /^Kaydedildi$/);
    assert.match(read(file), / benim/);
  },

  async 'kayıt sürerken yazılanlar kaybolmaz ve kaydedilmemiş görünür'({ open, put }) {
    const file = put('basliksiz.md');
    const page = await open(file);
    await edit(page);
    await change(page, ' BİR');
    await press(page, 'Control', 's');
    await page.keyboard.type(' İKİ');
    await press(page, 'Control', 's');
    await toast(page, /^Kaydedildi$/);
    assert.match(await page.$eval('.ProseMirror', (e) => e.textContent), / BİR İKİ/);
    assert.match(read(file), / BİR/);
    assert.doesNotMatch(read(file), /İKİ/);
    assert.equal(await shown(page, '.mdv-dirty'), true);
    await press(page, 'Control', 's');
    await until(() => / BİR İKİ/.test(read(file)), 'ikinci kayıt yazılmadı');
  },

  async 'değişiklik yokken Ctrl+S dosyaya dokunmaz, tarayıcının kaydetme penceresini açmaz'({ open, put }) {
    const file = put('karma.md');
    const { mtimeMs } = fs.statSync(file);
    const page = await open(file);
    await page.evaluate(() => {
      window.stopped = [];
      addEventListener('keydown', (e) => e.key.toLowerCase() === 's' && window.stopped.push(e.defaultPrevented));
    });
    await press(page, 'Control', 's');
    await edit(page);
    assert.equal(await disabled(page, 'Üstüne kaydet'), true);
    await press(page, 'Control', 's');
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(await page.evaluate(() => window.stopped), [true, true]);
    assert.equal(fs.statSync(file).mtimeMs, mtimeMs);
  },

  async 'kayıt başarısızsa neden yazılır, düzenleme açık kalır, tekrar denenebilir'({ open, put }) {
    const file = put('basliksiz.md');
    const page = await open(file);
    await edit(page);
    await change(page, ' ilk');
    await press(page, 'Control', 's');
    await toast(page, /^Kaydedildi$/);
    const before = read(file);
    await change(page, ' ek');
    fs.renameSync(file, `${file}.tasindi`);
    await press(page, 'Control', 's');
    await until(() => shown(page, '.mdv-alert'), 'hata çubuğu çıkmadı');
    assert.equal(await page.$('.mdv-toast'), null, 'önceki "Kaydedildi" bildirimi hatayla birlikte görünüyor');
    assert.match(await page.$eval('.mdv-alert p', (p) => p.textContent), /^Kaydedilemedi\. Dosya okunamadı; silinmiş, taşınmış/);
    assert.match(await page.$eval('.ProseMirror', (e) => e.textContent), / ek/);
    assert.equal(await shown(page, '.mdv-dirty'), true);
    fs.renameSync(`${file}.tasindi`, file);
    await page.click(button('Tekrar dene'));
    await toast(page, /^Kaydedildi$/);
    assert.equal(await shown(page, '.mdv-alert'), false);
    assert.equal(read(file), before.replace(' ilk', ' ilk ek'));
  },

  async 'UTF-16 dosya düzgün görünür, UTF-8 olacağı söylenir'({ open, downloadsDir }) {
    const file = path.join(downloadsDir, 'utf16.md');
    fs.writeFileSync(file, Buffer.from('\uFEFF# Başlık\r\n\r\nİkinci şey\r\n', 'utf16le'));
    const page = await open(file);
    assert.equal(await page.$eval('.mdv-doc h1', (h) => h.textContent), 'Başlık');
    await edit(page);
    await change(page, ' ek');
    await press(page, 'Control', 's');
    await question(page, /UTF-8 olarak kaydedilecek/, 'Kaydet');
    await toast(page, /^Kaydedildi$/);
    assert.equal(read(file), '# Başlık\r\n\r\nİkinci şey ek\r\n');
  },
};
