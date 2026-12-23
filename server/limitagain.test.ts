// A provider can name a reset that is wrong: Google's API answers "Please retry in 34s" also when the whole day's quota
// is gone. The chat then started a new turn at every such "reset", for as long as the limit held (wakeups.ts
// `limitWaitUntil`, `settleTurn` in runner.ts).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { until } from './testuntil.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-limitagain-'));
process.env.TASKDESK_DATA = path.join(dir, 'data');
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_OWN_LOOP = '1';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');

let limited = true;
const refused = JSON.stringify({ error: { code: 429, message: 'Quota exceeded for metric: free_tier_requests, limit: 0\nPlease retry in 0.2s.', status: 'RESOURCE_EXHAUSTED' } });
const model = http.createServer((q, res) => {
  q.resume().on('end', () => {
    if (!q.url?.includes('chat/completions')) return void res.end('{}');
    if (limited) return void res.writeHead(429).end(refused);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] }));
  });
});
await new Promise<void>((r) => model.listen(0, '127.0.0.1', r));

const store = await import('./store.ts');
const providers = await import('./providers.ts');
const { isRunning, send, stop } = await import('./runner.ts');
const { limitWaitUntil } = await import('./wakeups.ts');
const p = providers.addProvider({ kind: 'lmstudio', name: 'Loop', baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}`, models: ['mock'] });
after(() => void model.close());

test('a chat refused again at the reset its provider named waits longer, until a turn works', async (t) => {
  const { id } = store.createTask({ prompt: 'hello', cwd: dir, model: 'mock', provider: p.id });
  t.after(() => {
    stop(id);
    store.deleteTask(id);
  });
  const now = () => store.getTask(id)!;
  // When: the limit still holds at the named reset
  await send(id, 'hello', 'continue', 'person');
  await until('the chat waits for a longer time after the second refusal', () => now().pending === 'limit' && (now().limitResetsAt ?? 0) > Date.now() + 50_000);
  // Then: one resume at the named time, and the next one is a minute away
  assert.equal(store.getEvents(id).filter((e) => e.kind === 'user' && e.by === 'system').length, 1);
  assert.equal(now().wakeups?.tries?.limit, 2);
  assert.equal(now().wakeups?.due?.find((w) => w.reason === 'reset')?.at, now().limitResetsAt);
  // And: a turn that works starts the count again
  limited = false;
  await send(id, 'go on', 'wait', 'person');
  await until('the turn ends', () => !isRunning(id));
  assert.equal(now().wakeups?.tries?.limit, undefined);
});

test('limitWaitUntil: the named reset first, then 1, 2, 4, … minutes, at most an hour, never before the reset', () => {
  const at = 1_000_000;
  assert.equal(limitWaitUntil(at + 200, 1, at), at + 200);
  assert.deepEqual([2, 3, 4, 8, 50].map((n) => (limitWaitUntil(at - 5000, n, at) - at) / 60_000), [1, 2, 4, 60, 60]);
  assert.equal(limitWaitUntil(at + 5 * 3_600_000, 3, at), at + 5 * 3_600_000);
});
