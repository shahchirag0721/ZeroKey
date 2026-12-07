import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { freemem, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { qualifyNavigation, startChromium } from '../../scripts/chromium-fixture.mjs';

const floorMiB = 700;
const availableMiB = () => Math.floor(freemem() / 1048576);
const paths = {
  edge: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  chrome: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
};
const target = process.argv[2];
if (!(target === 'edge' || target === 'chrome')) throw new Error('Choose edge or chrome.');
const output = fileURLToPath(new URL('../../runtime/shared-rust-core-foundation/browser-startup/attempts/', import.meta.url));
await mkdir(output, { recursive: true });
const attempt = await mkdtemp(join(output, `${target}-`));
const receipt = join(attempt, 'startup.json');
const startedAt = new Date().toISOString();
const initialMiB = availableMiB();
const evidence = {
  browser: target, node: process.version, startedAt,
  totalMiB: Math.floor(totalmem() / 1048576), initialMiB, floorMiB,
};
try {
  Object.assign(evidence, initialMiB < floorMiB
    ? { status: 'memory-blocked-before-setup' }
    : await probe(paths[target]));
} catch (error) {
  Object.assign(evidence, { status: 'fixture-error', fixtureError: error.code ?? error.name });
}
await writeFile(receipt, JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ ...evidence, receipt }));
if (evidence.status !== 'passed') process.exitCode = evidence.status.startsWith('memory-blocked') ? 2 : 1;

async function probe(executable) {
  const setupStarted = performance.now();
  const profile = join(attempt, 'profile');
  await mkdir(profile);
  const logFile = join(attempt, 'launch.log');
  let hits = 0;
  let markerSeen = false;
  let minimumMiB = initialMiB;
  let memoryBlocked = false;
  let timedOut = false;
  let browser;
  const marker = 'zerokey-isolated-browser-startup-ok';
  const server = createServer((req, res) => {
    if (req.url !== '/launch-probe') {
      res.writeHead(404).end();
      return;
    }
    hits++;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'" })
      .end(`<!doctype html><p>${marker}</p>`);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  let navigationError;
  let cleanup;
  let prelaunchMiB;
  let browserStarted;
  try {
    prelaunchMiB = availableMiB();
    minimumMiB = Math.min(minimumMiB, prelaunchMiB);
    if (prelaunchMiB < floorMiB) {
      return { prelaunchMiB, minimumMiB, status: 'memory-blocked-before-launch' };
    }
    const page = `http://127.0.0.1:${server.address().port}/launch-probe`;
    browserStarted = performance.now();
    const controller = new AbortController();
    const cancel = () => controller.abort(new Error('Cancelled by operator.'));
    process.once('SIGINT', cancel);
    process.once('SIGTERM', cancel);
    browser = startChromium({ executable, profile, logFile });
    const sample = setInterval(() => {
      minimumMiB = Math.min(minimumMiB, availableMiB());
      if (minimumMiB < floorMiB) {
        memoryBlocked = true;
        controller.abort(new Error('Chromium crossed the memory floor.'));
      }
    }, 200);
    const timeout = setTimeout(() => { timedOut = true; controller.abort(new Error('Navigation timed out.')); }, 20_000);
    try {
      await qualifyNavigation(browser, page, marker, controller.signal);
      markerSeen = true;
    } catch (error) {
      navigationError = error.code ?? (controller.signal.aborted ? 'cancelled' : 'navigation-unobserved');
    } finally {
      cleanup = await browser.close().catch(error => ({ profileSweep: false, error: error.code ?? error.name }));
      clearInterval(sample);
      clearTimeout(timeout);
      process.removeListener('SIGINT', cancel);
      process.removeListener('SIGTERM', cancel);
    }
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  const logSize = await stat(logFile).then(info => info.size, () => 0);
  const log = logSize && logSize <= 1024 * 1024 ? await readFile(logFile, 'utf8') : '';
  const { stderr, ...processResult } = browser.status();
  const diagnostics = (stderr + '\n' + log).split(/\r?\n/)
    .filter(line => /\b(?:ERROR|FATAL|WARNING|denied|sandbox|exception)\b/i.test(line))
    .slice(-12).map(line => line.slice(0, 400));
  return {
    prelaunchMiB, minimumMiB, hits, markerSeen, processResult, cleanup, navigationError, logSize, diagnostics,
    setupMs: Math.round(browserStarted - setupStarted), elapsedMs: Math.round(performance.now() - browserStarted),
    status: memoryBlocked ? 'memory-blocked' : timedOut ? 'timed-out'
      : !cleanup.profileSweep ? 'cleanup-unverified'
        : navigationError ?? (hits > 0 && markerSeen ? 'passed' : 'navigation-unobserved'),
  };
}
