// Shared server: the person's own connectors (their kit) tick the checklist's Connectors and Mail items.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-setupconn-'));
const data = path.join(dir, 'data');
fs.mkdirSync(path.join(data, 'events'), { recursive: true });
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_MODE = 'server';
process.env.TASKDESK_MOBILE = '0';
process.env.TASKDESK_PEOPLE_HOME = path.join(dir, 'homes');
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');
process.env.GH_CONFIG_DIR = path.join(dir, 'gh');
delete process.env.GH_TOKEN;
delete process.env.GITHUB_TOKEN;
fs.writeFileSync(path.join(data, 'people.json'), JSON.stringify({ people: [
  { id: 'ann', name: 'Ann', logins: ['ann@example.com'], linuxUser: 'td-ann', admin: true, git: { name: 'ann', email: 'ann@example.com' }, gateway: { port: 7400 }, accountOrder: [], allowAgentWake: 'no' },
] }));
// Ann's kit (run as td-ann through the run-as wrapper) lists Linear and Google as registered.
const sudo = path.join(dir, 'sudo');
fs.writeFileSync(sudo, `#!/bin/sh
while [ "$#" -gt 0 ] && [ "$1" != "--" ]; do shift; done; shift
case "$*" in "list --json") echo '{"connectors":[{"name":"linear","type":"http","kind":"key","state":"registered"},{"name":"google","type":"http","kind":"login","state":"registered"}]}' ;; *) echo '{}' ;; esac
`, { mode: 0o755 });
process.env.TASKDESK_RUNAS_SUDO = sudo;
const { callApi } = await import('./tools.ts');
const { createTask } = await import('./store.ts');
const ctx = { person: 'ann', actor: { kind: 'person' as const, person: 'ann' } };

test('a person\'s own connectors tick Connectors and Mail on a shared server', async () => {
  const r = await callApi(ctx, 'GET', '/api/setup-items');
  const items = (r.body as { items: { id: string; state: string }[] }).items;
  assert.equal(items.find((i) => i.id === 'connectors')?.state, 'done');
  assert.equal(items.find((i) => i.id === 'mail')?.state, 'done');
});

test('chats in the home folder and in ~/Source itself do not tick Folders and repos, a repo does', async () => {
  const home = path.join(dir, 'homes', 'td-ann');
  const folders = async () => ((await callApi(ctx, 'GET', '/api/setup-items')).body as { items: { id: string; state: string; detail?: string }[] }).items.find((i) => i.id === 'folders');
  fs.mkdirSync(path.join(home, 'Source'), { recursive: true });
  // Nightly care runs in the home folder, the Server Security bot in ~/Source.
  for (const cwd of [home, path.join(home, 'Source')]) createTask({ prompt: 'x', cwd, model: '', owner: 'ann' });
  assert.equal((await folders())?.state, 'todo');
  fs.mkdirSync(path.join(home, 'Source', 'app', '.git'), { recursive: true });
  assert.equal((await folders())?.detail, '1 folder');
});
