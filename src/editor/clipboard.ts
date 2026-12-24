import { DOMSerializer, Fragment, type Node, type NodeType, Slice } from 'prosemirror-model';
import { Plugin } from 'prosemirror-state';
import { schema } from './schema.ts';

const ATTRIBUTE = 'data-mdv-slice';

/**
 * Panodaki HTML, `<kbd>` parçası, görev işareti, kod dili gibi HTML karşılığı olmayan bilgileri
 * taşıyamaz. Bu yüzden kesilen parçanın kendisi de HTML'in içine eklenir ve yapıştırırken o kullanılır.
 */
export function clipboard(): Plugin {
  /** Bağlantı tanımları belgeye aittir; parçanın bu belgeden gelip gelmediği buradan anlaşılır. */
  const id = crypto.randomUUID();
  const serializer = new SliceSerializer();
  let pasted: Slice | null = null;

  return new Plugin({
    props: {
      transformCopied(slice) {
        serializer.data = `${id}:${encodeURIComponent(JSON.stringify(slice.toJSON()))}`;
        return slice;
      },
      clipboardSerializer: serializer,
      transformPastedHTML(html) {
        const [, origin, data] = new RegExp(`${ATTRIBUTE}="([\\w-]*):([^"]*)"`).exec(html) ?? [];
        const slice = data === undefined ? null : restore(data);
        pasted = slice && origin !== id ? new Slice(inlineReferences(slice.content), slice.openStart, slice.openEnd) : slice;
        return html;
      },
      transformPasted(slice) {
        const own = pasted;
        pasted = null;
        return own ?? slice;
      },
    },
  });
}

class SliceSerializer extends DOMSerializer {
  data = '';

  constructor() {
    super(DOMSerializer.nodesFromSchema(schema), DOMSerializer.marksFromSchema(schema));
  }

  override serializeFragment(
    fragment: Fragment,
    options?: { document?: Document },
    target?: HTMLElement | DocumentFragment,
  ): HTMLElement | DocumentFragment {
    const out = super.serializeFragment(fragment, options, target);
    // `target` yoksa en dış çağrıdır.
    if (!target) out.firstElementChild?.setAttribute(ATTRIBUTE, this.data);
    return out;
  }
}

/** Her sayfa bu veriyi taklit edebilir: değerleri şema, yapıyı `sound` denetler; geçmezse null. */
function restore(data: string): Slice | null {
  try {
    const slice = Slice.fromJSON(schema, JSON.parse(decodeURIComponent(data)));
    return slice.size > 0 && sound(slice.content, slice.openStart, slice.openEnd) ? slice : null;
  } catch {
    return null;
  }
}

/** Kesik kenarlardaki blokların bir bölümü eksik olabilir, içeride kalanlar tam olmalıdır. */
function sound(content: Fragment, openStart: number, openEnd: number): boolean {
  if (!content.size) return openStart <= 0 && openEnd <= 0;
  return content.content.every((node, i, all) => {
    const start = i === 0 ? openStart : 0;
    const end = i === all.length - 1 ? openEnd : 0;
    if (start <= 0 && end <= 0) {
      node.check();
      return true;
    }
    return !node.isLeaf && node.children.every((child) => allows(node.type, child)) && sound(node.content, start - 1, end - 1);
  });
}

/** Bu tür bir blok, içeriğinin herhangi bir yerinde `child` bulundurabilir mi? */
function allows(type: NodeType, child: Node): boolean {
  const matches = [type.contentMatch];
  for (const match of matches) {
    for (let i = 0; i < match.edgeCount; i++) {
      const edge = match.edge(i);
      if (edge.type === child.type) return type.allowsMarks(child.marks);
      if (!matches.includes(edge.next)) matches.push(edge.next);
    }
  }
  return false;
}

/** `[ad][1]` başka belgede başka bir adresi gösterebilir; adres metnin içine yazılır. */
function inlineReferences(fragment: Fragment): Fragment {
  const inline = <T extends { ref?: unknown }>(attrs: T) => ({ ...attrs, form: 'inline', ref: null });
  return Fragment.from(
    fragment.content.map((node) => {
      const marks = node.marks.map((mark) => (mark.attrs.ref == null ? mark : mark.type.create(inline(mark.attrs))));
      if (node.isText) return schema.text(node.text!, marks);
      const attrs = node.attrs.ref == null ? node.attrs : inline(node.attrs);
      return node.type.create(attrs, inlineReferences(node.content), marks);
    }),
  );
}
