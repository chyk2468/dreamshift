// A scheduled job without a title is named by a small model (nameJobs in runner.ts): the name keeps its apostrophes, dots and stars.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-jobname-'));
process.env.TASKDESK_DATA = path.join(dir, 'data');
process.env.HOME = dir;
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_OWN_LOOP = '1';
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');

/** What the model answers now. */
let answer = '';
const model = http.createServer((q, res) => {
  q.resume().on('end', () => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: answer }, finish_reason: 'stop' }] }));
  });
});
await new Promise<void>((r) => model.listen(0, '127.0.0.1', r));
after(() => void model.close());

const store = await import('./store.ts');
const providers = await import('./providers.ts');
const { nameJobs } = await import('./runner.ts');
const p = providers.addProvider({ kind: 'lmstudio', name: 'Local', baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}`, models: ['mock'] });

/** The name a job without a title gets when the model answers `text`. */
async function named(text: string) {
  answer = text;
  const { id } = store.createTask({ prompt: 'x', cwd: dir, model: 'mock', provider: p.id });
  store.updateTask(id, { workflow: { jobs: [{ id: 'job', cron: '0 9 * * *', prompt: 'Check the mail. Then report.', nextRunAt: Date.now() + 3600_000 }] } });
  await nameJobs(id);
  return store.getTask(id)!.workflow!.jobs[0].title;
}

test("a job's name keeps apostrophes, dots and stars that belong to it", async () => {
  for (const name of ["Check Alex's inbox", 'Node.js release watch', 'Watch example.com', 'Lint *.ts files']) assert.equal(await named(name), name);
});
