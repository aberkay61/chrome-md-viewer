import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { caret, edit } from './edit.e2e.mjs';
import { ROOT, until } from './harness.mjs';
import { fakePicker } from './save.e2e.mjs';

const VENDOR = { chrome: 'Google\\Chrome', edge: 'Microsoft\\Edge' };
const read = (file) => fs.readFileSync(file, 'utf8');
let installer;

/** Yardımcıyı bu teste özel adla kurar; bilgisayarda kurulu olana ve öteki testlere karışmaz. */
export function prepare(name) {
  const temp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `mdvkur-${name}-`)));
  // Kimlik klasör yolundan hesaplandığı için yolda Türkçe harf ve boşluk da var.
  const extension = path.join(temp, 'Eklenti şğıİ');
  const host = `com.aberkay61.markdown_viewer_test_${name}`;
  fs.cpSync(path.join(ROOT, 'dist-test'), extension, { recursive: true });
  const script = path.join(extension, 'background.js');
  const code = read(script);
  assert.equal(code.split('com.aberkay61.markdown_viewer_test').length, 2);
  fs.writeFileSync(script, code.replace('com.aberkay61.markdown_viewer_test', host));

  const target = path.join(temp, 'Yardımcı & klasörü');
  const key = `HKCU\\Software\\${VENDOR[name]}\\NativeMessagingHosts\\${host}`;
  const run = (...extra) =>
    execFileSync('powershell.exe', [
      ...['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'helper/install.ps1')],
      ...['-Extension', extension, '-Target', target, '-HostName', host, '-Browsers', VENDOR[name], ...extra],
    ]);
  installer = {
    install: () => run(),
    remove: () => run('-Remove'),
    traces() {
      const registered = (() => {
        try {
          return !!execFileSync('reg', ['query', key], { stdio: 'pipe' });
        } catch {
          return false;
        }
      })();
      return { registered, folder: fs.existsSync(target) };
    },
  };
  installer.install();
  return {
    extension,
    cleanup() {
      installer.remove();
      fs.rmSync(temp, { recursive: true, force: true });
    },
  };
}

async function changeAndSave(page) {
  await edit(page);
  await caret(page, 'p', 'İkinci');
  await page.keyboard.type(' ek');
  await page.keyboard.down('Control');
  await page.keyboard.press('s');
  await page.keyboard.up('Control');
}
const text = (page, selector) => page.$eval(selector, (e) => e.textContent).catch(() => '');

export const tests = {
  async 'başka klasördeki dosyayı seçtirmeden, sormadan kaydeder'({ open, put, outsideDir, downloadsDir }) {
    const dir = path.join(outsideDir, 'Proje & Notlar');
    fs.mkdirSync(dir);
    const file = put('basliksiz.md', dir, "özet #1 %20 'son' [ş].md");
    const before = read(file);
    const page = await open(file);
    const picker = await fakePicker(page, 'showOpenFilePicker', file);
    await changeAndSave(page);
    await until(async () => (await text(page, '.mdv-toast')) === 'Kaydedildi' || (await page.$('dialog[open]')), 'kayıt bitmedi', 15_000);
    assert.equal(await page.$('dialog[open]'), null);
    assert.equal(read(file), `${before.trimEnd()} ek${before.slice(before.trimEnd().length)}`);
    assert.deepEqual(await picker.calls(), []);
    assert.deepEqual([fs.readdirSync(dir).length, fs.readdirSync(downloadsDir)], [1, []]);
  },

  async 'salt okunur dosyada nedenini söyler, değişiklik ekranda kalır'({ open, put, outsideDir }) {
    const file = put('basliksiz.md', outsideDir, 'salt.md');
    const before = read(file);
    fs.chmodSync(file, 0o444);
    try {
      const page = await open(file);
      await changeAndSave(page);
      await until(() => page.evaluate(() => /salt okunur/.test(document.body.textContent)), 'neden söylenmedi', 15_000);
      assert.equal(read(file), before);
      assert.equal(await page.$eval('.mdv-dirty', (e) => e.getClientRects().length > 0), true);
    } finally {
      fs.chmodSync(file, 0o666);
    }
  },

  async 'kaldırınca iz bırakmaz, eski yola döner'({ open, put, outsideDir }) {
    assert.deepEqual(installer.traces(), { registered: true, folder: true });
    installer.remove();
    assert.deepEqual(installer.traces(), { registered: false, folder: false });
    const file = put('basliksiz.md', outsideDir, 'kaldirildi.md');
    const before = read(file);
    const page = await open(file);
    await changeAndSave(page);
    await page.waitForSelector('dialog[open]', { timeout: 15_000 });
    assert.match(await text(page, 'dialog'), /bir kez seçmen gerekiyor.*helper\\install\.cmd/);
    assert.equal(read(file), before);
  },
};
