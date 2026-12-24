import type { Root } from 'mdast';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { remarkFormulas } from './math.ts';

const plain = unified().use(remarkParse).use(remarkGfm).use(remarkFormulas).freeze();
const withFrontMatter = unified().use(remarkParse).use(remarkGfm).use(remarkFormulas).use(remarkFrontmatter, ['yaml']).freeze();

/** Dosyanın ilk satırındaki `---`, sonraki bir `---` satırına kadar her şeyi bilgi bloğu yapar. */
export const opensFrontMatter = (source: string) => /^---[ \t]*\r?\n(?:[^]*\n)?---[ \t]*(?:\r?\n|$)/.test(source);

/** Okuma ve düzenleme aynı ayrıştırıcıyı kullanır; düğümler kaynaktaki konumlarını taşır. */
export function parseMarkdown(source: string): Root {
  // Blok kapanmıyorsa eklenti, dosyanın kalanındaki alıntı ve listeleri de tanımaz hale getiriyor.
  return (opensFrontMatter(source) ? withFrontMatter : plain).parse(source);
}
