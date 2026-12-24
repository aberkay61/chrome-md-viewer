import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** Betiği tarayıcının başlattığı gibi başlatır ve tek bir ileti gönderir. */
function send(message: unknown): Promise<Record<string, unknown>> {
  const child = spawn('cmd.exe', ['/d', '/c', path.resolve('helper/write.cmd'), 'chrome-extension://x/']);
  const body = Buffer.from(typeof message === 'string' ? message : JSON.stringify(message));
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  child.stdin.on('error', () => {});
  child.stdin.end(Buffer.concat([head, body]));
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  child.stdout.on('data', (d) => out.push(d));
  child.stderr.on('data', (d) => err.push(d));
  return new Promise((resolve, reject) => {
    child.on('close', () => {
      const all = Buffer.concat(out);
      // Başka tek bir bayt bile tarayıcının bağlantıyı kesmesine yol açar.
      if (all.length < 4 || all.readUInt32LE(0) !== all.length - 4) reject(new Error(`bozuk yanıt: ${all} ${Buffer.concat(err)}`));
      else resolve(JSON.parse(all.subarray(4).toString()));
    });
  });
}

let dir: string;
const put = (name: string, content = 'eski içerik, uzun') => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
};
const write = (file: string, content: string | Buffer) => send({ path: file, base64: Buffer.from(content).toString('base64') });
const read = (file: string) => fs.readFileSync(file, 'utf8');

beforeAll(() => {
  // Kısa adlı (KULLAN~1 gibi) geçici yol, tarayıcının vereceği yol değildir.
  dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'mdvyardimci-')));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe.concurrent('yazma yardımcısı', { timeout: 30_000 }, () => {
  it('dosyanın üzerine yazar; Türkçe ve özel karakterli ad', async () => {
    const file = put("İğne & [x] %41% 'ş' ^ (1) ₺.md");
    const { birthtimeMs } = fs.statSync(file);
    expect(await write(file, 'yeni ğüşıöç\r\n')).toEqual({ ok: true });
    expect(read(file)).toBe('yeni ğüşıöç\r\n');
    expect(fs.statSync(file).birthtimeMs).toBe(birthtimeMs);
  });

  it('boş içerik ve 6 MB içerik', async () => {
    const [empty, big] = [put('bos.md'), put('buyuk.markdown')];
    const content = Buffer.alloc(6_000_000, 'şu ');
    expect(await Promise.all([write(empty, ''), write(big, content)])).toEqual([{ ok: true }, { ok: true }]);
    expect(read(empty)).toBe('');
    expect(fs.readFileSync(big).equals(content)).toBe(true);
  });

  it('markdown olmayan, olmayan ya da dolambaçlı yola dokunmaz', async () => {
    const text = put('not.txt');
    const good = put('iyi.md');
    const missing = path.join(dir, 'yok.md');
    const paths = [text, missing, 'iyi.md', `${dir}\\alt\\..\\iyi.md`, `${text}:gizli.md`, `${good} `, `\\\\?\\${good}`, `${good}::$DATA`, dir, ''];
    for (const answer of await Promise.all(paths.map((p) => write(p, 'x')))) expect(answer).toMatchObject({ ok: false, code: 'path' });
    expect([read(text), read(good), fs.existsSync(missing)]).toEqual(['eski içerik, uzun', 'eski içerik, uzun', false]);
  });

  it('salt okunur dosyada nedenini söyler, dosya değişmez', async () => {
    const file = put('salt.md');
    fs.chmodSync(file, 0o444);
    const answer = await write(file, 'x').finally(() => fs.chmodSync(file, 0o666));
    expect(answer).toMatchObject({ ok: false, code: 'denied' });
    expect(read(file)).toBe('eski içerik, uzun');
  });

  it('başka program kilitlemişse kısa süre bekler, açılmazsa söyler', async () => {
    const file = put('kilitli.md');
    const lock = spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${file}','Open','ReadWrite','None'); 'tamam'; $null=[Console]::In.ReadLine(); $f.Close()`]);
    await new Promise((resolve) => lock.stdout.once('data', resolve));
    expect(await write(file, 'x')).toMatchObject({ ok: false, code: 'locked' });
    const closed = new Promise((resolve) => lock.once('close', resolve));
    lock.stdin.end('\n');
    await closed;
    expect(read(file)).toBe('eski içerik, uzun');
  });

  it('bozuk ya da boş ileti hata verir', async () => {
    expect(await send('{bozuk')).toMatchObject({ ok: false });
    expect(await send({})).toMatchObject({ ok: false, code: 'path' });
  });
});
