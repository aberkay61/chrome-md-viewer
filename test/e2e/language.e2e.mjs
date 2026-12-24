import assert from 'node:assert/strict';
import fs from 'node:fs';
import { until } from './harness.mjs';

const TURKISH = /[çğıöşüÇĞİÖŞÜ]|kaydet|vurgula|metin/i;
const button = (label) => `::-p-xpath(//header//button[normalize-space()="${label}"])`;

export const prepare = () => ({ lang: 'en-US' });

/** Belgenin kendisi dışında ekranda ve ipuçlarında duran bütün metinler. */
const interfaceTexts = (page) =>
  page.evaluate(() => {
    const texts = [];
    for (const e of document.querySelectorAll('body *')) {
      if (e.closest('.mdv-doc, .ProseMirror, .mdv-toc ul, .mdv-title')) continue;
      for (const name of ['title', 'aria-label', 'placeholder']) if (e.getAttribute(name)) texts.push(e.getAttribute(name));
      for (const node of e.childNodes) if (node.nodeType === 3 && node.data.trim()) texts.push(node.data.trim());
    }
    return texts;
  });

export const tests = {
  async 'İngilizce tarayıcıda arayüz İngilizcedir, düzenleyip kaydeder'({ open, put }) {
    const file = put('basliksiz.md');
    const page = await open(file);
    const reading = await interfaceTexts(page);
    for (const label of ['Highlight', 'Draw', 'Eraser', 'Edit']) assert.ok(reading.includes(label), `yok: ${label}`);
    await page.click('.mdv-pens [aria-label="Draw"]');
    await page.click(button('Edit'));
    await page.waitForSelector('.mdv-editing .ProseMirror');
    const editing = await interfaceTexts(page);
    for (const label of ['Done', 'Save as', 'Save']) assert.ok(editing.includes(label), `yok: ${label}`);
    assert.deepEqual([...reading, ...editing].filter((text) => TURKISH.test(text)), []);
    await page.click('.ProseMirror p');
    await page.keyboard.press('End');
    await page.keyboard.type(' added');
    await page.click(button('Save'));
    await until(async () => (await page.$eval('.mdv-toast', (e) => e.textContent).catch(() => '')) === 'Saved', 'kaydedilmedi');
    assert.match(fs.readFileSync(file, 'utf8'), / added/);
  },

  async 'eklentinin adı ve açılır penceresi İngilizcedir'({ browser }) {
    const worker = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('/background.js'), { timeout: 5000 });
    const page = await browser.newPage();
    await page.goto(new URL('popup.html', worker.url()).href);
    assert.equal(await page.evaluate(() => chrome.runtime.getManifest().name), 'Markdown Viewer');
    const text = await page.evaluate(() => document.body.textContent);
    assert.match(text, /Ready\. Open an \.md file\./);
    assert.doesNotMatch(text, TURKISH);
  },
};
