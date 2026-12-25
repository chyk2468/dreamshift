import type { MarkedExtension } from 'marked';

/** Only `~~two tildes~~` cross text out. marked also takes single ones, so "3~5 days, 10~20 dollars" showed the text
 *  between the two ranges crossed out and lost both `~`. */
export const twoTildes: MarkedExtension = {
  // undefined: no strikethrough here, the `~` is text; false: marked's own rule.
  tokenizer: { del: (src) => (/^~(?!~)/.test(src) ? undefined : false) },
};
