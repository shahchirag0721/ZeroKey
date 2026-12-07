// Public website icons only. This fixture never reads a user's vault or session.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '..');
const output = fs.mkdtempSync(path.resolve(root, '../runtime/vault-icons-'));
const source = `
import { createRoot } from 'react-dom/client';
import VaultWebsiteIcon from '@/components/vault/VaultWebsiteIcon';
const root = createRoot(document.getElementById('root'));
function render(first = 'https://soundcloud.com/user-998586908?private=not-sent#account') {
  root.render(<main>
    <div id="first"><VaultWebsiteIcon website={first} allowRemote />Saved website</div>
    <div id="wiki"><VaultWebsiteIcon website="https://wikipedia.org/wiki/Example" allowRemote />Wikipedia</div>
    <div id="stack"><VaultWebsiteIcon website="https://stackoverflow.com/questions/123" allowRemote />Stack Overflow</div>
    <div id="draft"><VaultWebsiteIcon website="https://soundcloud.com/" allowRemote={false} />Unsaved field</div>
    <div id="local"><VaultWebsiteIcon website="http://localhost:5173" allowRemote />Local website</div>
  </main>);
}
render();
const wait = () => new Promise(resolve => setTimeout(resolve, 50));
async function until(test) {
  for (let i=0;i<400;i++) { if (test()) return; await wait(); }
  throw new Error('Expected icon state did not appear');
}
function check(ok, message) { if (!ok) throw new Error(message); }
(async () => {
  await until(() => ['first','wiki','stack'].every(id => {
    const image = document.querySelector('#'+id+' img');
    return image?.naturalWidth > 0 && getComputedStyle(image).visibility === 'visible';
  }));
  check(!document.querySelector('#draft img') && !document.querySelector('#local img'), 'Unsaved or local address triggered remote lookup');
  const first = document.querySelector('#first img');
  check(first.src === 'https://icons.bitwarden.net/soundcloud.com/icon.png' && first.referrerPolicy === 'no-referrer', 'Lookup disclosed URL parts or referrer');
  first.dispatchEvent(new Event('error'));
  await until(() => !document.querySelector('#first img') && document.querySelector('#first .lucide-globe'));
  render('https://stackoverflow.com/questions/456?private=not-sent');
  await until(() => document.querySelector('#first img')?.naturalWidth > 0);
  check(document.querySelector('#first img').src === 'https://icons.bitwarden.net/stackoverflow.com/icon.png', 'Changed website kept an old failed icon');
  document.getElementById('result').textContent = 'PASS';
})().catch(error => { document.getElementById('result').textContent = 'FAIL ' + error.message; });
`;
const bundle = buildSync({
  stdin: { contents: source, resolveDir: root, loader: 'tsx' },
  bundle: true, write: false, format: 'iife', jsx: 'automatic',
  loader: { '.css': 'empty', '.ico': 'dataurl', '.png': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"' },
  alias: { '@': path.join(root, 'src') },
});
fs.writeFileSync(path.join(output, 'fixture.js'), bundle.outputFiles[0].text);
fs.writeFileSync(path.join(output, 'fixture.css'),
  fs.readFileSync(path.join(root, 'src/styles/vault-item-icon.css'), 'utf8') +
  'body{font-family:system-ui;padding:40px;background:#f4f8fd}main>div{display:flex;align-items:center;gap:16px;padding:14px}#result{font-weight:700}');
const html = path.join(output, 'fixture.html');
fs.writeFileSync(html, `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https://icons.bitwarden.net"><link rel="stylesheet" href="./fixture.css"></head><body><div id="root"></div><pre id="result">RUNNING</pre><script src="./fixture.js"></script></body></html>`);
const edge = process.env.ORG_TEST_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const run = spawnSync(edge, ['--headless', '--disable-gpu', '--no-first-run', '--disable-extensions',
  '--disable-background-networking', '--user-data-dir=' + path.join(output, 'profile'),
  '--window-size=1000,700', '--virtual-time-budget=25000', '--dump-dom',
  '--screenshot=' + path.join(output, 'icons.png'), pathToFileURL(html).href],
{ windowsHide: true, encoding: 'utf8', timeout: 45000, maxBuffer: 2 * 1024 * 1024 });
const verdict = run.stdout?.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
assert.equal(verdict, 'PASS', (verdict || run.error || run.stderr) + ' ' + output);
console.log('PASS real browser icon downloads, restricted CSP, changed website, error fallback and draft/local privacy');
console.log(path.join(output, 'icons.png'));
