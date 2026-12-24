import { encodeFile, sameBytes } from '../shared/bytes.ts';
import type { WriteResponse } from '../shared/messages.ts';
import type { OpenedFile } from './app.ts';
import type { ask } from './dialog.ts';
import { strings } from '../shared/strings.ts';

/** Kullanıcının dosya penceresinde seçtiği dosya. */
export interface PickedFile {
  name: string;
  read(): Promise<Uint8Array>;
  write(bytes: Uint8Array): Promise<void>;
}

export interface SavePorts {
  /** Açık olan dosyanın diskteki hali. */
  read(): Promise<Uint8Array>;
  /** Açık olan dosyaya sessizce yazmayı dener. */
  write(bytes: Uint8Array): Promise<WriteResponse>;
  /** Pencere kapatılırsa null. */
  pickExisting(): Promise<PickedFile | null>;
  pickNew(suggestedName: string): Promise<PickedFile | null>;
  ask: typeof ask;
}

/** Yazılacak metin; `faithful` false ise önce sorulur. */
export interface Content {
  text: string;
  faithful: boolean;
}

export type SaveResult<C extends Content> =
  /** opened: açık olan dosya da artık bu içerikte. written: gerçekten yazılan metin. */
  | { status: 'saved'; name: string; opened: boolean; written: C }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

export interface Saver<C extends Content> {
  /** Dosyanın yeni hali açıldı: bundan sonraki kayıtların dayanağı odur. */
  reopen(file: OpenedFile): void;
  /** Dosyanın bizim bildiğimiz son içeriği; aslı okunamadıysa null. */
  known(): Uint8Array | null;
  /** Açık olan dosyanın üzerine yazar. */
  save(content: C): Promise<SaveResult<C>>;
  /** Yeni bir dosyaya yazar, açık olan dosyaya dokunmaz. */
  saveAs(content: C): Promise<SaveResult<C>>;
}

const CANCELLED = { status: 'cancelled' } as const;
const failure = (message: string) => ({ status: 'error', message }) as const;

export function createSaver<C extends Content>(file: OpenedFile, ports: SavePorts): Saver<C> {
  let withBom: boolean;
  /** Bizim bildiğimiz son hali; diskteki bundan farklıysa başkası değiştirmiştir. Aslı hiç okunamadıysa null. */
  let known: Uint8Array | null;
  /** Dosyanın baytları metne çevrilirken bir şey değiştiyse, ilk kayıttan önce söylenecek olan. */
  let conversion: string | null;
  /** Sessizce yazılamıyorsa kullanıcının bir kez seçtiği dosya. */
  let target: PickedFile | null = null;

  function reopen({ bytes, decoded }: OpenedFile): void {
    withBom = decoded.encoding === 'utf-8' && decoded.hasBom;
    known = bytes;
    conversion = decoded.encoding !== 'utf-8' ? strings.legacyEncoding : decoded.damaged ? strings.damaged : null;
  }
  reopen(file);

  const confirmed = async (question: string, yes: string) =>
    (await ports.ask(question, [{ id: 'cancel', label: strings.cancel }, { id: 'yes', label: yes }])) === 'yes';

  const isKnown = (bytes: Uint8Array) => known !== null && sameBytes(bytes, known);

  const accepted = async (content: C) =>
    (content.faithful || (await confirmed(strings.unfaithful, strings.saveAnyway))) &&
    (conversion === null || (await confirmed(conversion, strings.save)));

  async function overwrite(content: C): Promise<SaveResult<C>> {
    if (!(await accepted(content))) return CANCELLED;
    const onDisk = await (target ?? ports).read();
    if (!isKnown(onDisk) && !(await confirmed(strings.changedOnDisk, strings.overwriteAnyway))) return CANCELLED;

    const bytes = encodeFile(content.text, withBom);
    /** Kullanıcı farklı görünen bir dosyayı bilerek mi seçti? */
    let deliberate = target !== null;
    let destination = target;
    if (!destination) {
      const response = await ports.write(bytes);
      if (!response.ok) {
        if (response.reason === 'failed') return failure(response.error);
        if (!(await confirmed(strings.mustPick, strings.pickFile))) return CANCELLED;
        destination = await ports.pickExisting();
        if (!destination) return CANCELLED;
        const alike =
          destination.name.toLowerCase() === file.name.toLowerCase() && sameBytes(await destination.read(), onDisk);
        if (!alike) {
          if (!(await confirmed(strings.looksDifferent, strings.overwriteAnyway))) return CANCELLED;
          deliberate = true;
        }
      }
    }
    if (destination) await destination.write(bytes);

    if (!sameBytes(await (destination ?? ports).read(), bytes)) return failure(strings.readBackDiffers);
    // Aynı adlı ve aynı içerikli başka bir kopya seçilmiş olabilir; açık olan dosyaya bakmadan anlaşılmaz.
    if (destination && !deliberate && !sameBytes(await ports.read(), bytes)) return failure(strings.pickedCopy);
    target = destination;
    known = bytes;
    conversion = null;
    return { status: 'saved', name: destination?.name ?? file.name, opened: true, written: content };
  }

  async function copy(content: C): Promise<SaveResult<C>> {
    if (!(await accepted(content))) return CANCELLED;
    const picked = await ports.pickNew(file.name.replace(/(\.[^.]*)?$/, ' (kopya)$1'));
    if (!picked) return CANCELLED;
    const bytes = encodeFile(content.text, withBom);
    await picked.write(bytes);
    if (!sameBytes(await picked.read(), bytes)) return failure(strings.readBackDiffers);
    // Pencerede açık olan dosyanın kendisi de seçilebilir.
    const opened = !isKnown(bytes) && (await ports.read().then((now) => sameBytes(now, bytes), () => false));
    if (opened) {
      known = bytes;
      conversion = null;
    }
    return { status: 'saved', name: picked.name, opened, written: content };
  }

  let running: { work: typeof overwrite; result: Promise<SaveResult<C>> } | null = null;
  function run(work: typeof overwrite, content: C): Promise<SaveResult<C>> {
    if (running?.work === work) return running.result;
    const before: Promise<unknown> = running?.result ?? Promise.resolve();
    const result = before.then(() => work(content)).catch((error: unknown) => failure(describe(error)));
    const current = { work, result };
    running = current;
    void result.then(() => {
      if (running === current) running = null;
    });
    return result;
  }

  return { reopen, known: () => known, save: (content) => run(overwrite, content), saveAs: (content) => run(copy, content) };
}

function describe(error: unknown): string {
  if (error instanceof DOMException && error.name === 'NotAllowedError') return strings.writeDenied;
  return error instanceof Error ? error.message : String(error);
}
