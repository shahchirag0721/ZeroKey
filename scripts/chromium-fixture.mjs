import { spawn, execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { addAbortListener } from 'node:events';

const run = promisify(execFile);

export function parseDevToolsEndpoint(text) {
  const [port, socket, extra] = text.trim().split(/\r?\n/);
  return !extra && /^[1-9][0-9]{0,4}$/.test(port) && Number(port) <= 65535
    && /^\/devtools\/browser\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(socket)
    ? `ws://127.0.0.1:${port}${socket}` : null;
}

export async function waitForBrowserEndpoint({ readEndpoint, launcher, signal, interval = 50 }) {
  for (;;) {
    signal.throwIfAborted();
    const result = launcher();
    if (result?.spawnError || result?.signal || Number.isInteger(result?.code) && result.code !== 0) {
      throw Object.assign(new Error('Chromium launcher failed.'), { code: 'launcher-failed' });
    }
    // Windows can temporarily lock the port file while Chromium publishes it.
    let text;
    try { text = await readEndpoint(); }
    catch (error) { if (error.code !== 'EBUSY' && error.code !== 'ENOENT') throw error; }
    const endpoint = text && parseDevToolsEndpoint(text);
    if (endpoint) return endpoint;
    await delay(interval, undefined, { signal });
  }
}

function connect(url, signal) {
  signal.throwIfAborted();
  const ws = new WebSocket(url);
  const pending = new Map();
  const opened = Promise.withResolvers();
  let id = 0;
  const close = () => ws.close();
  signal.addEventListener('abort', close, { once: true });
  ws.addEventListener('open', opened.resolve, { once: true });
  ws.addEventListener('error', () => opened.reject(new Error('Chromium debugging connection failed.')), { once: true });
  ws.addEventListener('close', () => {
    signal.removeEventListener('abort', close);
    const error = new Error('Chromium debugging connection closed.');
    opened.reject(error);
    for (const job of pending.values()) job.reject(error);
    pending.clear();
  }, { once: true });
  ws.addEventListener('message', ({ data }) => {
    const response = JSON.parse(data);
    const job = pending.get(response.id);
    if (!job) return;
    pending.delete(response.id);
    if (response.error) job.reject(new Error('Chromium debugging command failed.'));
    else job.resolve(response.result);
  });
  return opened.promise.then(() => ({
    close,
    send(method, params, sessionId) {
      if (ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error('Chromium debugging connection is unavailable.'));
      const job = Promise.withResolvers();
      const commandId = ++id;
      pending.set(commandId, job);
      try { ws.send(JSON.stringify({ id: commandId, method, params, sessionId })); }
      catch (error) { pending.delete(commandId); job.reject(error); }
      return job.promise;
    },
  }));
}

export async function navigateFixture(connection, url, marker, signal) {
  const { targetId } = await connection.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await connection.send('Target.attachToTarget', { targetId, flatten: true });
  const nav = await connection.send('Page.navigate', { url }, sessionId);
  if (nav.errorText) throw Object.assign(new Error('Chromium navigation failed.'), { code: 'navigation-failed' });
  for (;;) {
    signal.throwIfAborted();
    const { result } = await connection.send('Runtime.evaluate', {
      expression: '({url: location.href, marker: document.body?.textContent})', returnByValue: true,
    }, sessionId);
    if (result?.value?.url === url && result.value.marker === marker) return;
    await delay(50, undefined, { signal });
  }
}

export async function qualifyNavigation(browser, url, marker, signal) {
  let remove;
  try {
    signal.throwIfAborted();
    const aborted = new Promise((_, reject) => {
      remove = addAbortListener(signal, () => reject(signal.reason));
    });
    await Promise.race([
      browser.attach(signal).then(connection => navigateFixture(connection, url, marker, signal)), aborted,
    ]);
  } finally {
    remove?.[Symbol.dispose]();
    await browser.close();
  }
}

export function startChromium({ executable, profile, logFile }) {
  let launcher = null;
  let connection;
  let closing;
  let stderr = '';
  const lifetime = new AbortController();
  const child = spawn(executable, [
    '--headless=new', '--no-first-run', '--disable-background-networking', '--disable-extensions', '--disable-sync',
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    ...(logFile ? ['--enable-logging', '--v=1'] : []),
  ], { windowsHide: true, env: { ...process.env, ...(logFile && { CHROME_LOG_FILE: logFile }) },
    stdio: ['ignore', 'ignore', 'pipe'] });
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8192); });
  child.once('error', error => { launcher = { spawnError: error.code }; });
  child.once('exit', (code, signal) => { launcher = { code, signal }; });

  return {
    status: () => ({ launcher, launcherPid: child.pid, stderr }),
    async attach(signal) {
      const readiness = AbortSignal.any([signal, lifetime.signal]);
      const endpoint = await waitForBrowserEndpoint({
        readEndpoint: () => readFile(join(profile, 'DevToolsActivePort'), 'utf8'),
        launcher: () => launcher, signal: readiness,
      });
      readiness.throwIfAborted();
      let detach;
      const cancelled = new Promise((_, reject) => {
        detach = () => { lifetime.abort(readiness.reason); reject(readiness.reason); };
        readiness.addEventListener('abort', detach, { once: true });
      });
      try { connection = await Promise.race([connect(endpoint, lifetime.signal), cancelled]); }
      finally { readiness.removeEventListener('abort', detach); }
      return connection;
    },
    close() {
      return closing ??= closeFixture();
    },
  };

  async function closeFixture() {
    if (connection) await Promise.race([connection.send('Browser.close').catch(() => undefined), delay(500)]);
    lifetime.abort();
    if (!launcher) child.kill();
    if (process.platform === 'win32' && child.pid) {
      const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-File',
        fileURLToPath(new URL('./stop-chromium-fixture.ps1', import.meta.url)), profile, basename(executable)],
      { windowsHide: true, timeout: 10_000, maxBuffer: 16_384 });
      return JSON.parse(stdout);
    }
    return { profileSweep: false };
  }
}
