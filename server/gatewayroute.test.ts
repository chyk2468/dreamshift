// The person's connector gateway through Dreamshift's web port (gatewayroute.ts): the Dreamshift network's way in.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { gatewayTarget, proxyGateway, singleGatewayPort } from './gatewayroute.ts';

const ports: Record<string, number> = { alice: 7391, bob: 7392 };
const multi = (person: string | null) => ({ person, multi: true, portOf: (id: string) => ports[id] });

test('only the caller\'s own gateway, only its two paths', () => {
  assert.deepEqual(gatewayTarget('/gateway/u/alice/mcp/linear', '', multi('alice')), { port: 7391, path: '/u/alice/mcp/linear' });
  assert.deepEqual(gatewayTarget('/gateway/u/alice/connectors', '?x=1', multi('alice')), { port: 7391, path: '/u/alice/connectors?x=1' });
  assert.equal(gatewayTarget('/gateway/u/bob/mcp/linear', '', multi('alice')), null, 'another person');
  assert.equal(gatewayTarget('/gateway/u/alice/mcp/linear', '', multi(null)), null, 'nobody known');
  assert.equal(gatewayTarget('/gateway/u/carol/connectors', '', multi('carol')), null, 'no gateway');
  assert.equal(gatewayTarget('/gateway/health', '', multi('alice')), null);
  assert.equal(gatewayTarget('/gateway/u/alice/../bob/connectors', '', multi('alice')), null);
  assert.equal(gatewayTarget('/gateway/u/alice/mcp/Linear/x', '', multi('alice')), null);
  // An imported connector keeps its name: underscores, dots and capitals are part of it (#7165).
  assert.deepEqual(gatewayTarget('/gateway/u/alice/mcp/brave_search', '', multi('alice')), { port: 7391, path: '/u/alice/mcp/brave_search' });
  assert.deepEqual(gatewayTarget('/gateway/u/alice/mcp/postgres.local', '', multi('alice')), { port: 7391, path: '/u/alice/mcp/postgres.local' });
  assert.deepEqual(gatewayTarget('/gateway/u/alice/mcp/BraveSearch', '', multi('alice')), { port: 7391, path: '/u/alice/mcp/BraveSearch' });
  assert.equal(gatewayTarget('/gateway/u/alice/mcp/brave_search/x', '', multi('alice')), null, 'still only one path segment');
  const single = { person: null, multi: false, portOf: () => undefined, singlePort: 7400 };
  assert.deepEqual(gatewayTarget('/gateway/u/owner/mcp/exa', '', single), { port: 7400, path: '/u/owner/mcp/exa' });
  assert.equal(singleGatewayPort({ TASKDESK_KIT_GATEWAY_PORT: '7395' }), 7395);
  assert.equal(singleGatewayPort({}), 7391);
});

test('proxyGateway passes the bearer key and the body on, streams the answer, never cookies or the network secret', async () => {
  let seen: http.IncomingHttpHeaders = {};
  let body = '';
  const gw = http.createServer((req, res) => {
    seen = req.headers;
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write('data: one\n\n');
      res.end('data: two\n\n');
    });
  });
  await new Promise<void>((r) => gw.listen(0, '127.0.0.1', () => r()));
  const gport = (gw.address() as AddressInfo).port;
  const front = http.createServer((req, res) => proxyGateway(req, res, { port: gport, path: '/u/alice/mcp/linear' }));
  await new Promise<void>((r) => front.listen(0, '127.0.0.1', () => r()));
  const fport = (front.address() as AddressInfo).port;
  try {
    const r = await fetch(`http://127.0.0.1:${fport}/gateway/u/alice/mcp/linear`, { method: 'POST', headers: { authorization: 'Bearer k', cookie: 'c=1', 'x-taskdesk-net': 's', 'tailscale-user-login': 'x', 'x-taskdesk-grant': 'g_forged', 'x-taskdesk-grant-token': 'not-an-approval' }, body: '{"jsonrpc":"2.0"}' });
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'data: one\n\ndata: two\n\n');
    assert.equal(seen.authorization, 'Bearer k');
    assert.equal(seen.cookie, undefined);
    assert.equal(seen['x-taskdesk-net'], undefined);
    assert.equal(seen['tailscale-user-login'], undefined);
    // An approval's headers come only from Dreamshift itself, never from a client through this route.
    assert.equal(seen['x-taskdesk-grant'], undefined);
    assert.equal(seen['x-taskdesk-grant-token'], undefined);
    assert.equal(seen.host, `127.0.0.1:${gport}`);
    assert.equal(body, '{"jsonrpc":"2.0"}');
  } finally {
    front.close();
    gw.close();
  }
  // The gateway down: a plain 502 with a sentence.
  const down = http.createServer((req, res) => proxyGateway(req, res, { port: gport, path: '/u/alice/connectors' }));
  await new Promise<void>((r) => down.listen(0, '127.0.0.1', () => r()));
  try {
    const r = await fetch(`http://127.0.0.1:${(down.address() as AddressInfo).port}/x`);
    assert.equal(r.status, 502);
  } finally {
    down.close();
  }
});

test('/gateway/ end to end: the real Host check, only the caller\'s own gateway, the request passed on clean', async () => {
  process.env.TASKDESK_DATA ??= (await import('node:fs')).mkdtempSync(`${(await import('node:os')).tmpdir()}/td-gwroute-`);
  const { allowedHost } = await import('./routes/router.ts');
  const { handleGateway } = await import('./gatewayroute.ts');
  const seen: { url: string; headers: http.IncomingHttpHeaders }[] = [];
  const gw = http.createServer((req, res) => {
    seen.push({ url: req.url ?? '', headers: req.headers });
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  });
  await new Promise<void>((r) => gw.listen(0, '127.0.0.1', r));
  const gwPort = (gw.address() as AddressInfo).port;
  // Who is calling comes from the network identity in the real server (ctx.person); here a header stands in for it.
  const web = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    handleGateway(req, res, url, String(req.headers['x-test-person'] ?? '') || null, { allowed: allowedHost, multi: true, portOf: (id) => (id === 'ann' ? gwPort : undefined), singlePort: 0 });
  });
  await new Promise<void>((r) => web.listen(0, '127.0.0.1', r));
  const port = (web.address() as AddressInfo).port;
  const call = (p: string, headers: Record<string, string>) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const rq = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', headers }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
      });
      rq.on('error', reject);
      rq.end('{"jsonrpc":"2.0"}');
    });
  try {
    const own = await call('/gateway/u/ann/mcp/linear', { host: '127.0.0.1', 'x-test-person': 'ann', authorization: 'Bearer k', cookie: 's=1', 'x-taskdesk-net': 'secret', 'tailscale-user-login': 'x@example.com' });
    assert.equal(own.status, 200);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, '/u/ann/mcp/linear');
    assert.equal(seen[0].headers.authorization, 'Bearer k', 'the gateway checks its key itself');
    assert.equal(seen[0].headers.cookie, undefined);
    assert.equal(seen[0].headers['x-taskdesk-net'], undefined);
    assert.equal(seen[0].headers['tailscale-user-login'], undefined);

    const other = await call('/gateway/u/ann/mcp/linear', { host: '127.0.0.1', 'x-test-person': 'bob' });
    assert.equal(other.status, 404, 'another person\'s id');
    assert.deepEqual(JSON.parse(other.body), { error: 'not found' });
    assert.equal((await call('/gateway/u/ann/connectors', { host: 'evil.example', 'x-test-person': 'ann' })).status, 404, 'a foreign Host (DNS rebinding)');
    assert.equal((await call('/gateway/u/ann/connectors', { host: '127.0.0.1' })).status, 404, 'nobody known');
    assert.equal((await call('/gateway/u/ann/../bob/connectors', { host: '127.0.0.1', 'x-test-person': 'ann' })).status, 404);
    assert.equal(seen.length, 1, 'nothing else reached the gateway');
  } finally {
    await new Promise<void>((r) => web.close(() => r()));
    await new Promise<void>((r) => gw.close(() => r()));
  }
});

test('proxyGateway: an upstream that breaks after the header breaks the answer, no 502 text appended', async () => {
  const gw = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: one\n\n', () => req.socket.destroy());
  });
  await new Promise<void>((r) => gw.listen(0, '127.0.0.1', () => r()));
  const front = http.createServer((req, res) => proxyGateway(req, res, { port: (gw.address() as AddressInfo).port, path: '/u/alice/mcp/linear' }));
  await new Promise<void>((r) => front.listen(0, '127.0.0.1', () => r()));
  try {
    const got = await new Promise<{ status: number; body: string; complete: boolean }>((resolve) => {
      http.get({ host: '127.0.0.1', port: (front.address() as AddressInfo).port, path: '/gateway/u/alice/mcp/linear' }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('error', () => {});
        res.on('close', () => resolve({ status: res.statusCode ?? 0, body, complete: res.complete }));
      }).on('error', () => {});
    });
    assert.deepEqual(got, { status: 200, body: 'data: one\n\n', complete: false });
  } finally {
    front.close();
    gw.close();
  }
});
