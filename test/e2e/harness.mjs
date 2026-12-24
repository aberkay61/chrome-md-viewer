import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const FIXTURES = path.join(ROOT, 'test/fixtures');

const EXECUTABLES = {
  chrome: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  edge: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
};

/** Eklenti yüklü, geçici profilli ve geçici İndirilenler klasörlü tarayıcı. Kullanıcının profiline dokunmaz. */
export async function launch(name, { headless = true, extension = path.join(ROOT, 'dist-test'), lang = 'tr', args = [] } = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), `mdv-${name}-`));
  const [downloadsDir, outsideDir, profile] = ['indirilenler', 'belgeler', 'profil'].map((d) => path.join(temp, d));
  for (const dir of [downloadsDir, outsideDir, path.join(profile, 'Default')]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(profile, 'Default', 'Preferences'),
    JSON.stringify({ download: { default_directory: downloadsDir, prompt_for_download: false } }),
  );
  const browser = await puppeteer.launch({
    executablePath: EXECUTABLES[name],
    headless,
    userDataDir: profile,
    enableExtensions: [extension],
    defaultViewport: { width: 1280, height: 860 },
    args: ['--no-default-browser-check', `--lang=${lang}`, ...args],
  });

  return {
    browser,
    downloadsDir,
    outsideDir,
    /** Örnek dosyayı klasöre kopyalar, yolunu verir. */
    put(fixture, dir = downloadsDir, as = fixture) {
      const target = path.join(dir, as);
      fs.copyFileSync(path.join(FIXTURES, fixture), target);
      return target;
    },
    async open(file, hash = '') {
      const page = await browser.newPage();
      page.setDefaultTimeout(5000);
      await page.goto(pathToFileURL(file).href + hash);
      await page.waitForSelector('.mdv-doc');
      return page;
    },
    async close() {
      const child = browser.process();
      await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))]).catch(() => {});
      child?.kill();
      // Tarayıcının alt süreçleri kapanana kadar profil dosyaları kilitli kalabilir.
      for (let attempt = 0; attempt < 40; attempt++) {
        try {
          return fs.rmSync(temp, { recursive: true, force: true });
        } catch {
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      console.warn(`geçici klasör silinemedi: ${temp}`);
    },
  };
}

/** İçerik betiğinin kendi dünyasında kod çalıştırır. */
export async function inExtension(page, fn, ...args) {
  for (const realm of page.extensionRealms()) return realm.evaluate(fn, ...args);
  throw new Error('İçerik betiği dünyası bulunamadı');
}

export async function until(check, message, timeout = 4000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    last = await check();
    if (last) return last;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`${message} (son değer: ${JSON.stringify(last)})`);
}
