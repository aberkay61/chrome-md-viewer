import { fingerprint } from '../shared/bytes.ts';

const EVERY = 2_000;
/** Dosya okunamıyorsa (silinmiş, disk çıkarılmış) daha seyrek bakılır. */
const AFTER_FAILURE = 6_000;
/** Yazan program bitirmiş mi diye bu kadar sonra yeniden okunur. */
const SETTLE = 250;

export interface WatchPorts {
  fingerprint(): Promise<string>;
  read(): Promise<Uint8Array>;
  /** Açılan halinin özeti; aslı okunamadıysa null. */
  initial: string | null;
  /** Şu an bakılmasın: kayıt sürüyor ya da bir soru açık. */
  busy(): boolean;
  /** Diskte bizim bilmediğimiz bir hali var; her hal için bir kez çağrılır. */
  onChange(bytes: Uint8Array): void;
}

export interface Watcher {
  /** Dosyanın bu hali açıldı. */
  opened(bytes: Uint8Array): void;
  /** Bu içeriği biz yazdık; diskte görülünce değişiklik sayılmaz. */
  wrote(bytes: Uint8Array): void;
}

/** Sekme görünürken açık olan dosyanın başka bir program tarafından değiştirilip değiştirilmediğine bakar. */
export function watchFile(ports: WatchPorts): Watcher {
  let seen = ports.initial;
  let ours: string | null = null;
  let timer: ReturnType<typeof setTimeout>;
  let looking = false;

  function known(now: string): boolean {
    if (now === ours) [seen, ours] = [ours, null];
    return now === seen;
  }

  async function look(): Promise<void> {
    if (document.visibilityState !== 'visible' || ports.busy()) return;
    const now = await ports.fingerprint();
    if (ports.busy() || known(now)) return;
    await new Promise((resolve) => setTimeout(resolve, SETTLE));
    const bytes = await ports.read();
    // Arada biz yazdıysak ya da dosya hâlâ yazılıyorsa bir sonraki bakışta anlaşılır.
    if (ports.busy() || fingerprint(bytes) !== now || known(now)) return;
    seen = now;
    ports.onChange(bytes);
  }

  async function run(): Promise<void> {
    if (looking) return;
    looking = true;
    clearTimeout(timer);
    const next = await look().then(() => EVERY, () => AFTER_FAILURE);
    looking = false;
    // Eklenti kapatıldıysa ya da güncellendiyse artık soracak kimse yok.
    if (chrome.runtime?.id !== undefined) timer = setTimeout(run, next);
  }
  timer = setTimeout(run, EVERY);
  document.addEventListener('visibilitychange', () => void run());

  return {
    opened(bytes) {
      [seen, ours] = [fingerprint(bytes), null];
    },
    wrote(bytes) {
      ours = fingerprint(bytes);
    },
  };
}
