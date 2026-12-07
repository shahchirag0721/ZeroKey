// Rasterize ZeroKey's own vector source. No network or account access.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const output = path.resolve('public/brand');
const scratch = fs.mkdtempSync(path.resolve('../runtime/brand-render-'));
const svg = fs.readFileSync(path.join(output, 'zerokey-symbol.svg'), 'utf8');
const imageUrl = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
const page = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline';"></head><body><script>
const img = new Image(); img.onload = () => {
  const results = {};
  for (const size of [16,32,64,180,512]) {
    const canvas = document.createElement('canvas'); canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (size === 180) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0,0,size,size); ctx.drawImage(img,12,12,size-24,size-24); }
    else ctx.drawImage(img,0,0,size,size);
    results[size] = canvas.toDataURL('image/png').split(',')[1];
  }
  const pre = document.createElement('pre'); pre.id = 'brand-renders'; pre.textContent = JSON.stringify(results); document.body.append(pre);
}; img.src = ${JSON.stringify(imageUrl)};
</script></body></html>`;
const html = path.join(scratch, 'render.html');
fs.writeFileSync(html, page);
const result = spawnSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--disable-sync', '--disable-extensions', '--user-data-dir=' + path.join(scratch, 'profile'), '--virtual-time-budget=1500', '--dump-dom', pathToFileURL(html).href], { windowsHide: true, timeout: 30000, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 });
if (result.error) throw result.error;
const match = result.stdout.match(/<pre id="brand-renders">([^<]+)<\/pre>/);
assert.ok(match, 'Offline brand rendering must return PNG data.');
for (const [size, encoded] of Object.entries(JSON.parse(match[1]))) {
  const bytes = Buffer.from(encoded, 'base64');
  assert.equal(bytes.readUInt32BE(16), Number(size)); assert.equal(bytes.readUInt32BE(20), Number(size));
  const name = size === '180' ? 'apple-touch-icon.png' : size === '512' ? 'zerokey-symbol-512.png' : 'favicon-' + size + '.png';
  fs.writeFileSync(path.join(output, name), bytes);
  console.log('RENDERED ' + name + ' (' + size + '×' + size + ')');
}
