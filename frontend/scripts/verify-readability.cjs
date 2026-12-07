// Fictional, offline regression checks. Never loads account controllers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const React = require('react');
const { loadSource, render } = require('./verify-vault-ui.cjs');
const Icon = loadSource('src/components/vault/VaultItemIcon.tsx').default;
const Travel = loadSource('src/components/workspace/TravelWorkspace.tsx').default;
const VaultRow = loadSource('src/pages/vault/VaultRow.jsx').default;
const { travelProps } = require('./ui-preview-fixtures.cjs');
let checks = 0;
const check = (name, fn) => { fn(); checks++; console.log('PASS: ' + name); };
const view = (component, props) => render(React.createElement(component, props));
check('Every non-login item keeps its Vault type artwork instead of a remote logo', () => {
  for (const [kind, icon] of Object.entries({note:'file-text',card:'credit-card',identity:'user',sshkey:'key'})) {
    const html = view(Icon, { itemType: kind, url: 'https://example.com' });
    assert.match(html, new RegExp('lucide-' + icon));
    assert.doesNotMatch(html, /<img/);
    assert.match(html, /aria-hidden="true"/);
  }
});
check('Login artwork makes no URL-dependent image requests', () => {
  const html = view(Icon, { itemType:'login' });
  assert.match(html, /lucide-globe/);
  assert.doesNotMatch(html, /<img/);
});
check('Vault launch actions only open http and https destinations', () => {
  const source = fs.readFileSync('src/pages/vault/VaultRow.jsx','utf8');
  assert.match(source, /const candidate = \/\^\[a-z\]\[a-z0-9\+\.\-\]\*:\//);
  assert.match(source, /new URL\(candidate\)/);
  assert.match(source, /parsed\.protocol !== 'https:' && parsed\.protocol !== 'http:'/);
  assert.doesNotMatch(source, /if \(\/\^\[a-z\]\[a-z0-9\+\.\-\]\*:\/\\\\\/\\\\\/.*return trimmed/);
});
check('Travel and Vault use exactly the same login logo URL', () => {
  const item = { ...travelProps.items[0], url:'https://www.example.com/account' };
  const travel = view(Travel, { ...travelProps, items:[item] });
  const vault = view(VaultRow, { item, isSelected:false, onToggleSelection() {} });
  const src = html => html.match(/<img[^>]*src="([^"]+)"/)[1];
  assert.equal(src(travel), src(vault));
  assert.match(travel, /zk-vault-item-icon/); assert.doesNotMatch(travel, /zk-travel-item-type/);
});
check('Hidden packing items keep the same semantic icons', () => {
  const html = view(Travel, travelProps);
  assert.match(html, /data-hidden="true"[^]*?data-kind="card"/);
  assert.match(html, /lucide-file-text/);
});
check('Locked, loading or failed Travel views do not render item logos or titles', () => {
  for (const state of [{isUnlocked:false},{isLoading:true},{loadError:'Example unavailable'}]) {
    const html = view(Travel, {...travelProps,...state});
    assert.doesNotMatch(html, /zk-vault-item-icon|Example mail/);
  }
});
check('Readability is loaded globally without changing font families or removing general focus', () => {
  const css = fs.readFileSync('src/styles/readability.css','utf8');
  assert.match(fs.readFileSync('src/main.tsx','utf8'), /styles\/readability.css/);
  assert.doesNotMatch(css, /font-family:|\*\s*\{[^}]*outline:\s*none/);
  assert.match(css, /\.zk-dev-search, \.zk-travel-search/);
  assert.match(fs.readFileSync('src/styles/devices-workspace.css','utf8'), /\.zk-dev-search:focus-within\{outline:2px solid/);
});
check('Public share recipient route uses the new light UI and avoids unsafe opens', () => {
  const app = fs.readFileSync('src/App.tsx','utf8');
  const source = fs.readFileSync('src/pages/SharedSecretView.tsx','utf8');
  const css = fs.readFileSync('src/styles/shared-secret.css','utf8');
  assert.match(app, /path="\/share\/:token"/);
  assert.match(source, /styles\/shared-secret.css/);
  assert.match(source, /className="zk-public-share"/);
  assert.match(css, /\.zk-public-share/);
  for (const oldCopy of ['Secure Shared Secret', 'Link Details', 'Decrypted Secret', 'shadow-glass', 'backdrop-blur-3xl', 'bg-black/30']) {
    assert.equal(source.includes(oldCopy), false, oldCopy);
  }
  assert.ok(source.indexOf('!effectiveRecipientPrivateKey') < source.indexOf('openPublicShare(token'), 'private key must be checked before consuming a public share view');
  assert.match(source, /window\.history\.replaceState/);
  assert.match(source, /getSafeHttpUrl/);
  assert.doesNotMatch(source, /href=\{field\.value\}/);
});
console.log(checks + ' readability and shared-logo checks passed.');
