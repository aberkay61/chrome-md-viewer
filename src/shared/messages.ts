/** İçerik betiği → service worker. Hangi dosya olduğu mesajda değil, gönderen sayfanın adresindedir. */
export type Request = { type: 'read' } | { type: 'fingerprint' } | { type: 'write'; base64: string };

export type ReadResponse = { ok: true; base64: string } | { ok: false; error: string };

/** Dosyanın şu anki özeti; bkz. `fingerprint`. */
export type FingerprintResponse = { ok: true; fingerprint: string } | { ok: false; error: string };

/** use-picker: bu dosyaya sessizce yazılamaz, kullanıcı dosyayı seçmeli. */
export type WriteResponse = { ok: true } | { ok: false; reason: 'use-picker' | 'failed'; error: string };
