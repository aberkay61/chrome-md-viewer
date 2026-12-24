type Item = { id: number; state: string; filename: string; error?: string };
type Outcome = 'complete' | 'dialog' | { interrupted: string } | { renamedTo: string } | { rejected: string };

/** chrome.downloads'un, bellekteki dosyalarla çalışan ve gerçek tarayıcı gibi davranan kısmı. */
export class FakeDownloads {
  dir = 'C:\\Users\\a\\Downloads';
  files = new Map<string, string>();
  items: Item[] = [];
  calls: chrome.downloads.DownloadOptions[] = [];
  ui: boolean[] = [];
  /** Sıradaki indirmelerin sonucu; boşsa hepsi tamamlanır. */
  outcomes: Outcome[] = [];
  private listeners = new Set<(d: chrome.downloads.DownloadDelta) => void>();
  private nextId = 1;

  onChanged = {
    addListener: (f: (d: chrome.downloads.DownloadDelta) => void) => void this.listeners.add(f),
    removeListener: (f: (d: chrome.downloads.DownloadDelta) => void) => void this.listeners.delete(f),
  };

  async download(options: chrome.downloads.DownloadOptions): Promise<number> {
    this.calls.push(options);
    const next = this.outcomes[0];
    if (typeof next === 'object' && 'rejected' in next) {
      this.outcomes.shift();
      throw new Error(next.rejected);
    }
    const item: Item = { id: this.nextId++, state: 'in_progress', filename: '' };
    this.items.push(item);
    const outcome = this.outcomes.shift() ?? 'complete';
    const dir = this.dir;
    if (outcome !== 'dialog') {
      setTimeout(() => {
        if (typeof outcome === 'object' && 'interrupted' in outcome) {
          item.state = 'interrupted';
          item.error = outcome.interrupted;
        } else {
          const name = typeof outcome === 'object' && 'renamedTo' in outcome ? outcome.renamedTo : options.filename!;
          item.filename = `${dir}\\${name.replaceAll('/', '\\')}`;
          item.state = 'complete';
          const [head, body] = options.url.split(',') as [string, string];
          this.files.set(item.filename, head.endsWith(';base64') ? atob(body) : decodeURIComponent(body));
        }
        for (const f of this.listeners) f({ id: item.id, state: { current: item.state } });
      }, 10);
    }
    return item.id;
  }

  search = async ({ id }: { id?: number }) => this.items.filter((i) => id === undefined || i.id === id);
  cancel = async (id: number) => {
    const item = this.items.find((i) => i.id === id);
    if (item?.state === 'in_progress') item.state = 'interrupted';
  };
  erase = async ({ id }: { id: number }) => {
    this.items = this.items.filter((i) => i.id !== id);
    return [id];
  };
  removeFile = async (id: number) => {
    const item = this.items.find((i) => i.id === id);
    if (!item || !this.files.delete(item.filename)) throw new Error('dosya yok');
  };
  setUiOptions = async ({ enabled }: { enabled: boolean }) => void this.ui.push(enabled);
}
