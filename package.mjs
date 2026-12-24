// Dağıtım zip'ini üretir: package/chrome-md-viewer-<sürüm>.zip   (dist/ önceden derlenmiş olmalı, Windows)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const { version } = JSON.parse(fs.readFileSync('dist/manifest.json', 'utf8'));
const name = 'chrome-md-viewer';
const root = path.join('package', name);
fs.rmSync('package', { recursive: true, force: true });
for (const folder of ['dist', 'helper']) fs.cpSync(folder, path.join(root, folder), { recursive: true });
for (const sample of ['example.md', 'ornek.md']) fs.copyFileSync(`docs/${sample}`, path.join(root, sample));
fs.copyFileSync('LICENSE', path.join(root, 'LICENSE.txt'));

// Kütüphaneler tek dosyada birleştiği için lisans metinleri zip'e ayrıca konur.
const FONTS = ['node_modules/@fontsource-variable/mona-sans', 'node_modules/@fontsource-variable/jetbrains-mono'];
const { packages } = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const licenses = Object.entries(packages)
  .filter(([dir, info]) => dir && (!info.dev || FONTS.includes(dir)) && fs.existsSync(dir))
  .map(([dir, info]) => {
    const files = fs.readdirSync(dir);
    const file = files.find((f) => /^(licen[cs]e|copying)/i.test(f)) ?? files.find((f) => /^readme/i.test(f));
    const title = `${dir.split('node_modules/').at(-1)} ${info.version}${info.license ? ` (${info.license})` : ''}`;
    return `${'='.repeat(78)}\n${title}\n${'='.repeat(78)}\n\n${file ? fs.readFileSync(path.join(dir, file), 'utf8').trim() : ''}\n`;
  });
fs.writeFileSync(path.join(root, 'THIRD-PARTY-LICENSES.txt'), licenses.join('\n'));

const zip = path.join('package', `${name}-${version}.zip`);
// Windows'un kendi tar'ı zip yazabilir; Git ile gelen tar yazamaz.
execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', 'package', name]);
console.log(`${zip}: ${(fs.statSync(zip).size / 1e6).toFixed(1)} MB, ${licenses.length} licenses`);
