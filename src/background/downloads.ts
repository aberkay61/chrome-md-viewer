import type { WriteResponse } from '../shared/messages.ts';
import { relativeInside } from './paths.ts';

/** data: adresleri yaklaşık 2 MB ile sınırlı; altında güvenli bir pay bırakılır. */
const MAX_BASE64 = 1_500_000;
/** Yoklama bu sürede bitmezse tarayıcı büyük olasılıkla konum soruyordur. */
const PROBE_TIMEOUT = 3_000;
const WRITE_TIMEOUT = 15_000;
/** Virüs tarayıcısı ya da eşitleme programı dosyayı kısa süre kilitleyebilir; bu aralıklarla yeniden denenir. */
const LOCKED = ['FILE_ACCESS_DENIED', 'FILE_TRANSIENT_ERROR'];
const RETRY_AFTER = [150, 400, 900];
const REASONS: Record<string, string> = {
  FILE_ACCESS_DENIED: 'Dosya başka bir programda açık ya da salt okunur olabilir.',
  FILE_TRANSIENT_ERROR: 'Dosya başka bir programda açık olabilir.',
  FILE_NO_SPACE: 'Diskte yer kalmamış.',
};

/**
 * İndirilenler klasörünün tam yolu; öğrenilemezse null.
 * API bu yolu vermediği için küçük bir dosya indirilip silinir. Sonuç bilerek saklanmaz:
 * kullanıcı klasörü değiştirirse aynı adlı başka bir dosyanın üzerine yazılırdı.
 */
export async function getDownloadsDir(): Promise<string | null> {
  const id = await chrome.downloads.download({
    url: 'data:text/plain,x',
    filename: `md-viewer-${crypto.randomUUID()}.txt`,
    saveAs: false,
  });
  try {
    const item = await finished(id, PROBE_TIMEOUT);
    if (item?.state !== 'complete') return null;
    await chrome.downloads.removeFile(id).catch(() => {});
    return item.filename.replace(/\\[^\\]*$/, '');
  } finally {
    await chrome.downloads.erase({ id });
  }
}

/** Dosya İndirilenler'in içindeyse, soru sormadan üzerine yazar. */
export async function writeToDownloads(path: string, base64: string): Promise<WriteResponse> {
  if (base64.length > MAX_BASE64) return usePicker('Dosya sessizce kaydetmek için fazla büyük.');
  await showDownloadUi(false);
  try {
    const dir = await getDownloadsDir();
    const filename = dir && relativeInside(dir, path);
    if (!filename) return usePicker('Dosya İndirilenler klasöründe değil.');
    return await overwrite(filename, path, base64);
  } finally {
    await showDownloadUi(true);
  }
}

async function overwrite(filename: string, path: string, base64: string): Promise<WriteResponse> {
  for (let attempt = 0; ; attempt++) {
    let id: number;
    try {
      id = await chrome.downloads.download({
        url: `data:application/octet-stream;base64,${base64}`,
        filename,
        conflictAction: 'overwrite',
        saveAs: false,
      });
    } catch (error) {
      // Tarayıcı adı kabul etmedi; henüz hiçbir şey yazılmadı.
      return usePicker(String(error));
    }
    const { response, code } = await outcome(id, path);
    const delay = RETRY_AFTER[attempt];
    if (response.ok || delay === undefined || !LOCKED.includes(code)) return response;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

async function outcome(id: number, path: string): Promise<{ response: WriteResponse; code: string }> {
  try {
    const item = await finished(id, WRITE_TIMEOUT);
    const code: string = item?.error ?? 'zaman aşımı';
    if (item?.state !== 'complete') return { response: failed(`${REASONS[code] ?? 'Dosya yazılamadı.'} (${code})`), code };
    if (item.filename.toLowerCase() !== path.toLowerCase()) return { response: failed(`Dosya başka bir yere yazıldı: ${item.filename}`), code: '' };
    return { response: { ok: true }, code: '' };
  } finally {
    await chrome.downloads.erase({ id });
  }
}

/** İndirme bitince kaydını verir; süre dolarsa indirmeyi iptal edip null döner. */
async function finished(id: number, timeout: number): Promise<chrome.downloads.DownloadItem | null> {
  const lookup = async () => (await chrome.downloads.search({ id }))[0] ?? null;
  let onChanged!: (delta: chrome.downloads.DownloadDelta) => void;
  let timer!: ReturnType<typeof setTimeout>;
  const settled = new Promise<boolean>((resolve) => {
    onChanged = (delta) => {
      if (delta.id === id && delta.state && delta.state.current !== 'in_progress') resolve(true);
    };
    chrome.downloads.onChanged.addListener(onChanged);
    timer = setTimeout(() => resolve(false), timeout);
    // Dinleyici eklenmeden önce bitmiş olabilir.
    void lookup().then((item) => item && item.state !== 'in_progress' && resolve(true));
  });
  try {
    if (await settled) return await lookup();
    await chrome.downloads.cancel(id);
    return null;
  } finally {
    clearTimeout(timer);
    chrome.downloads.onChanged.removeListener(onChanged);
  }
}

/** Kaydederken indirme balonu çıkmasın diye; desteklenmiyorsa kayıt yine de sürer. */
async function showDownloadUi(enabled: boolean): Promise<void> {
  try {
    await chrome.downloads.setUiOptions({ enabled });
  } catch (error) {
    console.debug('İndirme arayüzü değiştirilemedi', error);
  }
}

const usePicker = (error: string): WriteResponse => ({ ok: false, reason: 'use-picker', error });
const failed = (error: string): WriteResponse => ({ ok: false, reason: 'failed', error });
