// Kullanım: node test/e2e/run.mjs <chrome|edge> [paket…]   (dist-test/ önceden derlenmiş olmalı)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, ROOT } from './harness.mjs';

const [name, ...only] = process.argv.slice(2);
const dir = path.join(ROOT, 'test/e2e');
const suites = fs.readdirSync(dir).filter((f) => f.endsWith('.e2e.mjs') && (!only.length || only.includes(f.split('.')[0])));

let failed = 0;
let passed = 0;
for (const suite of suites) {
  const { tests, prepare } = await import(pathToFileURL(path.join(dir, suite)).href);
  const { cleanup, ...options } = prepare?.(name) ?? {};
  const ctx = await launch(name, options);
  try {
    for (const [title, test] of Object.entries(tests)) {
      try {
        await test(ctx);
        passed++;
        console.log(`  ✓ ${title}`);
      } catch (error) {
        failed++;
        console.log(`  ✗ ${title}\n      ${String(error.message ?? error).split('\n').slice(0, 6).join('\n      ')}`);
      }
      for (const page of (await ctx.browser.pages()).slice(1)) await page.close({ runBeforeUnload: false }).catch(() => {});
    }
  } finally {
    await ctx.close();
    cleanup?.();
  }
}
console.log(`${name}: ${passed} geçti, ${failed} kaldı`);
process.exit(failed || !passed ? 1 : 0);
