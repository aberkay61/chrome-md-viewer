import { continueBelow } from '../editor/commands.ts';
import { createEditor, type Editor } from '../editor/editor.ts';
import { type Baseline, markdownToBaseline } from '../editor/from-markdown.ts';
import { createToolbar } from '../editor/toolbar.ts';
import { createAnnotator } from '../notes/annotator.ts';
import { joinNotes, splitNotes } from '../notes/notes.ts';
import { createPens, type PenPrefs } from '../notes/pens.ts';
import { type DecodedFile, decodeFile, fingerprint } from '../shared/bytes.ts';
import { ask } from './dialog.ts';
import { el, icon } from './dom.ts';
import { clearNotice, notify } from './notice.ts';
import { openedFingerprint, readOpened, writeOpened } from './opened-file.ts';
import { pickExisting, pickNew } from './picker.ts';
import { createReading, type Reading } from './reading.ts';
import { enrich } from './rich.ts';
import { type Content, createSaver } from './save.ts';
import { strings } from '../shared/strings.ts';
import { themeButton } from './theme.ts';
import { createToc } from './toc.ts';
import { watchFile } from './watch.ts';

export interface OpenedFile {
  /** Sorgu ve `#` kısmı olmadan. */
  url: string;
  name: string;
  /** Aslı okunamadıysa null; o zaman `decoded` sayfadaki metindir. */
  bytes: Uint8Array | null;
  decoded: DecodedFile;
}

/** Tarayıcıda hatırlanan tercihler. */
export interface Prefs {
  tocHidden?: boolean;
  pens?: Partial<PenPrefs>;
}

/** Kaydedilecek dosya: belge ve sonundaki çizimler. */
interface Draft extends Content {
  /** Düzenlenmediyse null. */
  baseline: Baseline | null;
  /** Yazılan çizimler; bkz. `Annotator.version`. */
  drawn: string;
  /** Yazılan belge, çizimler olmadan. */
  body: string;
  /** Yazma başladığında `body` değişkeninin değeri. */
  from: string;
}

const CONTENTS_ICON = ['M4 5h16v14H4z', 'M9.500 5v14'];

export function mountApp(file: OpenedFile, prefs: Prefs): void {
  let reading: Reading;
  let editor: Editor | null = null;
  let { eol } = file.decoded;
  const opened = splitNotes(file.decoded.text);
  /** Okuma ekranındaki belgenin kaynağı, çizimler olmadan. Görev kutusu tıklanınca dosyadan farklılaşır. */
  let body = opened.body;
  /** Açık olan dosyadaki ve en son (hangi dosyaya olursa olsun) kaydedilen belge. */
  let bodyInFile = body;
  let bodySaved = body;
  let saving: Promise<void> | null = null;
  const saver = createSaver<Draft>(file, { read: readOpened, write: writeOpened, pickExisting, pickNew, ask });

  let readingHeadings: (HTMLElement | null)[] = [];
  let moveNotes: ReturnType<typeof setTimeout> | undefined;

  const toc = createToc(() => (editor ? editor.headingElements() : readingHeadings));
  const sheet = el('main', { className: 'mdv-sheet' });
  const dot = el('span', { className: 'mdv-dirty', hidden: true, title: strings.unsaved, attrs: { 'aria-label': strings.unsaved, role: 'img' } });
  const actions = el('div', { className: 'mdv-actions' });
  const theme = themeButton();
  const tools = el('div', { className: 'mdv-tools-row' });
  const annotator = createAnnotator(sheet, opened.notes, () => refresh());
  const pens = createPens(annotator, prefs.pens);
  /** Açık olan dosyadaki ve en son (hangi dosyaya olursa olsun) kaydedilen çizimler. */
  let drawnInFile = annotator.version();
  let drawnSaved = drawnInFile;
  /** Düzenlemeden vazgeçilirse çizimlerin yeri de geri döner. */
  let beforeEditing = annotator.snapshot();

  const contentsButton = el(
    'button',
    { type: 'button', className: 'mdv-icon mdv-contents', onclick: () => showContents(toc.nav.classList.contains('mdv-closed')) },
    icon(...CONTENTS_ICON),
  );
  function showContents(open: boolean, remember = true): void {
    toc.nav.classList.toggle('mdv-closed', !open);
    contentsButton.setAttribute('aria-expanded', String(open));
    const label = open ? strings.hideContents : strings.showContents;
    contentsButton.title = label;
    contentsButton.setAttribute('aria-label', label);
    if (remember) void chrome.storage.local.set({ tocHidden: !open });
  }

  const button = (label: string, onclick: () => void, className = 'mdv-button') =>
    el('button', { type: 'button', className, textContent: label, onclick });
  const editButton = button(strings.edit, () => keepPlace(startEditing));
  const leaveButton = button(strings.done, () => void leaveEditing());
  const saveButton = button(strings.save, () => void save('saveAs'));
  const overwriteButton = button(strings.overwrite, () => void save('save'), 'mdv-button mdv-primary');
  saveButton.title = strings.saveHint;
  overwriteButton.title = strings.overwriteHint;

  const alertText = el('p');
  let retry = () => {};
  const alert = el(
    'div',
    { className: 'mdv-alert', hidden: true, attrs: { role: 'alert' } },
    alertText,
    button(strings.retry, () => retry()),
    button(strings.save, () => void save('saveAs')),
  );

  const strip = el('div', { className: 'mdv-alert mdv-strip', hidden: true, attrs: { role: 'status' } });

  function startReading(): void {
    editor?.destroy();
    editor = null;
    reading = createReading(body, file.url, toggleTask);
    void enrich(reading.article);
    readingHeadings = reading.toc.map(({ id }) => reading.article.querySelector<HTMLElement>(`#${CSS.escape(id)}`));
    sheet.replaceChildren(reading.article, annotator.layer);
    annotator.attach(reading.article);
    tools.replaceChildren(pens.element);
    alert.hidden = true;
    document.documentElement.classList.remove('mdv-editing');
    actions.replaceChildren(theme, saveButton, overwriteButton, editButton);
    toc.update(reading.toc);
    refresh();
  }

  function startEditing(): void {
    const mount = el('div');
    let toolbar: { element: HTMLElement; update(): void } | undefined;
    try {
      editor = createEditor(mount, markdownToBaseline(body, eol), (docChanged) => {
        toolbar?.update();
        if (!docChanged) return;
        refresh();
        clearTimeout(moveNotes);
        moveNotes = setTimeout(annotator.refresh, 150);
      });
    } catch (error) {
      notify(strings.editFailed(error instanceof Error ? error.message : String(error)));
      return;
    }
    toolbar = createToolbar(editor);
    annotator.setTool(null);
    beforeEditing = annotator.snapshot();
    sheet.replaceChildren(mount, annotator.layer);
    annotator.attach(editor.view.dom);
    tools.replaceChildren(toolbar.element);
    document.documentElement.classList.add('mdv-editing');
    actions.replaceChildren(theme, leaveButton, saveButton, overwriteButton);
    refresh();
  }

  /** Okurken tıklanan görev kutusu: kaynakta yalnızca köşeli parantezin içi değişir. */
  function toggleTask(at: number, done: boolean): boolean {
    if (!/^\[[ \t\r\nxX]\]/.test(body.slice(at, at + 3))) return false;
    body = `${body.slice(0, at + 1)}${done ? 'x' : ' '}${body.slice(at + 2)}`;
    refresh();
    return true;
  }

  const unsaved = () => (editor?.isDirty() ?? false) || body !== bodySaved || annotator.version() !== drawnSaved;
  const differsFromFile = () => (editor?.differsFromFile() ?? false) || body !== bodyInFile || annotator.version() !== drawnInFile;

  function refresh(): void {
    dot.hidden = !unsaved();
    leaveButton.textContent = editor?.isDirty() ? strings.cancel : strings.done;
    // Okurken kaydet düğmeleri yalnızca kaydedilecek bir çizim varsa görünür.
    saveButton.hidden = overwriteButton.hidden = !editor && !differsFromFile();
    saveButton.disabled = saving !== null;
    overwriteButton.disabled = saving !== null || !differsFromFile();
    pens.update();
    if (editor) toc.update(editor.headings());
  }

  function draft(): Draft {
    clearTimeout(moveNotes);
    if (editor) annotator.refresh();
    const written = editor?.serialize() ?? { text: body, faithful: true, baseline: null };
    return { ...written, text: joinNotes(written.text, annotator.notes(), eol), drawn: annotator.version(), body: written.text, from: body };
  }

  /** `anyway`: değişiklik olmasa da; dosyanın aslı kaybolmuş olabilir. */
  async function save(kind: 'save' | 'saveAs', anyway = false): Promise<void> {
    if (saving || (!anyway && (kind === 'save' || !editor) && !differsFromFile())) return;
    saving = write(editor, kind);
    refresh();
    await saving;
    saving = null;
    refresh();
  }

  async function write(current: Editor | null, kind: 'save' | 'saveAs'): Promise<void> {
    alert.hidden = true;
    clearNotice();
    try {
      const notes = annotator.snapshot();
      const result = await saver[kind](draft());
      if (result.status === 'error') throw new Error(result.message);
      if (result.status === 'saved') {
        // Kayıt sürerken yazılanlar kaydedilmiş sayılmasın: dayanak, yazılan metindir.
        const { baseline, drawn, from } = result.written;
        drawnSaved = drawn;
        bodySaved = result.opened ? result.written.body : from;
        if (result.opened) {
          drawnInFile = drawn;
          beforeEditing = notes;
          bodyInFile = result.written.body;
          if (baseline) body = bodyInFile;
          hideStrip();
          watcher.wrote(saver.known()!);
        }
        if (current && baseline) current[result.opened ? 'markSaved' : 'markCopied'](baseline);
        notify(result.opened ? strings.saved : strings.savedCopy(result.name));
      }
    } catch (error) {
      alertText.textContent = strings.saveFailed(error instanceof Error ? error.message : String(error));
      retry = () => void save(kind);
      alert.hidden = false;
    }
    current?.view.focus();
  }

  async function leaveEditing(): Promise<void> {
    await saving;
    if (editor?.isDirty()) {
      const answer = await ask(strings.discardQuestion, [
        { id: 'keep', label: strings.keepEditing },
        { id: 'discard', label: strings.discard },
      ]);
      if (answer === 'keep') return editor.view.focus();
    }
    clearTimeout(moveNotes);
    annotator.restore(beforeEditing);
    keepPlace(startReading);
  }

  // ---------------------------------------------------------------- dosya başka yerde değişirse

  function showStrip(message: string, ...buttons: HTMLElement[]): void {
    strip.replaceChildren(el('p', { textContent: message }), ...buttons);
    strip.hidden = false;
  }
  function hideStrip(): void {
    strip.hidden = true;
  }

  const watcher = watchFile({
    fingerprint: openedFingerprint,
    read: readOpened,
    initial: file.bytes && fingerprint(file.bytes),
    busy: () => saving !== null || document.querySelector('dialog[open]') !== null,
    onChange(bytes) {
      if (!unsaved() && !differsFromFile()) return reopen(bytes);
      showStrip(
        strings.changedOutside,
        button(strings.openNew, () => void readOpened().then(reopen, (error: Error) => notify(error.message))),
        button(strings.keepMine, hideStrip),
      );
    },
  });

  /** Dosyanın diskteki halini, okunan yeri koruyarak açar. */
  function reopen(bytes: Uint8Array): void {
    const decoded = decodeFile(bytes);
    const next = splitNotes(decoded.text);
    const lf = (text: string) => text.replaceAll('\r\n', '\n');
    const changed = lf(next.body) !== lf(body) || JSON.stringify(next.notes) !== JSON.stringify(annotator.notes());
    saver.reopen({ ...file, bytes, decoded });
    watcher.opened(bytes);
    eol = decoded.eol;
    body = bodyInFile = bodySaved = next.body;
    annotator.load(next.notes);
    drawnInFile = drawnSaved = annotator.version();
    clearTimeout(moveNotes);
    hideStrip();
    const editing = editor !== null;
    keepPlace(() => {
      startReading();
      if (editing) startEditing();
    });
    if (changed) notify(strings.reloaded);
  }

  /** Ekranı değiştirirken okunan yerin gözün önünde kalması için en yakın başlığı yerinde tutar. */
  function keepPlace(change: () => void): void {
    const headings = () =>
      [...sheet.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')].filter((h) => !h.classList.contains('sr-only'));
    const scroll = scrollY;
    const top = (h: HTMLElement) => h.getBoundingClientRect().top;
    const before = headings();
    const anchor = before.reduce<HTMLElement | null>((a, h) => (!a || Math.abs(top(h) - 90) < Math.abs(top(a) - 90) ? h : a), null);
    const same = (h: HTMLElement) => h.textContent!.trim() === anchor?.textContent!.trim();
    const nth = anchor ? before.filter(same).indexOf(anchor) : -1;
    const from = anchor ? top(anchor) : 0;
    change();
    const target = headings().filter(same)[nth];
    if (target) scrollBy(0, top(target) - from);
    else scrollTo(0, scroll);
    editor?.focusVisible();
    toc.track();
  }

  const bar = el(
    'header',
    { className: 'mdv-bar' },
    el(
      'div',
      { className: 'mdv-title' },
      contentsButton,
      el('div', { className: 'mdv-name', textContent: file.name, title: file.name }),
      dot,
    ),
    tools,
    actions,
    alert,
    strip,
  );
  document.title = file.name;
  document.body.replaceChildren(bar, el('div', { className: 'mdv-layout' }, toc.nav, sheet));
  showContents(!prefs.tocHidden, false);
  // Dar pencerede araçlar ikinci satıra iner; yapışkan öğeler çubuğun gerçek boyunu bilmeli.
  const measureBar = () => document.documentElement.style.setProperty('--bar', `${bar.offsetHeight}px`);
  new ResizeObserver(measureBar).observe(bar);
  measureBar();
  startReading();
  if (!file.bytes) showStrip(strings.onlyOnPage, button(strings.save, () => void save('saveAs', true)), button(strings.close, hideStrip));

  // Son bloğun altındaki boşluğa tıklayınca orada yazmaya devam edilir.
  sheet.addEventListener('mousedown', (event) => {
    if (!editor || event.target !== sheet || event.clientY < editor.view.dom.getBoundingClientRect().bottom) return;
    event.preventDefault();
    continueBelow(editor.view.state, editor.view.dispatch);
    editor.view.focus();
  });

  let queued = false;
  const queueScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      toc.track();
    });
  };
  addEventListener('scroll', queueScroll, { passive: true });
  addEventListener('resize', queueScroll);
  addEventListener('hashchange', () => reading.goToHash());
  addEventListener('keydown', (event) => {
    const asking = document.querySelector('dialog[open]') !== null;
    if (event.key === 'Escape') {
      if (asking || event.isComposing || event.repeat || event.target instanceof HTMLSelectElement) return;
      // Açık paneli tarayıcı kapatır.
      if (document.querySelector(':popover-open')) return;
      if (annotator.tool()) annotator.setTool(null);
      else if (editor) void leaveEditing();
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 's') {
      if (event.shiftKey && !editor && !differsFromFile()) return;
      // Okurken de: tarayıcının kendi kaydı, dosyanın üzerine ekrandaki HTML'i yazabilirdi.
      event.preventDefault();
      if (!asking) void save(event.shiftKey ? 'saveAs' : 'save');
    } else if (!editor && !asking && (key === 'z' || key === 'y')) {
      event.preventDefault();
      if (key === 'y' || event.shiftKey) annotator.redo();
      else annotator.undo();
    }
  });
  addEventListener('beforeunload', (event) => {
    if (unsaved()) event.preventDefault();
  });
  reading!.goToHash();
  toc.track();
}
