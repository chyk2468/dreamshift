import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Marked } from 'marked';
import { twoTildes } from './strike.ts';

test('a range written with ~ stays as written; only ~~two~~ cross text out', () => {
  const html = (s: string) => new Marked({ gfm: true, breaks: true }, twoTildes).parseInline(s, { async: false });
  assert.equal(html('It takes 3~5 days and costs 10~20 dollars.'), 'It takes 3~5 days and costs 10~20 dollars.');
  assert.equal(html('PATH=~/bin:~/go/bin'), 'PATH=~/bin:~/go/bin');
  assert.equal(html('~~3~5~~ 4 days'), '<del>3~5</del> 4 days');
});
