import { beforeEach, describe, expect, it } from 'vitest';
import type { OpenedFile } from '../../src/content/app.ts';
import { createSaver, type PickedFile, type SavePorts } from '../../src/content/save.ts';
import { markdownToBaseline } from '../../src/editor/from-markdown.ts';
import type { Serialized } from '../../src/editor/serialize.ts';
import { decodeFile, encodeFile } from '../../src/shared/bytes.ts';
import type { WriteResponse } from '../../src/shared/messages.ts';

const bytes = (text: string) => encodeFile(text, false);
const text = (b: Uint8Array | undefined) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(b);
const doc = (source: string, faithful = true): Serialized => ({
  text: source,
  baseline: markdownToBaseline(source, '\n'),
  faithful,
});

const OPEN = 'C:/belge/not.md';

/** Bellekteki disk; sorulara `answers` sırasıyla cevap verilir (true: sondaki buton). */
class World {
  disk = new Map<string, Uint8Array>();
  asked: string[] = [];
  answers: boolean[] = [];
  writes: string[] = [];
  writeResponse: WriteResponse = { ok: true };
  picked: string | null = null;
  pickCount = 0;
  denied = false;
  suggested = '';
  /** Yazılanı bozan disk. */
  corrupt = false;

  put(path: string, content: Uint8Array) {
    if (this.denied) throw new DOMException('izin yok', 'NotAllowedError');
    this.writes.push(path);
    this.disk.set(path, this.corrupt ? content.slice(1) : content);
  }

  handle(path: string): PickedFile {
    return {
      name: path.split('/').pop()!,
      read: async () => this.disk.get(path) ?? new Uint8Array(),
      write: async (b) => this.put(path, b),
    };
  }

  ports: SavePorts = {
    read: async () => {
      const content = this.disk.get(OPEN);
      if (!content) throw new Error('dosya yok');
      return content;
    },
    write: async (b) => {
      if (this.writeResponse.ok) this.put(OPEN, b);
      return this.writeResponse;
    },
    pickExisting: async () => {
      this.pickCount++;
      return this.picked === null ? null : this.handle(this.picked);
    },
    pickNew: async (name) => {
      this.suggested = name;
      return this.picked === null ? null : this.handle(this.picked);
    },
    ask: async (message, buttons) => {
      this.asked.push(message);
      return (this.answers.shift() ? buttons.at(-1)! : buttons[0]!).id;
    },
  };

  open(content: Uint8Array) {
    this.disk.set(OPEN, content);
    const file: OpenedFile = { url: `file:///${OPEN}`, name: 'not.md', bytes: content, decoded: decodeFile(content) };
    return createSaver(file, this.ports);
  }
}

let world: World;
beforeEach(() => void (world = new World()));

const needsPicker: WriteResponse = { ok: false, reason: 'use-picker', error: 'x' };

describe('üstüne kaydet', () => {
  it('İndirilenler: soru sormadan yazar, geri okuyup doğrular', async () => {
    const saver = world.open(bytes('eski\n'));
    const written = doc('yeni\n');
    expect(await saver.save(written)).toEqual({ status: 'saved', name: 'not.md', opened: true, written });
    expect(text(world.disk.get(OPEN))).toBe('yeni\n');
    expect(world.asked).toEqual([]);
  });

  it('arka arkaya kayıtta kendi yazdığını dışarıdan değişiklik sanmaz', async () => {
    const saver = world.open(bytes('eski\n'));
    await saver.save(doc('bir\n'));
    expect(await saver.save(doc('iki\n'))).toMatchObject({ status: 'saved' });
    expect(world.asked).toEqual([]);
  });

  it('diskte değişmişse sorar; vazgeçilirse yazmaz', async () => {
    const saver = world.open(bytes('eski\n'));
    world.disk.set(OPEN, bytes('başkası yazdı\n'));
    expect(await saver.save(doc('yeni\n'))).toEqual({ status: 'cancelled' });
    expect(world.asked).toEqual(['Bu dosya, sen açtıktan sonra başka bir yerde değişmiş. Üzerine yazılsın mı?']);
    expect(text(world.disk.get(OPEN))).toBe('başkası yazdı\n');
    world.answers = [true];
    expect(await saver.save(doc('yeni\n'))).toMatchObject({ status: 'saved' });
    expect(text(world.disk.get(OPEN))).toBe('yeni\n');
  });

  it('aslı okunamamış dosyanın üzerine sormadan yazmaz', async () => {
    world.disk.set(OPEN, bytes('asıl\r\n'));
    const file: OpenedFile = { url: `file:///${OPEN}`, name: 'not.md', bytes: null, decoded: decodeFile(bytes('asıl\n')) };
    const saver = createSaver(file, world.ports);
    expect(await saver.save(doc('yeni\n'))).toEqual({ status: 'cancelled' });
    expect(world.asked).toHaveLength(1);
    expect(text(world.disk.get(OPEN))).toBe('asıl\r\n');
  });

  it('dosyanın yeni hali açılınca dayanak odur; seçilmiş dosya yeniden sorulmaz', async () => {
    const saver = world.open(bytes('eski\n'));
    world.writeResponse = needsPicker;
    world.picked = OPEN;
    world.answers = [true];
    await saver.save(doc('bir\n'));
    const content = new Uint8Array([0xef, 0xbb, 0xbf, ...bytes('dışarıdan\n')]);
    world.disk.set(OPEN, content);
    saver.reopen({ url: `file:///${OPEN}`, name: 'not.md', bytes: content, decoded: decodeFile(content) });
    expect(await saver.save(doc('iki\n'))).toMatchObject({ status: 'saved' });
    expect([world.asked.length, world.pickCount]).toEqual([1, 1]);
    expect(text(world.disk.get(OPEN))).toBe('\uFEFFiki\n');
  });

  it('UTF-8 olmayan dosyada ilk kayıtta bir kez sorar, UTF-8 yazar', async () => {
    const saver = world.open(new Uint8Array([0xfe, 0x69, 0xfe])); // Windows-1254: şiş
    expect(await saver.save(doc('şişe\n'))).toEqual({ status: 'cancelled' });
    expect(world.writes).toEqual([]);
    world.answers = [true];
    await saver.save(doc('şişe\n'));
    await saver.save(doc('şişeler\n'));
    const question = 'Bu dosya eski bir karakter kodlaması kullanıyor. UTF-8 olarak kaydedilecek.';
    expect(world.asked).toEqual([question, question]);
    expect(world.disk.get(OPEN)).toEqual(bytes('şişeler\n'));
  });

  it('bozuk karakterli UTF-8 dosyada ilk kayıtta bir kez uyarır', async () => {
    const saver = world.open(new Uint8Array([...bytes('Türkçe şey '), 0xff]));
    expect(await saver.save(doc('şey\n'))).toEqual({ status: 'cancelled' });
    expect(world.asked).toEqual(['Bu dosyada okunamayan bozuk karakterler var (\uFFFD). Kaydedilince bu haliyle kalır.']);
    world.answers = [true];
    await saver.save(doc('şey\n'));
    await saver.save(doc('şeyler\n'));
    expect(world.asked).toHaveLength(2);
  });

  it('faithful false ise sorar', async () => {
    const saver = world.open(bytes('eski\n'));
    expect(await saver.save(doc('yeni\n', false))).toEqual({ status: 'cancelled' });
    expect(world.asked).toEqual([
      "Bazı biçimler markdown'da tam karşılık bulmuyor ve değişebilir. Yine de kaydedilsin mi?",
    ]);
    expect(world.writes).toEqual([]);
  });

  it('use-picker: önce açıklar, sonra seçtirir, ikinci kayıtta seçtirmez', async () => {
    const saver = world.open(bytes('eski\n'));
    world.writeResponse = needsPicker;
    world.picked = OPEN;
    world.answers = [true];
    expect(await saver.save(doc('bir\n'))).toMatchObject({ status: 'saved', opened: true });
    expect(await saver.save(doc('iki\n'))).toMatchObject({ status: 'saved', opened: true });
    expect(world.asked).toEqual([expect.stringMatching(/^Bu dosyayı kaydedebilmem için bir kez seçmen gerekiyor\. .*install\.cmd/)]);
    expect(world.pickCount).toBe(1);
    expect(text(world.disk.get(OPEN))).toBe('iki\n');
  });

  it('seçilen dosyanın adı ya da içeriği farklıysa sorar; vazgeçilirse yazmaz', async () => {
    for (const other of ['C:/belge/baska.md', 'C:/yedek/not.md']) {
      world = new World();
      const saver = world.open(bytes('eski\n'));
      world.disk.set(other, bytes(other.endsWith('baska.md') ? 'eski\n' : 'başka içerik\n'));
      world.writeResponse = needsPicker;
      world.picked = other;
      world.answers = [true, false];
      expect(await saver.save(doc('yeni\n'))).toEqual({ status: 'cancelled' });
      expect(world.asked[1]).toBe('Seçtiğin dosya, açık olan dosyayla aynı görünmüyor. Yine de üzerine yazılsın mı?');
      expect(world.writes).toEqual([]);
    }
  });

  it('seçilen dosya aynı adlı ve aynı içerikli başka bir kopyaysa "kaydedildi" demez', async () => {
    const saver = world.open(bytes('eski\n'));
    world.disk.set('C:/yedek/not.md', bytes('eski\n'));
    world.writeResponse = needsPicker;
    world.picked = 'C:/yedek/not.md';
    world.answers = [true];
    const result = await saver.save(doc('yeni\n'));
    expect(result).toMatchObject({ status: 'error', message: expect.stringContaining('kopya') });
    // Yanlış dosya hatırlanmaz: yeniden denenince tekrar seçtirir.
    world.picked = OPEN;
    world.answers = [true];
    expect(await saver.save(doc('yeni\n'))).toMatchObject({ status: 'saved' });
    expect(world.pickCount).toBe(2);
  });

  it('geri okunan içerik farklıysa error', async () => {
    const saver = world.open(bytes('eski\n'));
    world.corrupt = true;
    expect(await saver.save(doc('yeni\n'))).toMatchObject({ status: 'error' });
  });

  it('yazma başarısızsa nedeni gösterilir', async () => {
    const saver = world.open(bytes('eski\n'));
    world.writeResponse = { ok: false, reason: 'failed', error: 'Dosya yazılamadı (FILE_FAILED).' };
    expect(await saver.save(doc('yeni\n'))).toEqual({ status: 'error', message: 'Dosya yazılamadı (FILE_FAILED).' });
  });

  it('dosya silinmişse error', async () => {
    const saver = world.open(bytes('eski\n'));
    world.disk.delete(OPEN);
    expect(await saver.save(doc('yeni\n'))).toEqual({ status: 'error', message: 'dosya yok' });
  });

  it('seçme penceresi kapatılırsa cancelled, izin reddedilirse error', async () => {
    const saver = world.open(bytes('eski\n'));
    world.writeResponse = needsPicker;
    world.answers = [true];
    expect(await saver.save(doc('yeni\n'))).toEqual({ status: 'cancelled' });
    world.picked = OPEN;
    world.denied = true;
    world.answers = [true];
    expect(await saver.save(doc('yeni\n'))).toEqual({
      status: 'error',
      message: 'Dosyaya yazma izni verilmedi.',
    });
  });

  it('süren kayıt varken ikinci save aynı sonucu bekler, iki kez yazmaz', async () => {
    const saver = world.open(bytes('eski\n'));
    const first = doc('bir\n');
    const [a, b] = await Promise.all([saver.save(first), saver.save(doc('iki\n'))]);
    expect(world.writes).toEqual([OPEN]);
    expect(b).toBe(a);
    // Yazılanın ne olduğu sonuçtadır; ikinci çağıran kendi metnini kaydedilmiş sanmaz.
    expect(a).toMatchObject({ written: first });
  });

  it('BOM korunur; UTF-16 dosyadan gelen BOM yazılmaz', async () => {
    await world.open(encodeFile('eski\n', true)).save(doc('yeni\n'));
    expect([...world.disk.get(OPEN)!.slice(0, 4)]).toEqual([0xef, 0xbb, 0xbf, 0x79]);
    world.answers = [true];
    await world.open(new Uint8Array([0xff, 0xfe, 0x61, 0])).save(doc('yeni\n'));
    expect(world.disk.get(OPEN)).toEqual(bytes('yeni\n'));
  });
});

describe('kaydet (yeni dosyaya)', () => {
  it('yalnızca seçilen yeni dosyaya yazar, açık olan dosyaya dokunmaz', async () => {
    const saver = world.open(bytes('eski\n'));
    world.picked = 'C:/belge/yeni.md';
    const written = doc('yeni\n');
    expect(await saver.saveAs(written)).toEqual({ status: 'saved', name: 'yeni.md', opened: false, written });
    expect(world.writes).toEqual(['C:/belge/yeni.md']);
    expect(text(world.disk.get(OPEN))).toBe('eski\n');
    expect(world.suggested).toBe('not (kopya).md');
  });

  it('sonrasında üstüne kaydet açık olan dosyaya yine yazar', async () => {
    const saver = world.open(bytes('eski\n'));
    world.picked = 'C:/belge/yeni.md';
    await saver.saveAs(doc('yeni\n'));
    expect(await saver.save(doc('yeni\n'))).toMatchObject({ status: 'saved', opened: true });
    expect(text(world.disk.get(OPEN))).toBe('yeni\n');
    expect(world.asked).toEqual([]);
  });

  it('kullanıcı yeni dosya yerine açık olan dosyayı seçerse bunu bilir', async () => {
    const saver = world.open(bytes('eski\n'));
    world.picked = OPEN;
    expect(await saver.saveAs(doc('yeni\n'))).toMatchObject({ status: 'saved', opened: true });
    expect(await saver.save(doc('daha yeni\n'))).toMatchObject({ status: 'saved' });
    expect(world.asked).toEqual([]);
  });

  it('açık olan dosya silinmiş olsa da çalışır', async () => {
    const saver = world.open(bytes('eski\n'));
    world.disk.delete(OPEN);
    world.picked = 'C:/belge/yeni.md';
    expect(await saver.saveAs(doc('yeni\n'))).toMatchObject({ status: 'saved', opened: false });
  });

  it('eski kodlamalı dosyada UTF-8 yazılacağını önceden söyler', async () => {
    const saver = world.open(new Uint8Array([0xfe, 0x69, 0xfe]));
    world.picked = 'C:/belge/yeni.md';
    expect(await saver.saveAs(doc('şiş\n'))).toEqual({ status: 'cancelled' });
    expect(world.asked).toEqual(['Bu dosya eski bir karakter kodlaması kullanıyor. UTF-8 olarak kaydedilecek.']);
    expect(world.writes).toEqual([]);
    world.answers = [true];
    expect(await saver.saveAs(doc('şiş\n'))).toMatchObject({ status: 'saved', opened: false });
  });

  it('pencere kapatılırsa cancelled', async () => {
    expect(await world.open(bytes('eski\n')).saveAs(doc('yeni\n'))).toEqual({ status: 'cancelled' });
  });

  it('süren "üstüne kaydet" bitmeden başlamaz ve onun sonucunu almaz', async () => {
    const saver = world.open(bytes('eski\n'));
    world.picked = 'C:/belge/yeni.md';
    const [a, b] = await Promise.all([saver.save(doc('bir\n')), saver.saveAs(doc('iki\n'))]);
    expect(world.writes).toEqual([OPEN, 'C:/belge/yeni.md']);
    expect([a, b]).toMatchObject([{ name: 'not.md' }, { name: 'yeni.md' }]);
  });
});
