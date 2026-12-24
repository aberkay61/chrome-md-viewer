import { redo, undo } from 'prosemirror-history';
import type { Command } from 'prosemirror-state';
import { askText } from '../content/dialog.ts';
import { el, icon } from '../content/dom.ts';
import { strings } from '../content/strings.ts';
import * as commands from './commands.ts';
import type { Editor } from './editor.ts';

const ICONS = {
  strong: ['M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z'],
  em: ['M10 5h7M7 19h7M14 5l-4 14'],
  strike: ['M4 12h16', 'M16.5 8c-.4-1.8-2-3-4.4-3C9.700 5 8 6.200 8 8c0 1 .5 1.800 1.400 2.300', 'M7.500 16c.4 1.800 2 3 4.500 3s4.300-1.200 4.300-3c0-.6-.2-1.200-.5-1.600'],
  code: ['M8 7l-5 5 5 5M16 7l5 5-5 5'],
  bullet: ['M9 6h11M9 12h11M9 18h11', 'M4.500 6h.01M4.500 12h.01M4.500 18h.01'],
  ordered: ['M11 6h9M11 12h9M11 18h9', 'M4 5l1.700-1v5.500M4 15.300c.2-.8.900-1.300 1.700-1.300.9 0 1.600.6 1.600 1.400 0 1.300-3.300 2.100-3.300 3.900h3.400'],
  task: ['M3.500 7l1.800 1.800L9 5M13 7h7M3.500 16.500l1.800 1.800L9 14.500M13 17h7'],
  quote: ['M5 5v14M10 7.500h10M10 12h10M10 16.500h6'],
  link: ['M10 14a4 4 0 0 0 5.700 0l3.100-3.100a4 4 0 0 0-5.700-5.700l-1 1', 'M14 10a4 4 0 0 0-5.700 0l-3.100 3.100a4 4 0 0 0 5.700 5.700l1-1'],
  codeBlock: ['M4 5h16v14H4z', 'M10 9.500L7.500 12l2.500 2.500M14 9.500l2.500 2.500-2.500 2.500'],
  table: ['M4 5h16v14H4zM4 10h16M4 14.500h16M12 5v14'],
  undo: ['M8 5L4 9l4 4', 'M4 9h10a5.500 5.500 0 0 1 0 11h-3'],
  redo: ['M16 5l4 4-4 4', 'M20 9H10a5.500 5.500 0 0 0 0 11h3'],
};

export interface Toolbar {
  element: HTMLElement;
  /** Etkin biçimleri imlecin yerine göre gösterir. */
  update(): void;
}

export function createToolbar(editor: Editor): Toolbar {
  const { view } = editor;
  const run = (command: Command) => {
    command(view.state, view.dispatch, view);
    view.focus();
  };
  const button = (name: keyof typeof ICONS, onclick: () => void) =>
    el(
      'button',
      {
        type: 'button',
        className: 'mdv-icon',
        title: strings[name],
        // Tıklama metindeki seçimi bozmasın.
        onmousedown: (event) => event.preventDefault(),
        onclick,
        attrs: { 'aria-label': strings[name] },
      },
      icon(...ICONS[name]),
    );
  const toggle = (name: keyof typeof ICONS, command: Command) => button(name, () => run(command));

  const level = el(
    'select',
    { title: strings.level, attrs: { 'aria-label': strings.level }, onchange: () => run(commands.setHeading(Number(level.value))) },
    ...[0, 1, 2, 3, 4, 5, 6].map((n) => el('option', { value: String(n), textContent: n ? strings.heading(n) : strings.text })),
  );
  const marks = {
    strong: toggle('strong', commands.toggleFormat('strong')),
    em: toggle('em', commands.toggleFormat('em')),
    strike: toggle('strike', commands.toggleFormat('strike')),
    code: toggle('code', commands.toggleFormat('code')),
  };
  const lists = {
    bullet: toggle('bullet', commands.toggleList('bullet')),
    ordered: toggle('ordered', commands.toggleList('ordered')),
    task: toggle('task', commands.toggleList('task')),
  };
  const quote = toggle('quote', commands.toggleBlockquote);
  const link = button('link', () => void editLink(editor));
  const codeBlock = toggle('codeBlock', commands.toggleCodeBlock);
  const table = button('table', () => {
    if (commands.formats(view.state).table) showMenu(menu.hidden === true);
    else run(commands.insertTable);
  });
  const undoButton = toggle('undo', undo);
  const redoButton = toggle('redo', redo);

  const menu = el(
    'div',
    { className: 'mdv-menu', hidden: true, attrs: { role: 'menu' } },
    ...(
      [
        [strings.rowAfter, commands.addRowAfter],
        [strings.columnAfter, commands.addColumnAfter],
        [strings.deleteRow, commands.deleteRow],
        [strings.deleteColumn, commands.deleteColumn],
        [strings.deleteTable, commands.deleteTable],
      ] as const
    ).map(([textContent, command]) =>
      el('button', {
        type: 'button',
        textContent,
        attrs: { role: 'menuitem' },
        onmousedown: (event) => event.preventDefault(),
        onclick: () => {
          showMenu(false);
          run(command);
        },
      }),
    ),
  );
  const tableGroup = el('div', { className: 'mdv-menu-anchor' }, table, menu);
  // Açıkken Esc, dışarı tıklama ya da odağın dışarı çıkması kapatır.
  const dismiss = (event: Event) => {
    const away = !tableGroup.contains(event.target as globalThis.Node);
    if (event instanceof KeyboardEvent ? event.key !== 'Escape' : !away) return;
    // Esc yalnızca menüyü kapatır, düzenlemeden çıkarmaz.
    if (event instanceof KeyboardEvent) event.stopPropagation();
    showMenu(false);
  };
  function showMenu(open: boolean): void {
    menu.hidden = !open;
    for (const type of ['mousedown', 'focusin', 'keydown']) {
      if (open) document.addEventListener(type, dismiss, true);
      else document.removeEventListener(type, dismiss, true);
    }
  }
  view.dom.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      void editLink(editor);
    }
  });

  const group = (...items: HTMLElement[]) => el('div', { className: 'mdv-group' }, ...items);
  const element = el(
    'div',
    { className: 'mdv-tools', attrs: { role: 'toolbar', 'aria-label': strings.tools } },
    group(level),
    group(...Object.values(marks)),
    group(...Object.values(lists), quote),
    group(link, codeBlock, tableGroup),
    group(undoButton, redoButton),
  );

  const press = (node: HTMLElement, on: boolean) => node.setAttribute('aria-pressed', String(on));
  function update(): void {
    const state = commands.formats(view.state);
    level.value = String(state.heading);
    for (const [name, node] of Object.entries(marks)) press(node, state.marks.includes(name as commands.Format));
    for (const [name, node] of Object.entries(lists)) press(node, state.list === name);
    press(quote, state.blockquote);
    press(link, state.link);
    press(codeBlock, state.codeBlock);
    press(table, state.table);
    undoButton.disabled = !undo(view.state);
    redoButton.disabled = !redo(view.state);
    showMenu(false);
  }
  update();
  return { element, update };
}

async function editLink({ view }: Editor): Promise<void> {
  const current = commands.activeLink(view.state);
  const answer = await askText(strings.linkAddress, current ?? 'https://', [
    { id: 'cancel', label: strings.cancel },
    ...(current ? [{ id: 'remove', label: strings.removeLink }] : []),
    { id: 'apply', label: strings.apply },
  ]);
  const href = answer.id === 'remove' ? null : answer.value;
  if (answer.id !== 'cancel' && href !== '' && href !== 'https://') commands.setLink(href)(view.state, view.dispatch);
  view.focus();
}
