import { decodeFile, encodeFile } from '../shared/bytes.ts';
import { mountApp, type OpenedFile, type Prefs } from './app.ts';
import { el } from './dom.ts';
import { readOpened, textOnPage } from './opened-file.ts';
import { strings } from '../shared/strings.ts';
import './styles.css';
import { applyTheme } from './theme.ts';

async function openFile(): Promise<OpenedFile> {
  const url = location.href.replace(/[?#].*$/, '');
  const name = decodeURIComponent(url.split('/').pop()!);
  try {
    const bytes = await readOpened();
    return { url, name, bytes, decoded: decodeFile(bytes) };
  } catch (error) {
    // Dosya, sayfa açıldıktan sonra silinmiş ya da taşınmış olabilir; metni yine de elimizde.
    const text = textOnPage();
    if (text === null) throw error;
    console.warn('Could not read the original file', error);
    return { url, name, bytes: null, decoded: decodeFile(encodeFile(text, false)) };
  }
}

async function start(): Promise<void> {
  const [file, prefs] = await Promise.all([openFile(), chrome.storage.local.get<Prefs>(['tocHidden', 'pens']), applyTheme()]);
  mountApp(file, prefs);
}

start().catch((error: unknown) => {
  // Bir şey ters giderse tarayıcının gösterdiği düz metin geri gelir.
  document.documentElement.classList.add('mdv-plain');
  const reason = error instanceof Error ? error.message : String(error);
  document.body.prepend(el('div', { className: 'mdv-notice', textContent: strings.renderFailed(reason), attrs: { role: 'alert' } }));
});
