// Offline component render fixtures only. Never opens the app or an authenticated account.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const React = require('react');
const { Link } = require('react-router-dom');
const icons = require('lucide-react');
const { loadSource, render } = require('./verify-vault-ui.cjs');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
assert.ok(fs.existsSync(edge), 'A local Edge install is required for offline render checks.');
const outputDir = path.resolve('../runtime', 'ui-preview-' + Date.now());
fs.mkdirSync(outputDir, { recursive: true });
const cssFiles = [
  ...fs.readdirSync('dist/assets').filter(file => /^index-.*\.css$/.test(file)).map(file => 'dist/assets/' + file),
  'src/styles/design-tokens.css', 'src/styles/workspace.css', 'src/styles/vault-workspace.css',
  'src/styles/auth-marketing.css', 'src/styles/audit-controls.css', 'src/components/marketing/portal-artwork.css',
  'src/styles/workspace-cards.css', 'src/styles/vault-insights.css',
  'src/styles/auth-story.css', 'src/styles/generator-workspace.css',
  'src/styles/brand-identity.css', 'src/styles/product-pictograms.css', 'src/styles/passkeys-workspace.css',
  'src/styles/advisor-workspace.css', 'src/styles/travel-workspace.css',
  'src/styles/sharing-workspace.css', 'src/styles/emergency-workspace.css',
  'src/styles/history-workspace.css', 'src/styles/import-workspace.css',
  'src/styles/devices-workspace.css', 'src/styles/activity-workspace.css',
  'src/styles/device-review-cards.css', 'src/styles/settings-workspace.css',
  'src/styles/breach-workspace.css',
  'src/styles/auth-enrollment.css', 'src/styles/two-factor-login.css', 'src/styles/two-factor-panel.css',
];
const css = cssFiles.map(file => fs.readFileSync(file, 'utf8')).join('\n') + '\n* { animation: none !important; transition: none !important; }';
const auth = loadSource('src/components/AuthVisualPanel.tsx');
const bindings = {
  ...icons, Link, AuthVisualPanel: auth.default, AuthHeader: auth.AuthHeader, AuthSetupSteps: auth.AuthSetupSteps,
  PassphraseReadiness: loadSource('src/components/auth/EnrollmentVisuals.tsx').PassphraseReadiness,
  keyFromSession: false, editAccountKey: false,
  Button: loadSource('src/components/ui/button.tsx').Button,
  Input: loadSource('src/components/ui/input.tsx').Input,
  Checkbox: loadSource('src/components/ui/checkbox.tsx').Checkbox,
  Progress: loadSource('src/components/ui/progress.tsx').Progress,
  ZeroKeyMark: loadSource('src/components/ui/ZeroKeyLoader.tsx').ZeroKeyMark,
  name: 'Preview User', email: 'preview@example.invalid', password: '', confirmPassword: '', accountKey: '',
  signupLink: '/signup', loginLink: '/login', isLoading: false, isPasskeyLoading: false, isSuccess: false,
  showPassword: false, showConfirmPassword: false, showAccountKey: false, accountKeyRequired: false,
  rememberMe: false, agreeTerms: false, MIN_MASTER_PASSPHRASE_LENGTH: 14, MAX_MASTER_PASSPHRASE_LENGTH: 256,
  passphraseMeter: { label: 'Strong', score: 85, color: '', requirements: [{ text: 'Long enough', met: true }] },
  passphrasePreviewPolicy: { warnings: [] },
};
const slides = [{ kicker: 'PRIVATE BY DESIGN', title: 'A private home for your digital life', description: 'Keep your passwords, cards and private notes together. Encryption happens on your device, before your information reaches our servers.' }];
bindings.LOGIN_INFO_SLIDES = slides; bindings.SIGNUP_INFO_SLIDES = slides;
function authFixture(kind, filled = false) {
  const file = `src/pages/${kind === 'login' ? 'LoginPage' : 'SignupPage'}.tsx`;
  const source = fs.readFileSync(file, 'utf8');
  const ast = parser.parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
  let jsx;
  traverse(ast, { JSXElement(p) {
    if (p.node.openingElement.attributes.some(a => a.name?.name === 'className' && a.value?.value === `auth-screen auth-screen-${kind}`)) jsx = source.slice(p.node.start, p.node.end);
  } });
  assert.ok(jsx, 'The actual auth presentation subtree must exist.');
  const parsed = parser.parse(`const Preview = () => (${jsx});`, { sourceType: 'module', plugins: ['jsx'] });
  const free = new Set();
  traverse(parsed, { ReferencedIdentifier(p) { if (!p.scope.hasBinding(p.node.name) && p.node.name !== 'undefined') free.add(p.node.name); } });
  const values = { ...bindings, ...(filled ? { password: 'Layout preview phrase only', confirmPassword: 'Layout preview phrase only' } : {}) };
  for (const key of free) {
    if (/^(set|handle|open|toggle)/.test(key)) values[key] = () => {};
    assert.ok(Object.hasOwn(values, key), 'Missing fixture binding: ' + key);
  }
  const fixtureFile = path.join(outputDir, `${kind}-${filled}.tsx`);
  fs.writeFileSync(fixtureFile, `export default function Preview({ values }) { const { ${[...free].join(', ')} } = values; return (${jsx}); }`);
  return render(React.createElement(loadSource(fixtureFile).default, { values }));
}
function toolkitFixture() {
  const row = loadSource('src/pages/vault/VaultRow.jsx').default;
  const health = loadSource('src/components/workspace/VaultInsights.tsx').PasswordHealthBreakdown;
  const status = loadSource('src/components/workspace/SecurityStatusCards.tsx').default;
  const features = loadSource('src/components/workspace/WorkspaceFeatureCards.tsx').default;
  return render(React.createElement('main', { className: 'zk-workspace', style: { padding: 32 } },
    React.createElement('div', { style: { maxWidth: 1100, margin: 'auto', display: 'grid', gap: 24 } },
      React.createElement('h1', { style: { fontSize: 28, fontWeight: 600 } }, 'ZeroKey · component preview (example data)'),
      React.createElement('section', { className: 'zk-insight-panel' }, React.createElement(health, { stats: { total: 12, strong: 7, medium: 2, weak: 1, reused: 2 }, available: true })),
      React.createElement(status, { weak: 1, reused: 2, compromised: 0, available: true, breachAvailable: true }),
      React.createElement('section', null, ...['strong', 'weak', 'na'].map((securityStatus, i) => React.createElement(row, { key: i, item: { id: String(i), title: ['Example login', 'Example note', 'Example identity'][i], itemType: ['login', 'note', 'identity'][i], username: 'preview only', notes: 'No customer information in this preview' }, securityStatus, isSelected: false, onToggleSelection() {} }))),
      React.createElement(features))));
}
function generatorFixture() {
  return render(React.createElement('main', { style: { padding: 24, background: '#f0f5fb' } }, React.createElement(loadSource('src/components/workspace/GeneratorWorkspace.tsx').default, require('./ui-preview-fixtures.cjs').generatorProps)));
}
function vaultFixture() {
  const { collectionItems } = require('./ui-preview-fixtures.cjs');
  const row = loadSource('src/pages/vault/VaultRow.jsx').default;
  return render(React.createElement('main', { className: 'zk-vault', style: { padding: 24, background: '#f0f5fb' } },
    React.createElement('div', { className: 'zk-vault-heading' }, React.createElement('div', null, React.createElement('h1', null, 'Your vault'), React.createElement('p', null, 'Offline component preview · example data only'))),
    React.createElement(loadSource('src/components/vault/VaultCollectionOverview.tsx').default, { items: collectionItems, folders: 2, available: true, onFilterChange() {} }),
    React.createElement('div', { className: 'zk-vault-browser' }, React.createElement('aside', { className: 'zk-vault-filters', style: { padding: 20 } }, 'Browse your vault', ...['My vault', 'Favorites', 'Logins', 'Cards', 'Notes', 'Folders'].map(label => React.createElement('p', { key: label, style: { marginTop: 20 } }, label))), React.createElement('section', { className: 'zk-vault-list' }, ...collectionItems.map(item => React.createElement(row, { key: item.id, item, securityStatus: item.itemType === 'login' ? 'strong' : 'na', isSelected: false, onToggleSelection() {} }))))));
}
function planningFixture(kind) {
  const file = kind === 'advisor' ? 'AdvisorWorkspace' : 'TravelWorkspace';
  const props = require('./ui-preview-fixtures.cjs')[kind + 'Props'];
  return render(React.createElement('main', { className: 'zk-workspace' }, React.createElement('div', { className: 'zk-w-content', style: { padding: 24 } }, React.createElement(loadSource('src/components/workspace/' + file + '.tsx').default, props))));
}
function passkeyFixture() {
  return render(React.createElement('main', { style: { padding: 24, background: '#f0f5fb' } }, React.createElement(loadSource('src/components/workspace/PasskeysWorkspace.tsx').default, require('./ui-preview-fixtures.cjs').passkeyProps)));
}
// Read only the actual JSX slots. Controllers, effects and account APIs never run.
function exchangeFixture(kind) {
  const sharing = kind === 'sharing';
  const component = sharing ? 'SharingWorkspace' : 'EmergencyWorkspace';
  const source = fs.readFileSync(`src/pages/dashboard/${sharing ? 'SecretSharing' : 'EmergencyAccess'}.tsx`,'utf8');
  const props = require('./ui-preview-fixtures.cjs')[kind+'Props'];
  const ast = parser.parse(source,{ sourceType:'module', plugins:['typescript','jsx'] });
  const slots = {};
  const known = {
    ...icons, ...bindings,
    Slider: loadSource('src/components/ui/slider.tsx').Slider,
    Switch: loadSource('src/components/ui/switch.tsx').Switch,
    Textarea: loadSource('src/components/ui/textarea.tsx').Textarea,
    SharePasswordStrength: loadSource('src/components/workspace/SharingWorkspace.tsx').SharePasswordStrength,
    ShareItemAvatar: () => null, toast: { success() {}, error() {} }, copyTextToClipboardSecure: async () => true,
    SHARE_ITEM_TYPES:['login','card','identity','note','sshkey','apikey'],
    ITEM_TYPE_META: Object.fromEntries([['login','Login',icons.Globe],['card','Card',icons.CreditCard],['identity','Identity',icons.User],['note','Note',icons.FileText],['sshkey','SSH key',icons.Terminal],['apikey','API key',icons.Key]].map(([key,label,icon])=>[key,{label,icon,color:'text-blue-700'}])),
    normalizeItemType: value => value, selectedCategory:null, selectedVaultItem:null, selectedShareFields:[], itemCountByType:{ login:2, note:1 }, vaultItems:[1,2,3], loadingVault:false,
    expiration:24, maxViews:5, senderFingerprintPhrase:'fictional preview phrase', attachFingerprintPhrase:true, recipientPublicKey:'', generatedRecipientPrivateKey:'',
    requirePassword:true, accessPassword:'Preview-only-U8!random-value', showPassword:false, generatedLink:null, canGenerateShareLink:false, isGenerating:false,
    selectedOutgoingRequest: sharing ? null : props.snapshot.outgoing[0], selectedIncomingRequest: sharing ? null : props.snapshot.incoming[0],
    granteeEmail:'', waitHours:24, note:'', creating:false, granteePublicKey:'', packagePlaintext:'', packageBusy:false, selectedFetchedPackage:null,
    packagePrivateKey:'', decryptedPackageText:'', formatDateTime: value=>value || 'Unavailable', clampWaitHours: value=>Math.min(720,Math.max(1,value)),
  };
  traverse(ast,{ JSXOpeningElement(p) {
    if(p.node.name.name !== component) return;
    for(const attribute of p.node.attributes) {
      if(!['composer','requestForm','ownerPackage','incomingPackage'].includes(attribute.name?.name)) continue;
      const jsx = source.slice(attribute.value.expression.start,attribute.value.expression.end);
      const fragment = parser.parse(`const Preview=()=>(${jsx});`,{ sourceType:'module', plugins:['jsx'] });
      const free = new Set();
      traverse(fragment,{ ReferencedIdentifier(p) { if(!p.scope.hasBinding(p.node.name) && p.node.name!=='undefined')free.add(p.node.name); } });
      const values = { ...known };
      for(const name of free) {
        if(/^(set|handle|open|generate[A-Z]|copyLink)/.test(name)) values[name]=()=>{};
        assert.ok(Object.hasOwn(values,name),'Missing safe slot fixture: '+name);
      }
      const file = path.join(outputDir,kind+'-'+attribute.name.name+'.tsx');
      fs.writeFileSync(file,`export default function Preview({values}) { const {${[...free].join(',')}}=values; return (${jsx}); }`);
      slots[attribute.name.name]=React.createElement(loadSource(file).default,{values});
    }
  } });
  return render(React.createElement('main',{className:'zk-workspace'},React.createElement('div',{className:'zk-w-content',style:{padding:24}},React.createElement(loadSource('src/components/workspace/'+component+'.tsx').default,{...props,...slots}))));
}
function correctedArtFixture() {
  const Advisor = loadSource('src/components/workspace/AdvisorArtwork.tsx').default;
  const Passkey = loadSource('src/components/workspace/PasskeyIllustration.tsx').default;
  return render(React.createElement('main',{style:{padding:40,background:'#f1f5fa',display:'grid',gridTemplateColumns:'1fr 1fr',gap:40}},
    React.createElement('section',null,React.createElement('h2',null,'Advisor · corrected seated pose'),React.createElement(Advisor,{kind:'desk'})),
    React.createElement('section',null,React.createElement('h2',null,'Passkey · compact key'),React.createElement(Passkey,{kind:'hero'}))));
}
function brandFixture() {
  const Brand = loadSource('src/components/BrandLogo.tsx').default;
  const Pic = loadSource('src/components/workspace/ProductPictogram.tsx').default;
  return render(React.createElement('main', { style: { padding: 48, background: '#f0f5fb', minHeight: '100vh', color: '#203855' } },
    React.createElement(Brand, { size: 'lg' }),
    React.createElement('p', { style: { margin: '16px 0 36px' } }, 'ZeroKey · identity and product pictograms'),
    React.createElement('section', { style: { display: 'flex', alignItems: 'center', gap: 24, marginBottom: 40 } }, ...[16,24,32,48].map(size => React.createElement('div', { key: size, style: { width: size, height: size } }, React.createElement(loadSource('src/components/brand/ZeroKeySymbol.tsx').default, { width: size, height: size })))),
    React.createElement('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: 16 } }, ...['vault','weak','reuse','monitor','breach','clear','risk','device','session','activity','history','passkey','platform','autofill','connection','backup','folder'].map(kind => React.createElement('div', { key: kind, style: { display: 'grid', justifyItems: 'center', gap: 14, padding: 22, border: '1px solid #d5e0ec', background: '#fff', borderRadius: 14 } }, React.createElement(Pic, { kind }), React.createElement('span', { style: { fontSize: 12 } }, kind))))));
}
const cases = [
  ...['prepare','recovery','verify'].map(kind=>({name:'enrollment-short-'+kind,width:1280,height:720,fit:true,fixture:()=>{const fixture=require('./enrollment-preview-fixtures.cjs')(kind);return render(React.createElement(loadSource('src/components/auth/'+fixture.component+'.tsx').default,fixture.props));}})),
  ...['prepare','recovery','verify','two-factor-off','two-factor-setup','two-factor-enabled'].flatMap(kind=>[1320,390,320].map(width=>({name:'enrollment-'+kind+'-'+width,width,height:width===1320?900:2400,workspace:kind.startsWith('two-factor'),fixture:()=>{const fixture=require('./enrollment-preview-fixtures.cjs')(kind);return render(React.createElement('main',{className:kind.startsWith('two-factor')?'zk-workspace':'',style:{padding:kind.startsWith('two-factor')?24:0}},React.createElement(loadSource('src/components/auth/'+fixture.component+'.tsx').default,fixture.props)));}}))),
  ...[1320,390,320].map(width=>({name:'breach-'+width,width,height:2100,workspace:true,fixture:()=>render(React.createElement('main',{className:'zk-workspace'},React.createElement('div',{className:'zk-w-content',style:{padding:24}},React.createElement(loadSource('src/components/workspace/BreachWorkspace.tsx').default,require('./breach-preview-fixture.cjs')))))})),
  ...[{name:'review-cards-desktop',width:1320,height:680},{name:'review-cards-mobile',width:390,height:1500}].map(scenario=>({...scenario,workspace:true,fixture:()=>render(React.createElement('main',{className:'zk-workspace'},React.createElement('div',{className:'zk-w-content zk-devices',style:{padding:24}},React.createElement(loadSource('src/components/workspace/DeviceReviewCards.tsx').default,{...require('./ui-preview-fixtures.cjs').devicesProps,registryKnown:true,sessionCount:3}))))})),
  ...['profile','privacy','notifications','authentication','encryption','preferences','account'].flatMap(activeSection => [
    {name:'settings-'+activeSection+'-desktop',width:1320,height:2100},
    {name:'settings-'+activeSection+'-mobile',width:320,height:3100},
  ].map(scenario=>({...scenario,workspace:true,fixture:()=>render(React.createElement('main',{className:'zk-workspace'},React.createElement('div',{className:'zk-w-content',style:{padding:24}},React.createElement(loadSource('src/components/workspace/SettingsWorkspace.tsx').default,{...require('./settings-preview-fixture.cjs')(outputDir,loadSource),activeSection}))))}))),
  ...['devices','activity'].flatMap(kind => [
    {name:'sessions-'+kind+'-desktop',width:1320,height:2000},
    {name:'sessions-'+kind+'-mobile',width:390,height:3200},
    {name:'sessions-'+kind+'-small-mobile',width:320,height:3400},
  ].map(scenario=>({...scenario,workspace:true,fixture:()=>render(React.createElement('main',{className:'zk-workspace'},React.createElement('div',{className:'zk-w-content',style:{padding:24}},React.createElement(loadSource('src/components/workspace/'+(kind==='devices'?'DevicesWorkspace':'ActivityWorkspace')+'.tsx').default,require('./ui-preview-fixtures.cjs')[kind+'Props']))))}))),
  ...['history','import'].flatMap(kind => [
    {name:'records-'+kind+'-desktop',width:1320,height:1900},
    {name:'records-'+kind+'-mobile',width:390,height:3000},
    {name:'records-'+kind+'-small-mobile',width:320,height:3200},
  ].map(scenario=>({...scenario, workspace:true,fixture:()=>render(React.createElement('main',{className:'zk-workspace'},React.createElement('div',{className:'zk-w-content',style:{padding:24}},React.createElement(loadSource('src/components/workspace/'+(kind==='history'?'HistoryWorkspace':'ImportWorkspace')+'.tsx').default,require('./ui-preview-fixtures.cjs')[kind+'Props']))))}))),
  { name:'exchange-sharing-desktop',width:1320,height:2200,fixture:()=>exchangeFixture('sharing'),workspace:true },
  { name:'exchange-sharing-mobile',width:390,height:3100,fixture:()=>exchangeFixture('sharing'),workspace:true },
  { name:'exchange-sharing-small-mobile',width:320,height:3100,fixture:()=>exchangeFixture('sharing'),workspace:true },
  { name:'exchange-emergency-desktop',width:1320,height:1550,fixture:()=>exchangeFixture('emergency'),workspace:true },
  { name:'exchange-emergency-mobile',width:390,height:2600,fixture:()=>exchangeFixture('emergency'),workspace:true },
  { name:'exchange-emergency-small-mobile',width:320,height:2800,fixture:()=>exchangeFixture('emergency'),workspace:true },
  { name:'exchange-corrected-art',width:1000,height:550,fixture:correctedArtFixture },
  { name: 'planning-advisor-desktop', width: 1320, height: 2100, fixture: () => planningFixture('advisor'), workspace: true },
  { name: 'planning-advisor-mobile', width: 390, height: 2600, fixture: () => planningFixture('advisor'), workspace: true },
  { name: 'planning-advisor-small-mobile', width: 320, height: 2600, fixture: () => planningFixture('advisor'), workspace: true },
  { name: 'planning-travel-desktop', width: 1320, height: 1500, fixture: () => planningFixture('travel'), workspace: true },
  { name: 'planning-travel-mobile', width: 390, height: 2900, fixture: () => planningFixture('travel'), workspace: true },
  { name: 'planning-travel-small-mobile', width: 320, height: 2900, fixture: () => planningFixture('travel'), workspace: true },
  { name: 'brand-identity', width: 1100, height: 760, fixture: brandFixture },
  { name: 'passkeys-desktop', width: 1320, height: 1100, fixture: passkeyFixture },
  { name: 'passkeys-mobile', width: 390, height: 1400, fixture: passkeyFixture },
  { name: 'passkeys-small-mobile', width: 320, height: 1400, fixture: passkeyFixture },
  { name: 'login-laptop', width: 1366, height: 768, kind: 'login', fit: true },
  { name: 'signup-laptop', width: 1366, height: 768, kind: 'signup', filled: true, fit: true },
  { name: 'signup-small-laptop', width: 1280, height: 720, kind: 'signup', filled: true, fit: true },
  { name: 'signup-mobile', width: 390, height: 844, kind: 'signup', filled: true, fit: true },
  { name: 'login-mobile', width: 390, height: 844, kind: 'login', fit: true },
  { name: 'signup-small-mobile', width: 360, height: 667, kind: 'signup', filled: true },
  { name: 'toolkit', width: 1280, height: 1440 },
  { name: 'generator-desktop', width: 1140, height: 1000, fixture: generatorFixture },
  { name: 'generator-mobile', width: 390, height: 1200, fixture: generatorFixture },
  { name: 'vault-desktop', width: 1300, height: 900, fixture: vaultFixture },
  { name: 'vault-mobile', width: 390, height: 1000, fixture: vaultFixture },
];
const results = [];
for (const scenario of cases) {
  if (process.env.UI_PREVIEW_FILTER && !process.env.UI_PREVIEW_FILTER.split(',').some(filter=>scenario.name.includes(filter.trim()))) continue;
  const body = scenario.fixture ? scenario.fixture() : scenario.kind ? authFixture(scenario.kind, scenario.filled) : toolkitFixture();
  const htmlFile = path.join(outputDir, scenario.name + '.html');
  const pngFile = path.join(outputDir, scenario.name + '.png');
  const measure = `addEventListener('load', () => { const e=document.createElement('pre'); e.id='layout-result'; e.hidden=true; const controls=[...document.querySelectorAll('input,button[type="submit"]')].map(n=>({bottom:n.getBoundingClientRect().bottom,left:n.getBoundingClientRect().left,right:n.getBoundingClientRect().right})); e.textContent=JSON.stringify({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,controls}); document.body.append(e); });`;
  const logo = 'data:image/png;base64,' + fs.readFileSync('public/zerokey-icon.png').toString('base64');
  const documentHtml = `<!doctype html><html${scenario.workspace ? ' data-app-surface="workspace"' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: file:; font-src data: file:;"><style>${css}</style></head><body>${body.replaceAll('/zerokey-icon.png?v=3', logo)}<script>${measure}</script></body></html>`;
  // A fixed-size, offline srcdoc avoids desktop browser minimum-window sizes
  // and measures the exact mobile/laptop viewport, without opening the app.
  const srcdoc = documentHtml.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  fs.writeFileSync(htmlFile, `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#edf3fb}iframe{display:block;border:0;width:${scenario.width}px;height:${scenario.height}px}</style></head><body><iframe title="Offline component preview" srcdoc="${srcdoc}" onload="setTimeout(() => { const result=this.contentDocument.querySelector('#layout-result'); if(result) document.body.append(result.cloneNode(true)); }, 300)"></iframe></body></html>`);
  const profile = fs.mkdtempSync(path.join(outputDir, 'edge-profile-'));
  const result = spawnSync(edge, ['--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--disable-sync', '--disable-extensions', '--force-device-scale-factor=1', `--user-data-dir=${profile}`, `--window-size=${Math.max(520, scenario.width + 26)},${scenario.height + 93}`, '--virtual-time-budget=1500', `--screenshot=${pngFile}`, '--dump-dom', pathToFileURL(htmlFile).href], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 6 * 1024 * 1024 });
  if (result.error) throw result.error;
  const match = result.stdout.match(/<pre id="layout-result"[^>]*>([^<]+)<\/pre>/);
  assert.ok(match, `No layout measurements for ${scenario.name}; browser exited ${result.status}.`);
  const metrics = JSON.parse(match[1].replaceAll('&quot;', '"'));
  assert.equal(metrics.width, scenario.width, 'Fixture viewport width must match the requested screen.');
  assert.equal(metrics.height, scenario.height, 'Fixture viewport height must match the requested screen.');
  const horizontal = metrics.scrollWidth <= metrics.width + 1;
  const fit = !scenario.fit || metrics.scrollHeight <= metrics.height + 1;
  results.push({ name: scenario.name, ...metrics, horizontal, fit, screenshot: pngFile });
  console.log(`${scenario.name}: viewport ${metrics.width}x${metrics.height}, document ${metrics.scrollWidth}x${metrics.scrollHeight}, horizontal=${horizontal}, fits=${fit}`);
}
fs.writeFileSync(path.join(outputDir, 'results.json'), JSON.stringify(results, null, 2));
console.log('PREVIEWS=' + outputDir);
assert.ok(results.every(result => result.horizontal && result.fit), 'Review layout measurements and screenshots.');
