// Kullanım: node test/e2e/tanitim.mjs [görüntü|video]   README'deki görüntüleri docs/ klasörüne yeniden üretir.
// Önce `npm run build` gerekir. Video için ffmpeg de gerekir.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { caret, edit } from './edit.e2e.mjs';
import { launch, ROOT } from './harness.mjs';

const only = process.argv[2];
const docs = path.join(ROOT, 'docs');
const FPS = 12;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const button = (label) => `::-p-xpath(//header//button[normalize-space()="${label}"])`;
const pen = (label) => `.mdv-pens [aria-label="${label}"]`;

const boxOf = (page, text) =>
  page.evaluate((t) => {
    const walker = document.createTreeWalker(document.querySelector('.mdv-doc'), NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const at = walker.currentNode.data.indexOf(t);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(walker.currentNode, at);
      range.setEnd(walker.currentNode, at + t.length);
      const { left, right, top, bottom } = range.getBoundingClientRect();
      return { left, right, top, bottom, x: (left + right) / 2, y: (top + bottom) / 2 };
    }
    throw new Error(`Metin yok: ${t}`);
  }, text);

async function openSample(ctx, scale) {
  const file = path.join(ctx.downloadsDir, 'Bahçe İstasyonu.md');
  fs.copyFileSync(path.join(docs, 'ornek.md'), file);
  const page = await ctx.open(file);
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: scale });
  await page.waitForSelector('.mdv-diagram img');
  await page.evaluate(() => document.fonts.ready);
  if ((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark') await page.click('.mdv-theme');
  await wait(300);
  return page;
}

async function drag(page, ...points) {
  await page.mouse.move(...points[0]);
  await page.mouse.down();
  for (const point of points.slice(1)) await page.mouse.move(...point, { steps: 6 });
  await page.mouse.up();
}

/** Belgenin üst kısmına örnek işaretler koyar. */
async function mark(page) {
  await page.click(pen('Vurgula'));
  const words = await boxOf(page, 'sıcaklık, nem ve ışık değerlerini');
  await drag(page, [words.left + 1, words.y], [words.right - 1, words.y]);
  await page.click(pen('Çiz'));
  await page.click(pen('Elips'));
  const limit = await boxOf(page, '%35');
  await drag(page, [limit.left - 14, limit.top - 7], [limit.right + 14, limit.bottom + 7]);
  await page.click(pen('Ok'));
  const task = await boxOf(page, 'Sulama vanasını dene');
  await drag(page, [task.right + 150, task.y - 26], [task.right + 14, task.y - 1]);
}

async function shots(ctx) {
  const page = await openSample(ctx, 2);
  const shot = async (name) => {
    await page.mouse.move(1270, 790);
    await wait(250);
    await page.screenshot({ path: path.join(docs, `${name}.png`) });
  };
  await shot('okuma');
  await mark(page);
  await shot('cizim');
  await page.click(pen('Çiz'));
  await edit(page);
  await caret(page, 'li p', 'Kutuyu su geçirmez yap');
  await page.evaluate(() => scrollTo(0, 0));
  await shot('duzenleme');
  await page.click(button('Bitti'));
  await page.click('.mdv-theme');
  await page.evaluate(() => document.getElementById('nasıl-çalışır').scrollIntoView());
  await shot('koyu');

  // Kurulum adımları: tarayıcının kendi eklentiler sayfası.
  const setup = await ctx.browser.newPage();
  await setup.setViewport({ width: 1100, height: 520, deviceScaleFactor: 2 });
  await setup.goto('chrome://extensions');
  await wait(800);
  await setup.evaluate(() => {
    const manager = document.querySelector('extensions-manager').shadowRoot;
    const toggle = manager.querySelector('extensions-toolbar').shadowRoot.querySelector('#devMode');
    if (!toggle.checked) toggle.click();
  });
  await wait(800);
  await setup.screenshot({ path: path.join(docs, 'kurulum.png') });
}

async function video(ctx) {
  const page = await openSample(ctx, 1);
  const frames = fs.mkdtempSync(path.join(os.tmpdir(), 'mdv-video-'));
  let count = 0;
  let at = [900, 420];

  // Ekran görüntüsünde fare görünmez; yerine çizilmiş bir imleç ve altta kısa açıklama konur.
  await page.evaluate(() => {
    const cursor = document.createElement('div');
    cursor.id = 'tanitim-imlec';
    cursor.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M4 2l15 11.500-6.600.900 3.900 7.200-2.900 1.500-3.800-7.300L4 20.500z" fill="#111" stroke="#fff" stroke-width="1.500"/></svg>';
    cursor.style.cssText = 'position:fixed;left:-4px;top:-2px;z-index:2147483647;pointer-events:none;line-height:0';
    const caption = document.createElement('div');
    caption.id = 'tanitim-yazi';
    caption.style.cssText = 'position:fixed;right:30px;bottom:30px;z-index:2147483646;pointer-events:none;padding:11px 22px;border-radius:10px;background:#111;color:#fff;border:1px solid #555;font:600 21px/1.3 "Segoe UI",sans-serif;white-space:nowrap';
    document.documentElement.append(caption, cursor);
  });
  const frame = async (repeat = 1) => {
    await page.evaluate(([x, y]) => { document.getElementById('tanitim-imlec').style.transform = `translate(${x}px, ${y}px)`; }, at);
    const image = await page.screenshot({ type: 'png', optimizeForSpeed: true });
    for (let i = 0; i < repeat; i++) fs.writeFileSync(path.join(frames, `${String(count++).padStart(5, '0')}.png`), image);
  };
  const hold = (seconds) => frame(Math.round(seconds * FPS));
  const caption = (text) => page.evaluate((t) => { document.getElementById('tanitim-yazi').textContent = t; }, text);
  const move = async (x, y, steps = 7) => {
    const [fromX, fromY] = at;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const ease = t * t * (3 - 2 * t);
      at = [fromX + (x - fromX) * ease, fromY + (y - fromY) * ease];
      await page.mouse.move(...at);
      await frame();
    }
  };
  const press = async (selector) => {
    const handle = await page.waitForSelector(selector);
    const box = await handle.boundingBox();
    await move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.click(...at);
    await wait(120);
    await frame(3);
  };
  const stroke = async (from, to, steps = 9) => {
    await move(...from);
    await page.mouse.down();
    await move(...to, steps);
    await page.mouse.up();
    await wait(80);
    await frame(3);
  };
  const scrollTo = async (selector) => {
    const [from, to] = await page.evaluate((s) => [scrollY, s ? document.querySelector(s).getBoundingClientRect().top + scrollY - 90 : 0], selector);
    const goal = Math.min(to, await page.evaluate(() => document.documentElement.scrollHeight - innerHeight));
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), from + (goal - from) * t * t * (3 - 2 * t));
      await frame();
    }
  };

  await caption('.md dosyası tarayıcıda düzgün açılır');
  await hold(1.6);
  await caption('Diyagramlar ve formüller çizilmiş görünür');
  await scrollTo('#nasıl-çalışır');
  await hold(1.6);
  await scrollTo(null);

  await caption('Görev kutuları tıklanır');
  const boxes = await page.$$('.mdv-doc input[type="checkbox"]');
  const box = await boxes[2].boundingBox();
  await move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(...at);
  await hold(0.7);

  await caption('Metin vurgulanır');
  await press(pen('Vurgula'));
  const words = await boxOf(page, 'sıcaklık, nem ve ışık değerlerini');
  await stroke([words.left + 1, words.y], [words.right - 1, words.y]);

  await caption('Belgenin üzerine çizilir');
  await press(pen('Çiz'));
  await press(pen('Elips'));
  const limit = await boxOf(page, '%35');
  await stroke([limit.left - 14, limit.top - 7], [limit.right + 14, limit.bottom + 7]);
  await press(pen('Ok'));
  const task = await boxOf(page, 'Sulama vanasını dene');
  await stroke([task.right + 150, task.y - 26], [task.right + 14, task.y - 1]);
  await hold(0.5);
  await press(pen('Çiz'));

  await caption('Metin doğrudan sayfada düzenlenir');
  await press(button('Düzenle'));
  await page.waitForSelector('.mdv-editing .ProseMirror');
  const last = await boxOf(page, 'Kutuyu su geçirmez yap');
  await move(last.right - 2, last.y);
  await page.mouse.click(...at);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await frame(2);
  for (const letter of 'Yedek pil al') {
    await page.keyboard.type(letter);
    await frame();
  }
  await hold(0.6);

  await caption('Tek tuşla aynı dosyaya kaydedilir');
  await press(button('Üstüne kaydet'));
  await page.waitForFunction(() => !document.querySelector('.mdv-dirty').getClientRects().length);
  await hold(1.2);
  await press(button('Bitti'));

  await caption('Koyu tema');
  await press('.mdv-theme');
  await hold(1.8);

  const saved = fs.readFileSync(path.join(ctx.downloadsDir, 'Bahçe İstasyonu.md'), 'utf8');
  if (!/\[x\] Sulama vanasını dene/.test(saved) || !/\[ \] Yedek pil al/.test(saved) || !/mdv-notes/.test(saved)) throw new Error('Videoda kaydedilen dosya beklenen gibi değil');

  const input = ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(frames, '%05d.png')];
  const palette = 'scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';
  execFileSync('ffmpeg', [...input, '-vf', palette, path.join(docs, 'tanitim.gif')]);
  fs.rmSync(frames, { recursive: true, force: true });
  console.log(`tanitim.gif: ${(count / FPS).toFixed(1)} sn, ${(fs.statSync(path.join(docs, 'tanitim.gif')).size / 1e6).toFixed(1)} MB`);
}

const jobs = { görüntü: shots, video };
const results = await Promise.allSettled(
  Object.entries(jobs)
    .filter(([name]) => !only || name === only)
    .map(async ([, job]) => {
      // Ekran kartı kapalıyken görüntü almak on kattan fazla hızlı.
      const ctx = await launch('chrome', { extension: path.join(ROOT, 'dist'), args: ['--disable-gpu'] });
      try {
        await job(ctx);
      } finally {
        await ctx.close();
      }
    }),
);
for (const { reason } of results) {
  if (!reason) continue;
  console.error(reason);
  process.exitCode = 1;
}
