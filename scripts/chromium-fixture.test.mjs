import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { parseDevToolsEndpoint, qualifyNavigation, waitForBrowserEndpoint } from './chromium-fixture.mjs';

const portFile = '45678\n/devtools/browser/01234567-0123-0123-0123-0123456789ab\n';

test('a zero exit from the launcher leaves readiness waiting for the actual browser', async () => {
  let reads = 0;
  const endpoint = await waitForBrowserEndpoint({ readEndpoint: () => {
    reads++;
    if (reads === 1) throw Object.assign(new Error('Browser held the file'), { code: 'EBUSY' });
    return reads === 3 ? portFile : '';
  },
    launcher: () => ({ code: 0 }), signal: AbortSignal.timeout(500), interval: 1 });
  assert.equal(endpoint, 'ws://127.0.0.1:45678/devtools/browser/01234567-0123-0123-0123-0123456789ab');
  assert.equal(reads, 3);
  assert.equal(parseDevToolsEndpoint('45678\n//example.test/'), null);
  assert.equal(parseDevToolsEndpoint(portFile.replace('45678', '99999')), null);
  await assert.rejects(waitForBrowserEndpoint({ readEndpoint: () => '', launcher: () => ({ code: 1 }),
    signal: AbortSignal.timeout(500) }), { code: 'launcher-failed' });
});

test('fixture remains reachable until the document URL and marker are verified', async () => {
  let hits = 0;
  let closed = false;
  const marker = 'fixture marker';
  const server = createServer((req, res) => { hits++; res.end(req.url === '/probe' ? marker : 'wrong document'); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/probe`;
  let text;
  const connection = { async send(method) {
    if (method === 'Page.navigate') {
      await delay(10);
      text = await (await fetch(url)).text();
    }
    return { targetId: 'target', sessionId: 'session', result: { value: { url, marker: text } } };
  } };
  try {
    await qualifyNavigation({ attach: async () => connection, close: async () => { closed = true; } }, url, marker,
      AbortSignal.timeout(2000));
    assert.equal(hits, 1);
    assert.ok(closed);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});

test('navigation failure, timeout and cancellation each close exactly the owned fixture', async () => {
  for (const mode of ['navigation-failed', 'timeout', 'cancelled']) {
    const controller = new AbortController();
    const signal = mode === 'timeout' ? AbortSignal.timeout(20) : controller.signal;
    if (mode === 'cancelled') setTimeout(() => controller.abort(), 10);
    let closes = 0;
    const connection = { async send(method) {
      if (method === 'Page.navigate' && mode === 'navigation-failed') return { errorText: 'navigation denied' };
      return { result: { value: { url: 'about:blank', marker: 'unexpected' } } };
    } };
    await assert.rejects(qualifyNavigation({ attach: async () => connection, close: async () => { closes++; } },
      'http://127.0.0.1:44555/probe', 'expected', signal), mode === 'navigation-failed'
      ? { code: mode } : { name: mode === 'timeout' ? 'TimeoutError' : 'AbortError' });
    assert.equal(closes, 1);
  }
});
