import { baseKeymap, chainCommands, lift, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import type { Node, ResolvedPos } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { type Command, type EditorState, TextSelection } from 'prosemirror-state';
import { addRowAfter, goToNextCell, isInTable } from 'prosemirror-tables';
import { schema } from './schema.ts';

export { addColumnAfter, addRowAfter, deleteColumn, deleteRow, deleteTable } from 'prosemirror-tables';

export type Format = 'strong' | 'em' | 'strike' | 'code';
export type ListKind = 'bullet' | 'ordered' | 'task';

export interface Formats {
  /** 0: başlık değil. */
  heading: number;
  marks: Format[];
  link: boolean;
  list: ListKind | null;
  blockquote: boolean;
  codeBlock: boolean;
  table: boolean;
}

const n = schema.nodes;
const m = schema.marks;
const FORMATS: Format[] = ['strong', 'em', 'strike', 'code'];

/** Araç çubuğunun göstereceği durum. */
export function formats(state: EditorState): Formats {
  const { $from, from, to, empty } = state.selection;
  const active = state.storedMarks ?? $from.marks();
  const list = closest($from, isList);
  return {
    heading: $from.parent.type === n.heading ? $from.parent.attrs.level : 0,
    marks: FORMATS.filter((f) => (empty ? m[f]!.isInSet(active) : state.doc.rangeHasMark(from, to, m[f]!))),
    link: activeLink(state) !== null,
    list: list ? listKind(list.node) : null,
    blockquote: closest($from, (node) => node.type === n.blockquote) !== null,
    codeBlock: $from.parent.type === n.codeBlock,
    table: isInTable(state),
  };
}

// ---------------------------------------------------------------- metin

export const setHeading = (level: number): Command =>
  level ? setBlockType(n.heading!, { level }) : setBlockType(n.paragraph!);

export const toggleFormat = (format: Format): Command => toggleMark(m[format]!);

export const toggleCodeBlock: Command = (state, dispatch) =>
  setBlockType(state.selection.$from.parent.type === n.codeBlock ? n.paragraph! : n.codeBlock!)(state, dispatch);

export const toggleBlockquote: Command = (state, dispatch) => {
  const quote = closest(state.selection.$from, (node) => node.type === n.blockquote);
  return quote ? lift(state, dispatch) : wrapIn(n.blockquote!)(state, dispatch);
};

/** Seçimdeki ya da imlecin içinde olduğu bağlantının adresi. */
export function activeLink(state: EditorState): string | null {
  return linkRange(state)?.href ?? null;
}

/** Bağlantıyı ekler ya da değiştirir; null kaldırır. Seçim boşsa adresin kendisi yazılır. */
export const setLink = (href: string | null): Command => (state, dispatch) => {
  const current = linkRange(state);
  const { from, to, empty } = state.selection;
  const range = current ?? { from, to };
  const tr = state.tr;
  if (href === null) {
    if (!current) return false;
    tr.removeMark(range.from, range.to, m.link!);
  } else if (empty && !current) {
    tr.replaceSelectionWith(schema.text(href, [m.link!.create({ href, form: 'literal' })]), false);
  } else {
    tr.removeMark(range.from, range.to, m.link!).addMark(range.from, range.to, m.link!.create({ href }));
  }
  dispatch?.(tr.scrollIntoView());
  return true;
};

interface LinkRange {
  from: number;
  to: number;
  href: string;
}

function linkRange(state: EditorState): LinkRange | null {
  const { from, to, $from } = state.selection;
  let run = null as LinkRange | null;
  let pos = $from.start();
  for (const child of $from.parent.children) {
    const href: string | undefined = m.link!.isInSet(child.marks)?.attrs.href;
    const end = pos + child.nodeSize;
    // Yan yana aynı adresi taşıyan parçalar (örneğin yarısı kalın) tek bağlantıdır.
    const previous: LinkRange | null = run;
    run = href === undefined ? null : { from: previous?.href === href ? previous.from : pos, to: end, href };
    pos = end;
    const next = $from.parent.childAfter(pos - $from.start()).node;
    if (!run || m.link!.isInSet(next?.marks ?? [])?.attrs.href === href) continue;
    const inside = from < to ? run.from <= from && to <= run.to : run.from < from && from < run.to;
    if (inside) return run;
  }
  return null;
}

// ---------------------------------------------------------------- listeler

const isList = (node: Node) => node.type === n.bulletList || node.type === n.orderedList;

function listKind(list: Node): ListKind {
  if (list.type === n.orderedList) return 'ordered';
  return list.firstChild!.attrs.checked === null ? 'bullet' : 'task';
}

export const toggleList = (kind: ListKind): Command => (state, dispatch) => {
  const list = closest(state.selection.$from, isList);
  if (!list) return wrapInKind(kind)(state, dispatch);
  if (listKind(list.node) === kind) return liftListItem(n.listItem!)(state, dispatch);
  dispatch?.(convert(state, list, kind));
  return true;
};

const wrapInKind = (kind: ListKind): Command => (state, dispatch) =>
  wrapInList(kind === 'ordered' ? n.orderedList! : n.bulletList!)(
    state,
    dispatch &&
      ((tr) => {
        const list = closest(tr.selection.$from, isList);
        if (kind === 'task' && list) setChecked(tr, list, false);
        dispatch(tr);
      }),
  );

function convert(state: EditorState, list: Found, kind: ListKind) {
  const { spread } = list.node.attrs;
  const tr = state.tr.setNodeMarkup(list.pos, kind === 'ordered' ? n.orderedList! : n.bulletList!, { spread });
  return setChecked(tr, list, kind === 'task' ? false : null);
}

function setChecked(tr: EditorState['tr'], { node, pos }: Found, checked: boolean | null) {
  node.forEach((item, offset) => {
    tr.setNodeMarkup(pos + 1 + offset, null, { ...item.attrs, checked });
  });
  return tr;
}

// ---------------------------------------------------------------- tuşlar

const splitItem: Command = (state, dispatch) => {
  const item = closest(state.selection.$from, (node) => node.type === n.listItem);
  if (!item) return false;
  const checked = item.node.attrs.checked === null ? null : false;
  return splitListItem(n.listItem!, { ...item.node.attrs, checked })(state, dispatch);
};

/** Tablo hücresi tek satırdır; yeni satır Shift+Enter ile açılır. */
const stayInCell: Command = (state) => isInTable(state);

export const enter: Command = chainCommands(stayInCell, splitItem, baseKeymap.Enter!);

export const insertBreak: Command = (state, dispatch) => {
  if (state.selection.$from.parent.type.spec.code) return baseKeymap.Enter!(state, dispatch);
  dispatch?.(state.tr.replaceSelectionWith(n.hardBreak!.create()).scrollIntoView());
  return true;
};

const indentCode: Command = (state, dispatch) => {
  if (!state.selection.$from.parent.type.spec.code) return false;
  dispatch?.(state.tr.insertText('  '));
  return true;
};

const nextRow: Command = (state, dispatch) => {
  if (!isInTable(state)) return false;
  let next = state;
  addRowAfter(state, (tr) => (next = state.apply(tr)));
  // Satır ekleme ve sonraki hücreye geçme geri almada tek adım olsun diye aynı işlemde birleşir.
  return goToNextCell(1)(next, (move) => {
    const tr = state.tr;
    addRowAfter(state, (added) => added.steps.forEach((step) => tr.step(step)));
    dispatch?.(tr.setSelection(TextSelection.create(tr.doc, move.selection.from)).scrollIntoView());
  });
};

/** Tab hiçbir zaman odağı belgeden kaçırmaz. */
const swallow: Command = () => true;

export const tab: Command = chainCommands(goToNextCell(1), nextRow, sinkListItem(n.listItem!), indentCode, swallow);
export const shiftTab: Command = chainCommands(goToNextCell(-1), liftListItem(n.listItem!), swallow);

// ---------------------------------------------------------------- bloklar

export const insertTable: Command = (state, dispatch) => {
  if (isInTable(state)) return false;
  const row = (type: Node['type']) => n.table_row!.create(null, [0, 1, 2].map(() => type.create()));
  const table = n.table!.create(null, [row(n.table_header!), row(n.table_cell!), row(n.table_cell!)]);
  const { $from } = state.selection;
  const depth = $from.sharedDepth($from.pos) || 1;
  const emptyLine = $from.parent.type === n.paragraph && $from.parent.content.size === 0;
  const tr = state.tr;
  const pos = emptyLine ? $from.before(depth) : $from.after(depth);
  tr.replaceWith(pos, emptyLine ? $from.after(depth) : pos, table);
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, pos + 3)).scrollIntoView());
  return true;
};

/** Belgenin sonuna boş paragraf açar; son blok kod, tablo ya da çizgiyse altına yazmanın yolu budur. */
export const continueBelow: Command = (state, dispatch) => {
  const last = state.doc.lastChild!;
  const tr = state.tr;
  if (last.type !== n.paragraph) tr.insert(state.doc.content.size, n.paragraph!.create());
  dispatch?.(tr.setSelection(TextSelection.atEnd(tr.doc)).scrollIntoView());
  return true;
};

// ---------------------------------------------------------------- yardımcı

interface Found {
  node: Node;
  pos: number;
}

function closest($pos: ResolvedPos, test: (node: Node) => boolean): Found | null {
  for (let depth = $pos.depth; depth > 0; depth--) {
    const node = $pos.node(depth);
    if (test(node)) return { node, pos: $pos.before(depth) };
  }
  return null;
}
