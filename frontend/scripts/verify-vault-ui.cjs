const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const parser = require('@babel/parser');
const postcss = require('postcss');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { MemoryRouter } = require('react-router-dom');

const sourceCache = new Map();
function loadSource(file) {
  const resolved = path.resolve(file);
  if (sourceCache.has(resolved)) return sourceCache.get(resolved).exports;
  const result = ts.transpileModule(fs.readFileSync(resolved, 'utf8'), { fileName: resolved, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } });
  const compiled = new Module(resolved, module);
  sourceCache.set(resolved, compiled);
  compiled.filename = resolved;
  compiled.paths = module.paths;
  compiled.require = id => {
    if (id.endsWith('.css')) return {};
    if (id.startsWith('@/') || id.startsWith('.')) {
      const base = id.startsWith('@/') ? path.resolve('src', id.slice(2)) : path.resolve(path.dirname(resolved), id);
      const local = [base, base + '.ts', base + '.tsx', base + '.js', base + '.jsx'].find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
      if (local && /\.(ico|png)$/.test(local)) return '/fixture-assets/' + path.basename(local);
      if (local) return loadSource(local);
    }
    return module.require(id);
  };
  compiled._compile(result.outputText, compiled.filename);
  return compiled.exports;
}
let checks = 0;
function check(label, callback) { callback(); checks++; console.log('PASS: ' + label); }
const model = loadSource('src/lib/vaultInsights.ts');
const ui = loadSource('src/components/workspace/VaultInsights.tsx');
const now = new Date('2026-09-08T12:00:00Z');

check('Empty vault has no invented password score', () => {
  assert.equal(model.getPasswordHealth([]).score, null);
  assert.equal(model.getPasswordHealth([{ id: 'unreadable', decryptError: true }]).score, null);
});
check('Password categories are exclusive and unreadable entries are excluded', () => {
  const result = model.getPasswordHealth([
    { id: 'a', password: 'V7!qM2#pL9@xT4$r' }, { id: 'b', password: 'password' },
    { id: 'c', password: 'Repeated9$Secret!' }, { id: 'd', password: 'Repeated9$Secret!' },
    { id: 'e', password: 'Unable to decrypt', decryptError: true }, { id: 'f', itemType: 'note' },
  ]);
  assert.deepEqual(result.stats, { total: 4, strong: 1, medium: 0, weak: 1, reused: 2 });
  assert.equal(result.unavailable, 1);
  assert.equal(result.score, 25);
});
check('Composition includes unknown types without prototype collisions', () => {
  const counts = model.getVaultComposition([{ itemType: 'login' }, { itemType: 'CARD' }, {}, { itemType: '__proto__' }, { itemType: 'constructor' }]);
  assert.equal(counts.login, 2); assert.equal(counts.card, 1); assert.equal(counts.other, 2);
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), 5);
});
check('30-day chart handles boundaries, missing dates and future timestamps', () => {
  const days = model.getVaultAdditionDays([
    { createdAt: '2026-08-10T00:00:00Z' }, { createdAt: '2026-08-09T23:59:59Z' },
    { createdAt: '2026-09-08T11:00:00Z' }, { createdAt: '2026-09-08T13:00:00Z' },
    { createdAt: 'invalid' }, {},
  ], now);
  assert.equal(days.length, 30); assert.equal(days[0].date, '2026-08-10'); assert.equal(days[29].date, '2026-09-08');
  assert.equal(days[0].count, 1); assert.equal(days[29].count, 1);
  assert.equal(days.reduce((sum, day) => sum + day.count, 0), 2);
});
check('Calendar chart correctly includes leap day', () => {
  const days = model.getVaultAdditionDays([{ createdAt: '2024-02-29T12:00:00Z' }], new Date('2024-03-01T12:00:00Z'));
  assert.equal(days.find(day => day.date === '2024-02-29').count, 1);
});
const render = element => {
  const errors = [];
  const original = console.error;
  console.error = (...values) => errors.push(values.map(String).join(' '));
  try {
    const html = renderToStaticMarkup(React.createElement(MemoryRouter, null, element));
    assert.deepEqual(errors, [], 'React render must not emit warnings');
    return html;
  } finally { console.error = original; }
};
check('Meter exposes numeric semantics and clamps invalid ranges', () => {
  const html = render(React.createElement(ui.HealthMeter, { value: 140, label: 'Password health' }));
  assert.match(html, /role="meter"/); assert.match(html, /aria-valuenow="100"/); assert.doesNotMatch(html, /NaN/);
});
check('Unavailable meter does not claim a zero score', () => {
  const html = render(React.createElement(ui.HealthMeter, { value: null, label: 'Password health' }));
  assert.match(html, /unavailable/); assert.doesNotMatch(html, /aria-valuenow/);
});
check('Zero-additions chart has explicit empty copy and an accessible data table', () => {
  const html = render(React.createElement(ui.default, { composition: model.EMPTY_COMPOSITION, additions: model.getVaultAdditionDays([], now), available: true }));
  assert.match(html, /No items added/); assert.match(html, /View daily counts/); assert.match(html, /<caption>/); assert.match(html, /not a sign-in activity chart/);
});
check('Loading insights do not render sample chart data', () => {
  const html = render(React.createElement(ui.default, { composition: model.EMPTY_COMPOSITION, additions: [], available: false }));
  assert.match(html, /when vault data is available/); assert.doesNotMatch(html, /class="zk-additions-chart"/);
});

check('Light startup, autofill and preferences cannot restore forced dark mode', () => {
  const main = fs.readFileSync('src/main.tsx', 'utf8');
  const css = fs.readFileSync('src/index.css', 'utf8');
  assert.doesNotMatch(main, /classList\.add\('dark'\)|colorScheme = 'dark'/);
  assert.doesNotMatch(css, /color-scheme:\s*dark|1000px #0d141c/);
  for (const name of ['src/lib/securityPreferences.ts', 'src/lib/securityPreferencesApi.ts', 'src/pages/dashboard/SettingsPage.tsx']) assert.doesNotMatch(fs.readFileSync(name, 'utf8'), /darkMode:\s*true|darkMode = true/);
  assert.doesNotMatch(fs.readFileSync('src/pages/dashboard/DashboardLayout.tsx', 'utf8'), /workspace-legacy/);
});
check('Light foreground and muted copy have at least 4.5:1 contrast', () => {
  const luminance = hex => {
    const rgb = [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
  };
  for (const foreground of ['202a3b', '566276', '145fe4']) assert.ok((luminance('ffffff') + .05) / (luminance(foreground) + .05) >= 4.5, foreground);
});
check('Dark marketing sections keep their outline-button contrast in the light app', () => {
  for (const file of ['src/pages/PublicFeaturePage.tsx', 'src/pages/features/AutofillFeaturePage.tsx']) {
    assert.match(fs.readFileSync(file, 'utf8'), /bg-transparent hover:bg-white\/10 text-white hover:text-white/);
  }
});
const loading = loadSource('src/components/LoadingState.tsx');
const loadingMark = loadSource('src/components/ui/ZeroKeyLoader.tsx');
check('ZeroKey loading has a named status, brand art and no invented percentage', () => {
  const html = render(React.createElement(loading.default, { title: 'Opening your vault' }));
  assert.match(html, /role="status"/); assert.match(html, /Opening your vault/);
  assert.match(html, /zk-symbol-motion/); assert.doesNotMatch(html, /aria-valuenow|progressbar|NaN|%/);
  assert.equal((html.match(/role="status"/g) || []).length, 1);
});
check('Measured loading progress is finite, clamped and accessible', () => {
  for (const [input, expected] of [[-10, 0], [43.6, 44], [110, 100]]) {
    const html = render(React.createElement(loading.default, { progress: input, statusLabel: 'Import progress' }));
    assert.match(html, new RegExp(`aria-valuenow="${expected}"`)); assert.match(html, /aria-label="Import progress"/);
  }
  for (const progress of [NaN, Infinity]) assert.doesNotMatch(render(React.createElement(loading.default, { progress })), /aria-valuenow|NaN|Infinity/);
});
check('Inline brand mark is decorative and inherits its button colour', () => {
  const html = render(React.createElement(loadingMark.ZeroKeyMark, { size: 16 }));
  assert.match(html, /aria-hidden="true"/); assert.match(html, /currentColor/); assert.match(html, /width="16"/);
  const spinner = loadSource('src/components/ui/spinner.tsx');
  const status = render(React.createElement(spinner.Spinner));
  assert.match(status, /role="status"/); assert.doesNotMatch(status, /aria-hidden="true"/);
});
check('Loading motion respects reduced motion without JavaScript timers or spinning rings', () => {
  const css = fs.readFileSync('src/styles/zerokey-loader.css', 'utf8');
  assert.match(css, /prefers-reduced-motion:\s*reduce/); assert.match(css, /animation: none !important/);
  assert.doesNotMatch(css, /360deg|blur\(|backdrop-filter/);
  assert.doesNotMatch(fs.readFileSync('src/components/LoadingState.tsx', 'utf8'), /setInterval|setTimeout/);
  for (const file of ['LoginPage', 'SignupPage', 'dashboard/DashboardLayout']) {
    assert.doesNotMatch(fs.readFileSync(`src/pages/${file}.tsx`, 'utf8'), /setDerivationProgress|simulateKeyDerivation|keyDerivationProgress|progressTimer/);
  }
});
check('Tinted surfaces keep readable foreground and status colours', () => {
  const luminance = hex => {
    const rgb = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
  };
  const pairs = ['eaf1ff', 'eaf6f0', 'fff6e5', 'fff0f3', 'e4f2eb', 'f0f3fc', 'e3edff', 'def1e9'].map(bg => ['566276', bg]);
  pairs.push(['ffffff', '145fe4'], ['b7e3ff', '163566'], ['202a3b', 'f1f5fa'], ['636a79', 'e4edfb'], ['5e728a', 'fcfdff'], ['63788f', 'ffffff'], ['77684a', 'faf6eb']);
  for (const [fg, bg] of pairs) {
    const values = [luminance(fg), luminance(bg)].sort((a, b) => a - b);
    assert.ok((values[1] + .05) / (values[0] + .05) >= 4.5, `${fg} on ${bg}`);
  }
});
check('Strength strip shows real exclusive counts, not a decorative percentage', () => {
  const html = render(React.createElement(ui.PasswordHealthBreakdown, { stats: { total: 10, strong: 5, medium: 2, weak: 1, reused: 2 }, available: true }));
  assert.match(html, /5 strong, 2 moderate, 1 weak, 2 reused/);
  assert.match(html, /flex-grow:5/); assert.match(html, /zk-strength-strip/);
  const empty = render(React.createElement(ui.PasswordHealthBreakdown, { stats: model.EMPTY_PASSWORD_HEALTH, available: false }));
  assert.match(empty, /distribution unavailable/); assert.doesNotMatch(empty, /flex-grow/);
});
check('Status cards have real counts, review destinations and honest unavailable results', () => {
  const cards = loadSource('src/components/workspace/SecurityStatusCards.tsx').default;
  const html = render(React.createElement(cards, { weak: 2, reused: 3, compromised: 9, available: true, breachAvailable: false }));
  assert.match(html, /security=weak/); assert.match(html, /security=reused/); assert.match(html, /security=pwned/);
  assert.match(html, /No result available/); assert.doesNotMatch(html, /zk-status-number">9/);
  assert.equal((html.match(/data-state="attention"/g) || []).length, 2);
});
check('Illustrated toolkit points only to existing ZeroKey features', () => {
  const cards = loadSource('src/components/workspace/WorkspaceFeatureCards.tsx').default;
  const html = render(React.createElement(cards));
  for (const route of ['passkeys', 'devices', 'secret-sharing']) assert.match(html, new RegExp(`href="/dashboard/${route}"`));
  assert.equal((html.match(/class="zk-workspace-art /g) || []).length, 3);
  assert.doesNotMatch(html, /<img|<iframe|<video/);
});
check('Lazy vault rows use readable light styles, including badges and menus', () => {
  const row = loadSource('src/pages/vault/VaultRow.jsx').default;
  for (const securityStatus of ['strong', 'medium', 'weak', 'reused', 'na']) {
    const html = render(React.createElement(row, { item: { id: 'fixture', title: 'Example entry', itemType: 'note', notes: 'Preview only' }, securityStatus, isSelected: false, onToggleSelection() {} }));
    assert.match(html, /zk-vault-row-title/); assert.match(html, /Select Example entry/);
    assert.doesNotMatch(html, /text-(?:slate|gray)-[1234]00|hover:text-white/);
  }
  const source = fs.readFileSync('src/pages/vault/VaultRow.jsx', 'utf8');
  assert.doesNotMatch(source, /text-(?:gray|slate|rose|emerald|orange|amber)-[123]00|bg-slate-900|hover:bg-slate-800/);
});
check('Vault favicons resolve from the saved host and provide a standard Login fallback', () => {
  const Icon = loadSource('src/components/vault/VaultWebsiteIcon.tsx').default;
  const profiles = [
    ['https://bo.shoonya.com/reports', 'shoonya.ico'],
    ['https://socialclub.rockstargames.com/signin', 'rockstar.ico'],
    ['https://in.tradingview.com/chart', 'tradingview.ico'],
    ['https://drive.proton.me/u/0', 'proton-drive.ico'],
    ['https://account.proton.me/login', 'proton.ico'],
    ['https://vercel.com/dashboard', 'vercel.ico'],
  ];
  for (const [website, filename] of profiles) {
    const html = render(React.createElement(Icon, { website }));
    assert.ok(html.includes('src="/fixture-assets/' + filename + '"'), website);
    assert.ok(!html.includes(website));
  }
  for (const website of ['', 'https://shoonya.com.example.test', 'https://example.test']) {
    const html = render(React.createElement(Icon, { website }));
    assert.match(html, /data-kind="login"/);
    assert.doesNotMatch(html, /<img/);
  }
  const external = render(React.createElement(Icon, { website: 'https://notshoonya.com/path?private=hidden', allowRemote: true }));
  assert.ok(external.includes('src="https://icons.bitwarden.net/notshoonya.com/icon.png"'));
  assert.ok(external.includes('referrerPolicy="no-referrer"'));
  assert.ok(!external.includes('private=hidden') && !external.includes('/fixture-assets/shoonya.ico'));
  assert.doesNotMatch(render(React.createElement(Icon, { website: 'https://notshoonya.com' })), /<img/);
});
check('Responsive auth uses compact fields without clipping page content', () => {
  const css = fs.readFileSync('src/styles/auth-marketing.css', 'utf8');
  assert.match(css, /min-width: 1024px\) and \(max-height: 700px/);
  assert.match(css, /\.auth-signup-fields \{ grid-template-columns: 1fr/);
  assert.doesNotMatch(css, /\.auth-screen\s*\{[^}]*overflow:\s*hidden/);
  const signup = fs.readFileSync('src/pages/SignupPage.tsx', 'utf8');
  assert.match(signup, /className="auth-signup-fields"/); assert.match(signup, /<PassphraseReadiness/);
  assert.match(fs.readFileSync('src/components/auth/EnrollmentVisuals.tsx','utf8'), /<details><summary>Passphrase checks/);
  for (const id of ['signup-name', 'signup-email', 'signup-password', 'signup-confirm']) assert.match(signup, new RegExp(`id="${id}"`));
});
check('Signup and login have six distinct original story scenes', () => {
  const art = loadSource('src/components/marketing/AuthStoryArtwork.tsx');
  const outputs = ['signup', 'login'].flatMap(variant => [0, 1, 2].map(scene => render(React.createElement(art.default, { variant, scene }))));
  assert.equal(new Set(outputs).size, 6);
  outputs.forEach(html => { assert.match(html, /auth-story-main/); assert.doesNotMatch(html, /<img|<video|<iframe/); });
  assert.equal(new Set(Object.values(art.AUTH_STORIES).flat().map(story => story.accent)).size, 6);
  const css = fs.readFileSync('src/styles/auth-marketing.css', 'utf8');
  assert.doesNotMatch(css, /scale\(\.44\)|scale\(\.65\)/);
});
check('Auth rotation cleans up and respects pause, focus, visibility and reduced motion', () => {
  const source = fs.readFileSync('src/components/AuthVisualPanel.tsx', 'utf8');
  for (const term of ['clearInterval(timer)', 'paused || hovered || focused', 'document.hidden', 'prefers-reduced-motion: reduce', '6500', 'aria-live="off"']) assert.ok(source.includes(term), term);
});
check('Vault collection overview has real counts and hides locked data', () => {
  const component = loadSource('src/components/vault/VaultCollectionOverview.tsx').default;
  const { collectionItems } = require('./ui-preview-fixtures.cjs');
  const html = render(React.createElement(component, { items: collectionItems, folders: 2, available: true, onFilterChange() {} }));
  assert.match(html, /Saved items/); assert.match(html, /Favorites/); assert.match(html, /Password strength/);
  assert.doesNotMatch(html, /Preview-only-NOT-a-secret/);
  const locked = render(React.createElement(component, { items: collectionItems, folders: 999, available: false, onFilterChange() {} }));
  assert.match(locked, /distribution unavailable/); assert.doesNotMatch(locked, /999/);
});
check('Generator workbench preserves options, disabled copy and honest breach state', () => {
  const component = loadSource('src/components/workspace/GeneratorWorkspace.tsx').default;
  const { generatorProps } = require('./ui-preview-fixtures.cjs');
  const html = render(React.createElement(component, generatorProps));
  for (const label of ['Password', 'Passphrase', 'Username', 'History', 'Copy value', 'Applied on next generation', 'Check unavailable']) assert.ok(html.includes(label), label);
  assert.match(html, /aria-label="Include uppercase"/); assert.match(html, /Local strength estimate/);
  const busy = render(React.createElement(component, { ...generatorProps, isGenerating: true }));
  assert.match(busy, /<button(?=[^>]*zk-generator-copy)(?=[^>]*disabled="")[^>]*>/);
});
check('Vault browser keeps small-screen filters and no fixed viewport scroll traps', () => {
  const source = fs.readFileSync('src/pages/Vault.jsx', 'utf8');
  assert.match(source, /aria-label="Filter vault items"/); assert.match(source, /aria-label="Search vault items"/);
  assert.match(source, /className="zk-personal-vault-browser"/); assert.doesNotMatch(source, /calc\(100vh - 160px\)/);
});
check('Brand uses one crisp vector identity with an accessible icon-only lockup', () => {
  const Brand = loadSource('src/components/BrandLogo.tsx').default;
  const Symbol = loadSource('src/components/brand/ZeroKeySymbol.tsx').default;
  const html = render(React.createElement(Brand));
  assert.match(html, /ZeroKey/); assert.doesNotMatch(html, /<img|<filter|<linearGradient/);
  assert.match(render(React.createElement(Brand, { showText: false })), /role="img" aria-label="ZeroKey"/);
  const inline = render(React.createElement(Symbol));
  const source = fs.readFileSync('public/brand/zerokey-symbol.svg', 'utf8');
  for (const match of source.matchAll(/d="([^"]+)"/g)) assert.ok(inline.includes(`d="${match[1]}"`));
});
check('Favicon and touch assets exist at their declared sizes', () => {
  for (const size of [16,32,64,180,512]) {
    const name = size === 180 ? 'apple-touch-icon.png' : size === 512 ? 'zerokey-symbol-512.png' : `favicon-${size}.png`;
    const png = fs.readFileSync('public/brand/' + name);
    assert.equal(png.readUInt32BE(16), size); assert.equal(png.readUInt32BE(20), size);
  }
  const index = fs.readFileSync('index.html', 'utf8');
  for (const asset of ['zerokey-symbol.svg', 'favicon-32.png', 'apple-touch-icon.png']) assert.ok(index.includes('/brand/' + asset));
});
check('Seventeen feature pictograms have distinct drawings and no remote artwork', () => {
  const Pic = loadSource('src/components/workspace/ProductPictogram.tsx').default;
  const outputs = ['vault','weak','reuse','monitor','breach','clear','risk','device','session','activity','history','passkey','platform','autofill','connection','backup','folder'].map(kind => render(React.createElement(Pic, { kind })).replace(/data-kind="[^"]+"/, ''));
  assert.equal(new Set(outputs).size, 17);
  for (const html of outputs) { assert.match(html, /aria-hidden="true"/); assert.doesNotMatch(html, /<img|<image|<filter|<linearGradient/); }
});
check('Passkeys show actual records and preserve the vault-unlock caveat', () => {
  const Workspace = loadSource('src/components/workspace/PasskeysWorkspace.tsx').default;
  const { passkeyProps } = require('./ui-preview-fixtures.cjs');
  const html = render(React.createElement(Workspace, passkeyProps));
  for (const label of ['2 registered', 'Personal laptop', 'Backup security key', 'master passphrase still unlocks', 'Not used yet', 'Credential details']) assert.ok(html.includes(label), label);
  assert.match(html, /aria-label="Verify Personal laptop"/); assert.match(html, /aria-label="Remove Personal laptop"/);
});
check('Passkeys distinguish pending, empty and failed data without invented counts', () => {
  const Workspace = loadSource('src/components/workspace/PasskeysWorkspace.tsx').default;
  const { passkeyProps } = require('./ui-preview-fixtures.cjs');
  const pending = render(React.createElement(Workspace, { ...passkeyProps, passkeys: [], isLoading: true, hasLoaded: false }));
  assert.match(pending, /Loading your passkeys/); assert.doesNotMatch(pending, /0 registered|Your first passkey starts/);
  const empty = render(React.createElement(Workspace, { ...passkeyProps, passkeys: [] }));
  assert.match(empty, /0 registered/); assert.match(empty, /Your first passkey starts/);
  const error = render(React.createElement(Workspace, { ...passkeyProps, passkeys: [], hasLoaded: false, loadError: 'Example connection failure' }));
  assert.match(error, /role="alert"/); assert.match(error, /Try again/); assert.doesNotMatch(error, /0 registered|Your first passkey starts/);
});
check('Unsupported and busy browser states disable passkey actions', () => {
  const Workspace = loadSource('src/components/workspace/PasskeysWorkspace.tsx').default;
  const { passkeyProps } = require('./ui-preview-fixtures.cjs');
  for (const override of [{ secureContext: false }, { isCheckingSupport: true }, { isRegistering: true }, { busyCredentialId: 'preview-1' }]) {
    const html = render(React.createElement(Workspace, { ...passkeyProps, ...override }));
    assert.match(html, /<button(?=[^>]*type="submit")(?=[^>]*disabled="")[^>]*>/);
    assert.match(html, /<button(?=[^>]*aria-label="Verify Personal laptop")(?=[^>]*disabled="")[^>]*>/);
  }
});
check('Advisor and Travel use twelve distinct original vector scenes', () => {
  const Advisor = loadSource('src/components/workspace/AdvisorArtwork.tsx').default;
  const Travel = loadSource('src/components/workspace/TravelArtwork.tsx').default;
  const art = [
    ...['desk','weak','reused','pwned','2fa','breach','scan'].map(kind => render(React.createElement(Advisor, { kind }))),
    ...['journey','minimal','work','finance','custom'].map(kind => render(React.createElement(Travel, { kind }))),
  ];
  assert.equal(new Set(art).size, 12);
  for (const html of art) { assert.match(html, /aria-hidden="true"/); assert.doesNotMatch(html, /<image|<img|<iframe|<video/); }
});
check('Advisor renders real password counts and distinct illustrated action guides', () => {
  const Workspace = loadSource('src/components/workspace/AdvisorWorkspace.tsx').default;
  const { advisorProps } = require('./ui-preview-fixtures.cjs');
  const html = render(React.createElement(Workspace, advisorProps));
  assert.match(html, /7 strong, 2 moderate, 1 weak, 2 reused/);
  for (const action of ['pwned','reused','weak','breach']) assert.ok(html.includes(`data-guide="${action}"`));
  assert.match(html, /About 15 min/); assert.match(html, /not an overall safety score/);
});
check('Advisor hides findings and item names in locked, pending and error states', () => {
  const Workspace = loadSource('src/components/workspace/AdvisorWorkspace.tsx').default;
  const { advisorProps } = require('./ui-preview-fixtures.cjs');
  for (const override of [{ isUnlocked: false }, { isLoading: true }, { loadError: 'Example failure' }, { hasData: false }]) {
    const html = render(React.createElement(Workspace, { ...advisorProps, ...override }));
    assert.doesNotMatch(html, /Example mail|Example community|Review a compromised password|data-guide="pwned"/);
    assert.match(html, /Password distribution unavailable/);
  }
});
check('Advisor pending and unknown states do not invent progress or protection', () => {
  const Workspace = loadSource('src/components/workspace/AdvisorWorkspace.tsx').default;
  const { advisorProps } = require('./ui-preview-fixtures.cjs');
  const pending = render(React.createElement(Workspace, { ...advisorProps, isAnalyzing: true }));
  assert.match(pending, /role="status"/); assert.doesNotMatch(pending, /aria-valuenow|92%|100%/);
  const unknown = render(React.createElement(Workspace, { ...advisorProps, twoFactorEnabled: null, breachStats: null, pwnedUnavailable: true }));
  assert.match(unknown, /Check unavailable/); assert.equal((unknown.match(/Status unavailable/g) || []).length, 2);
  const controller = fs.readFileSync('src/pages/dashboard/AISecurityAdvisor.tsx', 'utf8');
  assert.doesNotMatch(controller, /setAnalysisProgress|baseScore|securityScore/);
  assert.match(controller, /requestVersion !== loadVersion.current/);
});
check('Travel labels draft and applied state separately and explains its local boundary', () => {
  const Workspace = loadSource('src/components/workspace/TravelWorkspace.tsx').default;
  const { travelProps } = require('./ui-preview-fixtures.cjs');
  const html = render(React.createElement(Workspace, travelProps));
  for (const text of ['A visibility filter, not a security boundary.', 'not removed from your account or other devices', 'Draft packing list', 'Travel Mode is off', 'normal vault view is unchanged']) assert.ok(html.includes(text), text);
  assert.equal((html.match(/data-hidden="true"/g) || []).length, 2);
  assert.equal((html.match(/data-packing=/g) || []).length, 4);
  assert.ok(html.indexOf('class="zk-travel-presets"') < html.indexOf('class="zk-travel-inventory"'));
  assert.ok(html.indexOf('class="zk-travel-departure"') < html.indexOf('class="zk-travel-ticket"'), 'Travel introduction must appear before the controls, as requested');
  assert.ok(html.indexOf('class="zk-travel-ticket"') < html.indexOf('class="zk-travel-planner"'), 'Controls remain above the scrollable planner');
  assert.match(html, /class="zk-travel-scroll" role="region" aria-label="Scrollable packing list" tabindex="0"/);
  assert.match(fs.readFileSync('src/styles/travel-workspace.css','utf8'), /max-height: min\(620px, 64svh\); overflow-y: auto/);
  const pending = render(React.createElement(Workspace, { ...travelProps, hasPendingChanges: true, storedState: { ...travelProps.storedState, enabled: true, preset: 'work', hiddenItemIds: ['travel-2'] } }));
  assert.match(pending, /1 hidden in the applied list/); assert.match(pending, /Unapplied changes/); assert.match(pending, /Apply this list/);
});
check('Travel keeps activation off without a plan, but allows disabling with no items', () => {
  const Workspace = loadSource('src/components/workspace/TravelWorkspace.tsx').default;
  const { travelProps } = require('./ui-preview-fixtures.cjs');
  const noPlan = render(React.createElement(Workspace, { ...travelProps, selectedPreset: null }));
  assert.match(noPlan, /<button(?=[^>]*aria-label="Travel Mode active")(?=[^>]*disabled="")[^>]*>/);
  const activeEmpty = render(React.createElement(Workspace, { ...travelProps, items: [], hasLoaded: false, loadError: 'Example connection error', storedState: { ...travelProps.storedState, enabled: true } }));
  const switchTag = activeEmpty.match(/<button[^>]*aria-label="Travel Mode active"[^>]*>/)[0];
  assert.doesNotMatch(switchTag, /disabled=/);
});
check('Travel locked, failed and loading states do not leak cached item names', () => {
  const Workspace = loadSource('src/components/workspace/TravelWorkspace.tsx').default;
  const { travelProps } = require('./ui-preview-fixtures.cjs');
  for (const override of [{ isUnlocked: false }, { isLoading: true }, { hasLoaded: false }, { loadError: 'Example failure' }]) {
    const html = render(React.createElement(Workspace, { ...travelProps, ...override }));
    assert.doesNotMatch(html, /Example mail|Example payment card|preview@example.invalid/);
  }
  const preset = render(React.createElement(Workspace, { ...travelProps, selectedPreset: 'work' }));
  assert.match(preset, /<button(?=[^>]*aria-label="Show Example mail in normal vault view")(?=[^>]*disabled="")[^>]*>/);
});
check('Sharing summary uses live link states and counts, never a security score', () => {
  const { getSharingSummary } = loadSource('src/lib/exchangeInsights.ts');
  const { sharingProps } = require('./ui-preview-fixtures.cjs');
  const summary = getSharingSummary(sharingProps.links);
  assert.equal(summary.active, 2); assert.equal(summary.views, 9); assert.equal(summary.protected, 1);
  assert.deepEqual(summary.states.map(s => s.count), [2, 1, 1, 0]);
});
check('Sharing view meters are bounded and link tokens stay out of rendered history', () => {
  const { default: Sharing } = loadSource('src/components/workspace/SharingWorkspace.tsx');
  const { sharingProps } = require('./ui-preview-fixtures.cjs');
  const html = render(React.createElement(Sharing, sharingProps));
  assert.match(html, /aria-label="Views used for Example project login"/);
  assert.match(html, /aria-valuenow="2"/); assert.match(html, /Changes to the original item do not update/);
  assert.doesNotMatch(html, /fictional-preview-token|NaN|security score/i);
});
check('Sharing availability is not misrepresented as an empty zero-count history', () => {
  const Sharing = loadSource('src/components/workspace/SharingWorkspace.tsx').default;
  const { sharingProps } = require('./ui-preview-fixtures.cjs');
  const html = render(React.createElement(Sharing, { ...sharingProps, links: [], loaded: false, loading: true }));
  assert.match(html, /Loading your links/); assert.doesNotMatch(html, /Your first delivery|<strong>0<\/strong>/);
  const stale = render(React.createElement(Sharing, { ...sharingProps, error: 'Example offline error' }));
  assert.match(stale, /may be out of date/); assert.match(stale, /<button disabled=""><svg[^]*?Copy link/);
});
check('Sharing password bar is local, excludes the secret, and distinguishes empty/weak/strong', () => {
  const { SharePasswordStrength } = loadSource('src/components/workspace/SharingWorkspace.tsx');
  for (const [password,level] of [['',0],['password',1],['Preview-only-U8!random-value',3]]) {
    const html = render(React.createElement(SharePasswordStrength,{ password }));
    assert.match(html,new RegExp('data-level="'+level+'"')); assert.match(html,/not a safety guarantee/);
    if (password && password !== 'password') assert.ok(!html.includes(password));
  }
});
check('Emergency waiting progress respects server snapshot time and clamps invalid dates', () => {
  const { getWaitProgress } = loadSource('src/lib/exchangeInsights.ts');
  const { emergencyProps } = require('./ui-preview-fixtures.cjs');
  const request = emergencyProps.snapshot.outgoing[0];
  assert.deepEqual(getWaitProgress(request, emergencyProps.snapshot.serverTime), { percent: 50, remainingHours: 12 });
  assert.equal(getWaitProgress(request, null), null);
  assert.equal(getWaitProgress({ ...request, unlockAt: 'bad' }, emergencyProps.snapshot.serverTime), null);
  assert.equal(getWaitProgress(request, '2026-09-10T00:00:00Z').percent, 0);
  assert.equal(getWaitProgress(request, '2026-09-11T23:59:59Z').percent, 99);
  assert.equal(getWaitProgress(request, '2026-09-13T00:00:00Z').percent, 100);
});
check('Emergency readiness separates package, approval and time, and masks contact emails', () => {
  const Emergency = loadSource('src/components/workspace/EmergencyWorkspace.tsx').default;
  const { emergencyProps } = require('./ui-preview-fixtures.cjs');
  const html = render(React.createElement(Emergency, emergencyProps));
  assert.match(html, /50% elapsed/); assert.match(html, /12h remaining at last refresh/);
  assert.match(html, /Time passing alone does not grant access/); assert.match(html, /al\*\*\*@example.invalid/);
  assert.doesNotMatch(html, /fictional-person@example.invalid|Package eligible to fetch/);
  const unavailable = render(React.createElement(Emergency, { ...emergencyProps, loaded:false, loading:true }));
  assert.match(unavailable, /Loading your connections/); assert.doesNotMatch(unavailable, /al\*\*\*@example.invalid|50% elapsed/);
});
check('Sharing and emergency controllers retain encryption, step-up and existing API actions', () => {
  const sharing = fs.readFileSync('src/pages/dashboard/SecretSharing.tsx','utf8');
  const emergency = fs.readFileSync('src/pages/dashboard/EmergencyAccess.tsx','utf8');
  for (const keyword of ['encryptSharePayloadForRecipient(payload, recipientKey)','createShareLink({','revokeShareLink(link.id)','<StepUpModal','<SharePasswordStrength password={accessPassword}']) assert.ok(sharing.includes(keyword),keyword);
  for (const keyword of ['encryptEmergencyPackageForGrantee','decryptEmergencyPackageWithPrivateKey','upsertEmergencyAccessPackage','verifyStepUpChallenge','<StepUpModal','onApprove={(id) => void handleApprove(id)}','onRevoke={(id) => void handleRevoke(id)}']) assert.ok(emergency.includes(keyword),keyword);
});
check('History rhythm counts real dated records, excluding inferred updates from rotation counts', () => {
  const {getHistoryInsights} = loadSource('src/lib/historyInsights.ts');
  const {historyProps} = require('./ui-preview-fixtures.cjs');
  const result=getHistoryInsights(historyProps.records,historyProps.asOf);
  assert.equal(result.recent,6);assert.equal(result.rotations,3);assert.equal(result.additions,1);assert.equal(result.inferred,1);assert.equal(result.attention,2);
  assert.equal(result.days.reduce((sum,day)=>sum+day.count,0),6);
  assert.equal(getHistoryInsights([...historyProps.records,{...historyProps.records[0],createdAt:'bad'},{...historyProps.records[0],createdAt:'2026-09-12T00:00:00Z'}],historyProps.asOf).recent,6);
});
check('History search, status and time range combine without fabricated fallback records', () => {
  const {filterHistory}=loadSource('src/lib/historyInsights.ts');const {historyProps}=require('./ui-preview-fixtures.cjs');
  assert.equal(filterHistory(historyProps.records,{status:'info',query:'login',period:7,asOf:historyProps.asOf}).length,1);
  assert.equal(filterHistory(historyProps.records,{status:'all',query:'',period:7,asOf:historyProps.asOf}).length,5);
  assert.equal(filterHistory(historyProps.records,{status:'failed',query:'mail',period:0,asOf:historyProps.asOf}).length,0);
});
check('History availability, provenance, neutral info and redacted snapshots render honestly', () => {
  const Workspace=loadSource('src/components/workspace/HistoryWorkspace.tsx').default;const {historyProps}=require('./ui-preview-fixtures.cjs');
  const html=render(React.createElement(Workspace,historyProps));assert.match(html,/Redacted \(12 chars\)/);assert.match(html,/data-status="info"/);assert.match(html,/not a complete account audit/);assert.match(html,/View daily counts/);
  const waiting=render(React.createElement(Workspace,{...historyProps,loaded:false,loading:true}));assert.doesNotMatch(waiting,/Example mail|<strong>0<\/strong>|class="zk-history-bars"/);
});
check('Import preview shows actual composition and keeps secrets out of presentation', () => {
  const Workspace=loadSource('src/components/workspace/ImportWorkspace.tsx').default;const {importProps}=require('./ui-preview-fixtures.cjs');
  const html=render(React.createElement(Workspace,importProps));assert.match(html,/Importable items/);assert.match(html,/Passwords hidden/);assert.match(html,/12<\/strong>/);assert.match(html,/Weak password detected/);
  const idle=render(React.createElement(Workspace,{...importProps,analyzed:false,selectedFile:null,rowCount:0,preview:[],warnings:[],composition:[],flaggedRows:0}));assert.match(idle,/Waiting for a file/);assert.doesNotMatch(idle,/class="zk-import-composition"|<strong>0<\/strong>/);
});
check('Import progress is measured and partial failures remain visible', () => {
  const Workspace=loadSource('src/components/workspace/ImportWorkspace.tsx').default;const {importProps}=require('./ui-preview-fixtures.cjs');
  const running=render(React.createElement(Workspace,{...importProps,importing:true,progress:37}));assert.match(running,/aria-valuenow="37"/);assert.match(running,/Keep this page open/);
  const partial=render(React.createElement(Workspace,{...importProps,result:{created:8,skipped:2,failed:2}}));assert.match(partial,/Import finished with issues/);assert.match(partial,/Some items were not saved/);
});
check('Import/export keeps encrypted payload, export-risk and step-up protections in controller', () => {
  const source=fs.readFileSync('src/pages/dashboard/ImportExport.tsx','utf8');
  for(const keyword of ['encryptField(\'passwordEncrypted\', draft.password)','/api/vault/import-start','/api/vault/export-start','encryptVaultBackup(','if (isPlainExport && !plainExportAcknowledged)','<StepUpModal','<ImportWorkspace','setHasAnalyzed(true)','useState<number | null>(null)'])assert.ok(source.includes(keyword),keyword);
  const preview=source.slice(source.indexOf('const previewTopRows'),source.indexOf('const importComposition'));assert.doesNotMatch(preview,/password:|notes:|cardNumber:|sshPrivateKey:/);
});
check('History text contrast is not lost on pale surfaces and motion can be reduced', () => {
  for(const name of ['history','import']) {
    const css=fs.readFileSync('src/styles/'+name+'-workspace.css','utf8');assert.match(css,/prefers-reduced-motion:reduce/);assert.doesNotMatch(css,/color:#(?:98a4b5|8492a6|8b819c)/);
  }
});
check('History and import use bounded keyboard-accessible inner scroll boxes', () => {
  const {historyProps,importProps}=require('./ui-preview-fixtures.cjs');
  const history=render(React.createElement(loadSource('src/components/workspace/HistoryWorkspace.tsx').default,historyProps));
  const importer=render(React.createElement(loadSource('src/components/workspace/ImportWorkspace.tsx').default,importProps));
  assert.match(history,/aria-label="Scrollable history records" tabindex="0"/);assert.match(importer,/aria-label="Scrollable import sources" tabindex="0"/);
  assert.match(importer,/Generic CSV/);assert.doesNotMatch(importer,/Browse all/);
  for(const name of ['history','import'])assert.match(fs.readFileSync('src/styles/'+name+'-workspace.css','utf8'),/max-height:min\([^;]+svh\); overflow-y:auto/);
});
check('History keeps the font family and uses dark medium-weight record text', () => {
  const css=fs.readFileSync('src/styles/history-workspace.css','utf8');
  assert.match(css,/\.zk-history-journal \.zk-history-event-copy strong \{ color:#283449; font-weight:500; \}/);assert.doesNotMatch(css,/font-family:/);
});
check('Devices show real coverage counts and a current-device detail view', () => {
  const html=render(React.createElement(loadSource('src/components/workspace/DevicesWorkspace.tsx').default,require('./ui-preview-fixtures.cjs').devicesProps));
  assert.match(html,/aria-label="Sessions marked trusted" aria-valuemin="0" aria-valuemax="3" aria-valuenow="2"/);
  assert.match(html,/Example work browser/);assert.match(html,/This session cannot be signed out here/);assert.match(html,/Strict mode changes scoring, not your account policy/);
});
check('Device loading does not leak cached device names or invent counts', () => {
  const html=render(React.createElement(loadSource('src/components/workspace/DevicesWorkspace.tsx').default,{...require('./ui-preview-fixtures.cjs').devicesProps,loaded:false,loading:true}));
  assert.doesNotMatch(html,/Example work browser|192\.0\.2\.10|aria-valuenow=/);assert.match(html,/Loading devices/);
});
check('Device fallback does not claim activity-derived trust or enable mutations', () => {
  const props=require('./ui-preview-fixtures.cjs').devicesProps;
  const html=render(React.createElement(loadSource('src/components/workspace/DevicesWorkspace.tsx').default,{...props,managementAvailable:false,devices:props.devices.filter(device=>!device.current)}));
  assert.match(html,/Observed in activity/);assert.doesNotMatch(html,/aria-valuenow=|data-trusted="true"/);
  const actions=html.match(/<button[^>]*class="zk-dev-button[^>]*>/g)||[];assert.ok(actions.filter(button=>button.includes('disabled')).length>=3);
});
check('Device empty and failed states stay distinct and sign-out requires confirmation', () => {
  const props=require('./ui-preview-fixtures.cjs').devicesProps;const View=loadSource('src/components/workspace/DevicesWorkspace.tsx').default;
  assert.match(render(React.createElement(View,{...props,devices:[]})),/No device records available/);
  assert.match(render(React.createElement(View,{...props,error:'Example offline error'})),/Device changes are disabled/);
  const source=fs.readFileSync('src/components/workspace/DevicesWorkspace.tsx','utf8');assert.ok(source.includes("setConfirmation('all')"));assert.match(source,/Confirm sign out/);
});
check('Activity has real category counts, provenance and no live-audit claims', () => {
  const html=render(React.createElement(loadSource('src/components/workspace/ActivityWorkspace.tsx').default,require('./ui-preview-fixtures.cjs').activityProps));
  assert.match(html,/6<small>recorded events/);assert.match(html,/2<\/strong><span>warning or failed events/);
  assert.match(html,/Inferred item update/);assert.match(html,/not a live or immutable audit trail/);assert.match(html,/IP \/ local host hint/);
});
check('Activity unavailable hides cached names and disables PDF export', () => {
  const html=render(React.createElement(loadSource('src/components/workspace/ActivityWorkspace.tsx').default,{...require('./ui-preview-fixtures.cjs').activityProps,loaded:false,loading:true}));
  assert.doesNotMatch(html,/Example work browser|Example older laptop|192\.0\.2\.10/);assert.match(html,/<button[^>]*class="[^"]*zk-act-primary\b[^"]*"[^>]*\bdisabled/);
});
check('Activity no-match state and zero-alert state are honest', () => {
  const props=require('./ui-preview-fixtures.cjs').activityProps;const View=loadSource('src/components/workspace/ActivityWorkspace.tsx').default;
  assert.match(render(React.createElement(View,{...props,filtered:[]})),/No matching events/);
  const html=render(React.createElement(View,{...props,records:[],filtered:[]}));assert.match(html,/No flagged outcomes in these records/);assert.match(html,/not proof/);
});
check('Activity renders a bounded initial batch with an explicit load-more action', () => {
  const props=require('./ui-preview-fixtures.cjs').activityProps;const records=Array.from({length:45},(_,i)=>({...props.records[0],id:'example-'+i}));
  const html=render(React.createElement(loadSource('src/components/workspace/ActivityWorkspace.tsx').default,{...props,records,filtered:records}));
  assert.equal((html.match(/class="zk-act-event-name"/g)||[]).length,20);assert.match(html,/25 remaining/);
});
check('Devices retain protected API actions and Activity retains locked PDF export', () => {
  const devices=fs.readFileSync('src/pages/dashboard/DevicesPage.tsx','utf8');
  for(const text of ['revokeDeviceSession(device.id)','revokeAllRemoteSessions()','setDeviceTrusted(device.id, nextTrusted)','if (device.current)','busyKey || isLoading || isRefreshing || loadError'])assert.ok(devices.includes(text),text);
  const workspace=fs.readFileSync('src/components/workspace/DevicesWorkspace.tsx','utf8');
  for(const text of ['Confirm session sign-out','if (confirmation === \'all\') props.onRevokeRemote(); else if (confirmDevice) props.onRevoke(confirmDevice)'])assert.ok(workspace.includes(text),text);
  const activity=fs.readFileSync('src/pages/dashboard/ActivityPage.tsx','utf8');
  for(const text of ['createLockedPdf({','userPassword: pdfPassword','<ReportPasswordDialog','fetchActivityEventsResult({ limit: 500 })','createdAt <= windowAnchorMs','statusFilter === \'attention\'','Inferred item update'])assert.ok(activity.includes(text),text);
});
check('New panels support narrow layouts and reduced motion without heavy graphic dependencies', () => {
  for(const name of ['devices','activity']){const css=fs.readFileSync('src/styles/'+name+'-workspace.css','utf8');assert.match(css,/@media\(max-width:420px\)/);assert.match(css,/prefers-reduced-motion:reduce/);assert.match(css,/scrollbar-gutter:stable/);}
});
check('Session review dial uses the real score and clamps its accessible range', () => {
  const Review=loadSource('src/components/workspace/DeviceReviewCards.tsx').default;
  const props={...require('./ui-preview-fixtures.cjs').devicesProps,registryKnown:true,sessionCount:3};
  const html=render(React.createElement(Review,props));assert.match(html,/aria-label="Session review score" aria-valuemin="0" aria-valuemax="100" aria-valuenow="65"/);assert.match(html,/stroke-dashoffset="35"/);
  for(const [value,expected] of [[-10,0],[400,100]])assert.match(render(React.createElement(Review,{...props,health:{...props.health,score:value}})),new RegExp('aria-valuenow="'+expected+'"'));
});
check('Review unavailable states never invent a healthy score or trend', () => {
  const Review=loadSource('src/components/workspace/DeviceReviewCards.tsx').default;const props={...require('./ui-preview-fixtures.cjs').devicesProps,registryKnown:true,sessionCount:3};
  for(const changes of [{registryKnown:false},{sessionCount:0},{health:{...props.health,score:NaN}}]){
    const html=render(React.createElement(Review,{...props,...changes}));assert.doesNotMatch(html,/aria-valuenow=/);assert.match(html,/Session review score unavailable/);
  }
  const css=fs.readFileSync('src/styles/device-review-cards.css','utf8');assert.match(css,/stroke-dashoffset \.8s/);assert.match(css,/prefers-reduced-motion:reduce/);
});
check('Fingerprint artwork is original and its copy action remains unavailable without a phrase', () => {
  const Review=loadSource('src/components/workspace/DeviceReviewCards.tsx').default;
  const html=render(React.createElement(Review,{...require('./ui-preview-fixtures.cjs').devicesProps,fingerprint:'',registryKnown:false,sessionCount:0}));
  assert.match(html,/zk-fingerprint-art/);assert.match(html,/Fingerprint phrase unavailable/);assert.match(html,/zk-dev-button" disabled=""/);assert.doesNotMatch(html,/<img/);
});
check('All seven Settings sections render the actual controls with explicit fictional bindings', () => {
  const out=fs.mkdtempSync(path.resolve('../runtime/settings-ssr-'));
  const props=require('./settings-preview-fixture.cjs')(out,loadSource);
  const module=loadSource('src/components/workspace/SettingsWorkspace.tsx');
  for(const section of module.SETTINGS_SECTIONS){const html=render(React.createElement(module.default,{...props,activeSection:section.id}));assert.match(html,new RegExp('data-section="'+section.id+'"'));assert.equal((html.match(/aria-current="page"/g)||[]).length,1);assert.match(html,/aria-label="Settings categories"/);}
  const profile=render(React.createElement(module.default,props));assert.match(profile,/Save profile/);assert.doesNotMatch(profile,/Permanent Account Deletion/);
  const language=render(React.createElement(module.default,{...props,activeSection:'preferences'}));assert.match(language,/Currently supported/);assert.doesNotMatch(language,/>\s*Modify\s*</);
  const encryption=render(React.createElement(module.default,{...props,activeSection:'encryption'}));assert.match(encryption,/Unavailable/);assert.doesNotMatch(encryption,/Good Health|Up To Date/);assert.equal((encryption.match(/type="password"/g)||[]).length,5);
});
check('Settings retains protected handlers, deep-link focus, and all preference controls', () => {
  const source=fs.readFileSync('src/pages/dashboard/SettingsPage.tsx','utf8');
  for(const keyword of ['<StepUpModal','handleRotateVaultRootKey','handleChangePassword','handleSchedulePermanentDeletion','handleVerifyStepUpPasskey','handleRegenerateRecoveryCodes','setActiveSettingsSection(\'authentication\')','window.cancelAnimationFrame(frameId)','updateSyncedSecurityPreferences','saveSecurityPreferencesToServer(changes)','saveNotificationPreferencesToServer({ [key]: value })'])assert.ok(source.includes(keyword),keyword);
  assert.equal((source.match(/updateNotificationPreference\('[a-zA-Z]+', checked\)/g)||[]).length,7);
  assert.doesNotMatch(source,/fetchDevices|revokeDeviceSession|revokeAllRemoteSessions|loadActiveSessions|Active sessions|sessions=\{/);
  assert.equal(loadSource('src/components/workspace/SettingsWorkspace.tsx').SETTINGS_SECTIONS.length,7);
  assert.equal((source.match(/<Switch aria-label=/g)||[]).length,11);assert.equal((source.match(/<Input aria-label=/g)||[]).length,12);
  assert.match(source,/<TwoFactorSetupPanel/);
  assert.match(fs.readFileSync('src/styles/settings-workspace.css','utf8'),/prefers-reduced-motion:reduce/);
});
check('All frontend source and CSS still parse after the presentation migration', () => {
  let count = 0;
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (/\.[jt]sx?$/.test(file)) {
        parser.parse(fs.readFileSync(file, 'utf8'), { sourceType: 'unambiguous', plugins: [...(/\.tsx?$/.test(file) ? ['typescript'] : []), ...(/\.[jt]sx$/.test(file) ? ['jsx'] : [])] });
        count++;
      } else if (file.endsWith('.css')) postcss.parse(fs.readFileSync(file, 'utf8'), { from: file });
    }
  }
  visit('src');
  console.log('  Parsed ' + count + ' source files plus stylesheets.');
});
console.log('\n' + checks + ' UI regression checks passed. No network or account access.');
module.exports = { loadSource, render };
