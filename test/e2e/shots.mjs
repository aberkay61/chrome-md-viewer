// Kullanım: node test/e2e/shots.mjs <klasör>   Okuma ve düzenleme ekranlarının görüntülerini alır.
import path from 'node:path';
import { caret, edit } from './edit.e2e.mjs';
import { launch } from './harness.mjs';

const out = process.argv[2];
const ctx = await launch('chrome');
try {
  ctx.put('logo.svg');
  const page = await ctx.open(ctx.put('karma.md'));
  const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
  await page.evaluate(() => document.fonts.ready);
  console.log(await page.evaluate(() => ({ mode: document.compatMode, fonts: [...document.fonts].filter((f) => f.status === 'loaded').length, theme: document.documentElement.dataset.theme })));
  if ((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark') await page.click('.mdv-theme');
  await shot('acik-1');
  await page.evaluate(() => document.getElementById('yapılacaklar').scrollIntoView());
  await new Promise((r) => setTimeout(r, 150));
  await shot('acik-2');
  await page.click('.mdv-theme');
  await page.evaluate(() => document.querySelector('.mdv-doc blockquote').scrollIntoView({ block: 'center' }));
  await new Promise((r) => setTimeout(r, 150));
  await shot('koyu');
  await page.click('.mdv-theme');
  await page.setViewport({ width: 420, height: 800 });
  await page.evaluate(() => scrollTo(0, 0));
  await new Promise((r) => setTimeout(r, 150));
  await shot('dar');
  await edit(page);
  await shot('duzenle-dar');

  await page.setViewport({ width: 1280, height: 860 });
  await page.evaluate(() => scrollTo(0, 0));
  await new Promise((r) => setTimeout(r, 150));
  await shot('duzenle-1');
  await caret(page, 'li p', 'Nem sensörü');
  await page.keyboard.type(' ek');
  await new Promise((r) => setTimeout(r, 150));
  await shot('duzenle-2');
  await caret(page, 'td', '');
  await page.click('.mdv-tools [aria-label^="Tablo"]');
  await page.click('.mdv-theme');
  await new Promise((r) => setTimeout(r, 150));
  await shot('duzenle-koyu');
  await page.evaluate(() => [...document.querySelectorAll('.mdv-raw')].at(-1).scrollIntoView({ block: 'center' }));
  await new Promise((r) => setTimeout(r, 150));
  await shot('duzenle-ham');
  await page.click('::-p-xpath(//header//button[normalize-space()="Vazgeç"])');
  await page.waitForSelector('dialog[open]');
  await shot('duzenle-soru');
} finally {
  await ctx.close();
}
