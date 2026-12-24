import type { PickedFile } from './save.ts';

interface PickerOptions {
  id: string;
  types: { description: string; accept: Record<string, string[]> }[];
  suggestedName?: string;
}

// Yalnızca Chromium'da var, TypeScript'in hazır tanımlarında yok.
declare function showOpenFilePicker(options: PickerOptions): Promise<FileSystemFileHandle[]>;
declare function showSaveFilePicker(options: PickerOptions): Promise<FileSystemFileHandle>;

const OPTIONS: PickerOptions = {
  id: 'md-viewer',
  types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'] } }],
};

export function pickExisting(): Promise<PickedFile | null> {
  return picked(async () => (await showOpenFilePicker(OPTIONS))[0]!);
}

export function pickNew(suggestedName: string): Promise<PickedFile | null> {
  return picked(() => showSaveFilePicker({ ...OPTIONS, suggestedName }));
}

async function picked(show: () => Promise<FileSystemFileHandle>): Promise<PickedFile | null> {
  let handle: FileSystemFileHandle;
  try {
    handle = await show();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
  return {
    name: handle.name,
    read: async () => new Uint8Array(await (await handle.getFile()).arrayBuffer()),
    // Tarayıcı önce geçici dosyaya yazar; close() olmadan asıl dosya değişmez.
    async write(bytes) {
      const stream = await handle.createWritable();
      try {
        await stream.write(bytes as BufferSource);
      } catch (error) {
        await stream.abort().catch(() => {});
        throw error;
      }
      await stream.close();
    },
  };
}
