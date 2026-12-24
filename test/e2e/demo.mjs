// Kullanım: npm run demo   README'lerdeki görüntüleri iki dilde docs/en ve docs/tr klasörlerine yeniden üretir.
// Önce `npm run build` gerekir. Video için ffmpeg de gerekir.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pickStrings } from '../../src/shared/strings.ts';
import { caret } from './edit.e2e.mjs';
import { launch, ROOT } from './harness.mjs';

const docs = path.join(ROOT, 'docs');
const LANGUAGES = {
  en: {
    sample: 'example.md', name: 'Garden Station.md', section: '#how-it-works',
    phrase: 'temperature, humidity and light levels', limit: '35%', task: 'Test the water valve', lastTask: 'Make the box waterproof', added: 'Buy a spare battery',
    captions: {
      open: '.md files look right in the browser', rich: 'Diagrams and formulas are drawn', task: 'Tick off tasks', highlight: 'Highlight text',
      draw: 'Draw on the document', edit: 'Edit the text right on the page', save: 'Save to the same file in one click', dark: 'Dark theme',
    },
  },
  tr: {
    sample: 'ornek.md', name: 'Bahçe İstasyonu.md', section: '#nasıl-çalışır',
    phrase: 'sıcaklık, nem ve ışık değerlerini', limit: '%35', task: 'Sulama vanasını dene', lastTask: 'Kutuyu su geçirmez yap', added: 'Yedek pil al',
    captions: {
      open: '.md dosyası tarayıcıda düzgün açılır', rich: 'Diyagramlar ve formüller çizilmiş görünür', task: 'Görev kutuları tıklanır', highlight: 'Metin vurgulanır',
      draw: 'Belgenin üzerine çizilir', edit: 'Metin doğrudan sayfada düzenlenir', save: 'Tek tuşla aynı dosyaya kaydedilir', dark: 'Koyu tema',
    },
  },
};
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

async function openSample(ctx, t, scale) {
  const file = path.join(ctx.downloadsDir, t.name);
  fs.copyFileSync(path.join(docs, t.sample), file);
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
async function mark(page, t, ui) {
  await page.click(pen(ui.highlight));
  const words = await boxOf(page, t.phrase);
  await drag(page, [words.left + 1, words.y], [words.right - 1, words.y]);
  await page.click(pen(ui.draw));
  await page.click(pen(ui.shapeNames.ellipse));
  const limit = await boxOf(page, t.limit);
  await drag(page, [limit.left - 14, limit.top - 7], [limit.right + 14, limit.bottom + 7]);
  await page.click(pen(ui.shapeNames.arrow));
  const task = await boxOf(page, t.task);
  await drag(page, [task.right + 150, task.y - 26], [task.right + 14, task.y - 1]);
}

async function shots(ctx, t, ui, out) {
  const page = await openSample(ctx, t, 2);
  const shot = async (name) => {
    await page.mouse.move(1270, 790);
    await wait(250);
    await page.screenshot({ path: path.join(out, `${name}.png`) });
  };
  await mark(page, t, ui);
  await shot('drawing');
  await page.click(pen(ui.draw));
  await page.click(button(ui.edit));
  await page.waitForSelector('.mdv-editing .ProseMirror');
  await caret(page, 'li p', t.lastTask);
  await page.evaluate(() => scrollTo(0, 0));
  await shot('editing');
  await page.click(button(ui.done));
  await page.click('.mdv-theme');
  await page.evaluate((s) => document.querySelector(s).scrollIntoView(), t.section);
  await shot('dark');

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
  await setup.screenshot({ path: path.join(out, 'install.png') });
}

async function video(ctx, t, ui, out) {
  const page = await openSample(ctx, t, 1);
  const frames = fs.mkdtempSync(path.join(os.tmpdir(), 'mdv-video-'));
  let count = 0;
  let at = [900, 420];

  // Ekran görüntüsünde fare görünmez; yerine çizilmiş bir imleç ve altta kısa açıklama konur.
  await page.evaluate(() => {
    const cursor = document.createElement('div');
    cursor.id = 'demo-cursor';
    cursor.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M4 2l15 11.500-6.600.900 3.900 7.200-2.900 1.500-3.800-7.300L4 20.500z" fill="#111" stroke="#fff" stroke-width="1.500"/></svg>';
    cursor.style.cssText = 'position:fixed;left:-4px;top:-2px;z-index:2147483647;pointer-events:none;line-height:0';
    const caption = document.createElement('div');
    caption.id = 'demo-caption';
    caption.style.cssText = 'position:fixed;right:30px;bottom:30px;z-index:2147483646;pointer-events:none;padding:11px 22px;border-radius:10px;background:#111;color:#fff;border:1px solid #555;font:600 21px/1.3 "Segoe UI",sans-serif;white-space:nowrap';
    document.documentElement.append(caption, cursor);
  });
  const frame = async (repeat = 1) => {
    await page.evaluate(([x, y]) => { document.getElementById('demo-cursor').style.transform = `translate(${x}px, ${y}px)`; }, at);
    const image = await page.screenshot({ type: 'png', optimizeForSpeed: true });
    for (let i = 0; i < repeat; i++) fs.writeFileSync(path.join(frames, `${String(count++).padStart(5, '0')}.png`), image);
  };
  const hold = (seconds) => frame(Math.round(seconds * FPS));
  const caption = (text) => page.evaluate((t) => { document.getElementById('demo-caption').textContent = t; }, text);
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

  await caption(t.captions.open);
  await hold(1.6);
  await caption(t.captions.rich);
  await scrollTo(t.section);
  await hold(1.6);
  await scrollTo(null);

  await caption(t.captions.task);
  const boxes = await page.$$('.mdv-doc input[type="checkbox"]');
  const box = await boxes[2].boundingBox();
  await move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.click(...at);
  await hold(0.7);

  await caption(t.captions.highlight);
  await press(pen(ui.highlight));
  const words = await boxOf(page, t.phrase);
  await stroke([words.left + 1, words.y], [words.right - 1, words.y]);

  await caption(t.captions.draw);
  await press(pen(ui.draw));
  await press(pen(ui.shapeNames.ellipse));
  const limit = await boxOf(page, t.limit);
  await stroke([limit.left - 14, limit.top - 7], [limit.right + 14, limit.bottom + 7]);
  await press(pen(ui.shapeNames.arrow));
  const task = await boxOf(page, t.task);
  await stroke([task.right + 150, task.y - 26], [task.right + 14, task.y - 1]);
  await hold(0.5);
  await press(pen(ui.draw));

  await caption(t.captions.edit);
  await press(button(ui.edit));
  await page.waitForSelector('.mdv-editing .ProseMirror');
  const last = await boxOf(page, t.lastTask);
  await move(last.right - 2, last.y);
  await page.mouse.click(...at);
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await frame(2);
  for (const letter of t.added) {
    await page.keyboard.type(letter);
    await frame();
  }
  await hold(0.6);

  await caption(t.captions.save);
  await press(button(ui.overwrite));
  await page.waitForFunction(() => !document.querySelector('.mdv-dirty').getClientRects().length);
  await hold(1.2);
  await press(button(ui.done));

  await caption(t.captions.dark);
  await press('.mdv-theme');
  await hold(1.8);

  const saved = fs.readFileSync(path.join(ctx.downloadsDir, t.name), 'utf8');
  if (![`[x] ${t.task}`, `[ ] ${t.added}`, 'mdv-notes'].every((part) => saved.includes(part))) throw new Error('Videoda kaydedilen dosya beklenen gibi değil');

  const input = ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(frames, '%05d.png')];
  const palette = 'scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';
  execFileSync('ffmpeg', [...input, '-vf', palette, path.join(out, 'demo.gif')]);
  fs.rmSync(frames, { recursive: true, force: true });
  console.log(`${path.relative(ROOT, out)}/demo.gif: ${(count / FPS).toFixed(1)} sn, ${(fs.statSync(path.join(out, 'demo.gif')).size / 1e6).toFixed(1)} MB`);
}

const jobs = Object.entries(LANGUAGES).flatMap(([lang, t]) => [shots, video].map((job) => ({ lang, t, job })));
const results = await Promise.allSettled(
  jobs.map(async ({ lang, t, job }) => {
    const out = path.join(docs, lang);
    fs.mkdirSync(out, { recursive: true });
    // Ekran kartı kapalıyken görüntü almak on kattan fazla hızlı.
    const ctx = await launch('chrome', { extension: path.join(ROOT, 'dist'), lang, args: ['--disable-gpu'] });
    try {
      await job(ctx, t, pickStrings(lang), out);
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
