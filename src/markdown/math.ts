import { mathFromMarkdown } from 'mdast-util-math';
import { math as mathSyntax } from 'micromark-extension-math';
import type { Code, Construct, Extension, State, Token, Tokenizer } from 'micromark-util-types';
import type { Processor } from 'unified';

const DOLLAR = 36;
const isSpace = (code: Code) => code === null || code < 0 || code === 32;
const isWord = (code: Code) => code !== null && code > 0 && /[\p{L}\p{N}]/u.test(String.fromCodePoint(code));

/**
 * Satır içi formül. Kütüphaneninkinden farkı: tek `$` para birimi de olabilir. Açan `$` harf ya da
 * rakamdan sonra gelemez ve ardından boşluk olamaz; kapatan `$` boşluktan sonra gelemez ve
 * ardından harf ya da rakam olamaz. Böylece "5$ ile 10$" ve "$100 ve $200" metin olarak kalır.
 */
const tokenize: Tokenizer = function (effects, ok, nok) {
  const before = this.previous;
  let opening = 0;
  let closing = 0;
  let last: Code = null;
  let token: Token;

  const start: State = (code) => {
    effects.enter('mathText');
    effects.enter('mathTextSequence');
    return open(code);
  };
  const open: State = (code) => {
    if (code === DOLLAR) {
      effects.consume(code);
      opening++;
      return open;
    }
    if (opening === 1 && (isWord(before) || isSpace(code))) return nok(code);
    effects.exit('mathTextSequence');
    return between(code);
  };
  const between: State = (code) => {
    if (code === null) return nok(code);
    if (code === DOLLAR) {
      token = effects.enter('mathTextSequence');
      closing = 0;
      return close(code);
    }
    if (isSpace(code)) {
      const type = code === 32 ? 'space' : 'lineEnding';
      // Satır sonu dışındaki sanal boşluklar formülün parçasıdır.
      if (code === 32 || code === -5 || code === -4 || code === -3) {
        effects.enter(type);
        effects.consume(code);
        effects.exit(type);
        last = code;
        return between;
      }
    }
    effects.enter('mathTextData');
    return data(code);
  };
  const data: State = (code) => {
    if (code === null || code === 32 || code === DOLLAR || (code <= -3)) {
      effects.exit('mathTextData');
      return between(code);
    }
    effects.consume(code);
    last = code;
    return data;
  };
  const close: State = (code) => {
    if (code === DOLLAR) {
      effects.consume(code);
      closing++;
      return close;
    }
    if (closing === opening && (opening > 1 || !(isSpace(last) || isWord(code)))) {
      effects.exit('mathTextSequence');
      effects.exit('mathText');
      return ok(code);
    }
    token.type = 'mathTextData';
    last = DOLLAR;
    return data(code);
  };
  return start;
};

function syntax(): Extension {
  const extension = mathSyntax();
  return { ...extension, text: { [DOLLAR]: { ...(extension.text![DOLLAR] as Construct), tokenize } } };
}

/** `$…$` ve `$$…$$` */
export function remarkFormulas(this: Processor): void {
  const data = this.data();
  (data.micromarkExtensions ??= []).push(syntax());
  (data.fromMarkdownExtensions ??= []).push(mathFromMarkdown());
}
