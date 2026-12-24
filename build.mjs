import { build } from 'esbuild';
import fs from 'node:fs';

// Testler ayrı bir klasör ve ayrı bir yardımcı adı kullanır; bilgisayarda kurulu olana dokunmaz.
const [out = 'dist', helper = 'com.aberkay61.markdown_viewer'] = process.argv.slice(2);

const entries = {
  content: 'src/content/index.ts',
  background: 'src/background/index.ts',
  popup: 'src/popup/popup.ts',
};

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync('static', out, { recursive: true });
fs.mkdirSync(`${out}/fonts`);
for (const [font, files] of [
  ['mona-sans', ['latin-wdth-normal', 'latin-ext-wdth-normal', 'latin-wdth-italic', 'latin-ext-wdth-italic']],
  ['jetbrains-mono', ['latin-wght-normal', 'latin-ext-wght-normal']],
]) {
  const source = `node_modules/@fontsource-variable/${font}`;
  for (const file of files) fs.copyFileSync(`${source}/files/${font}-${file}.woff2`, `${out}/fonts/${font}-${file}.woff2`);
  fs.copyFileSync(`${source}/LICENSE`, `${out}/fonts/${font}-LICENSE.txt`);
}
await build({
  entryPoints: Object.fromEntries(Object.entries(entries).filter(([, file]) => fs.existsSync(file))),
  outdir: out,
  bundle: true,
  format: 'iife',
  external: ['chrome-extension:*'],
  target: 'chrome122',
  minify: true,
  charset: 'utf8',
  legalComments: 'none',
  logLevel: 'warning',
  define: { __HELPER__: JSON.stringify(helper) },
});

// Büyük kütüphaneler ayrı durur, yalnızca belgede formül ya da diyagram varsa yüklenir.
await build({
  entryPoints: { formula: 'src/rich/formula.ts', diagram: 'src/rich/diagram.ts' },
  outdir: `${out}/rich`,
  bundle: true,
  format: 'esm',
  splitting: true,
  target: 'chrome122',
  minify: true,
  charset: 'utf8',
  legalComments: 'none',
  logLevel: 'warning',
});
const katex = 'node_modules/katex/dist';
for (const file of fs.readdirSync(`${katex}/fonts`).filter((f) => f.endsWith('.woff2'))) {
  fs.copyFileSync(`${katex}/fonts/${file}`, `${out}/fonts/${file}`);
}
const formulaCss = fs
  .readFileSync(`${katex}/katex.min.css`, 'utf8')
  .replace(/src:url\(fonts\/([^)]+\.woff2)\)[^;}]*/g, "src:url('chrome-extension://__MSG_@@extension_id__/fonts/$1') format('woff2')");
if (/url\(fonts\//.test(formulaCss)) throw new Error('KaTeX yazı tiplerinden biri dönüştürülemedi');
fs.writeFileSync(`${out}/rich/formula.css`, formulaCss);
fs.copyFileSync('node_modules/katex/LICENSE', `${out}/rich/katex-LICENSE.txt`);
fs.copyFileSync('node_modules/mermaid/LICENSE', `${out}/rich/mermaid-LICENSE.txt`);
console.log(`${out}/ ready`);
