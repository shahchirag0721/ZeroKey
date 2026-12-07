// Real UI controllers with a fictional vault, mocked network/clipboard, and a disposable browser profile.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '..');
const output = fs.mkdtempSync(path.resolve(root, '../runtime/vault-signup-fixes-'));
const signupKey = 'AK-' + Array(6).fill('AAAAA').join('-');
const source = `
import {createRoot} from 'react-dom/client';
import {MemoryRouter, Routes, Route} from 'react-router-dom';
import {Toaster} from 'sonner';
import axios from 'axios';
import Vault from '@/pages/Vault';
import SignupPage from '@/pages/SignupPage';
import {createRecoveryKit} from '@/lib/recoveryKit';
import {encodeVaultWebsites, decodeVaultWebsites, getVaultWebsiteUrl} from '@/lib/vaultWebsites';
import {writeSecurityPreferences, readSecurityPreferences} from '@/lib/securityPreferences';

const testKey = ${JSON.stringify(signupKey)};
const mode = new URLSearchParams(location.search).get('mode');
let registrationCount = 0;
let registeredMaterial;
let storedRow = {id:'fixture-item', itemType:'login', siteEncrypted:'Example login', siteNonce:'fixture',
  usernameEncrypted:'example-user', usernameNonce:'fixture', passwordEncrypted:'fictional-password', passwordNonce:'fixture',
  urlEncrypted:'https://example.test', urlNonce:'fixture', favorite:false, itemEncVersion:1,
  wrappedItemKey:'fixture-envelope', itemKeyWrapNonce:'fixture'};
let importedRow = {...storedRow,id:'fixture-imported',siteEncrypted:'Imported login',
  passwordEncrypted:'',wrappedItemKey:undefined,itemKeyWrapNonce:undefined};
let storedNote = {id:'fixture-note', itemType:'note', siteEncrypted:'Example note', siteNonce:'fixture',
  urlEncrypted:'__zerokey_note__:{"itemType":"note"}', urlNonce:'fixture',
  notesEncrypted:'Private fixture note', notesNonce:'fixture', favorite:false, itemEncVersion:1};
let writes = 0;
let loginUpdate;
axios.defaults.adapter = async config => {
  const route = new URL(config.url, 'https://fixture.invalid').pathname;
  let data = {};
  if (route === '/api/vault') data = config.params?.trash ? [] : [storedRow, storedNote, importedRow, {
    ...storedRow, id:'fixture-rockstar', siteEncrypted:'Existing Rockstar login', urlEncrypted:'https://socialclub.rockstargames.com/signin',
  }];
  if (route === '/api/vault/fixture-item' && config.method === 'put') {
    loginUpdate = JSON.parse(config.data);
    storedRow = {...storedRow, ...loginUpdate};
    writes++;
    data = storedRow;
  }
  if (route === '/api/vault/fixture-imported' && config.method === 'put') {
    importedRow = {...importedRow, ...JSON.parse(config.data)};
    data = importedRow;
  }
  if (route === '/api/vault/fixture-note' && config.method === 'put') {
    storedNote = {...storedNote, ...JSON.parse(config.data)};
    data = storedNote;
  }
  if (route === '/api/pwned/check') data = {entries:[['0'.repeat(35),0]], unavailable:false};
  if (route === '/api/auth/register') {
    const payload = JSON.parse(config.data);
    if (Object.values(payload).some(value => value === testKey)) throw new Error('Raw account key in request');
    registeredMaterial = payload.kdfMaterial;
    data = {kdfMaterial: registeredMaterial};
    registrationCount++;
  }
  if (route === '/api/auth/login') data = {kdfMaterial:registeredMaterial, user:{fingerprint:''}};
  return {data, status:200, headers:{}, config};
};

const root = createRoot(document.getElementById('root'));
root.render(<MemoryRouter initialEntries={[mode.startsWith('signup') ? '/signup' : '/vault']}>
  <Toaster position="top-center" />
  <Routes>
    <Route path="/signup" element={<SignupPage onLogin={() => {}} />} />
    <Route path="/vault" element={<Vault />} />
    <Route path="/dashboard" element={<p>Signup finished</p>} />
  </Routes>
</MemoryRouter>);
const q = selector => document.querySelector(selector);
const button = text => [...document.querySelectorAll('button')].find(node => node.textContent.trim() === text);
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
async function find(query) {
  for (let i=0; i<4000; i++) {
    const node = query();
    if (node) return node;
    await wait(25);
  }
  throw new Error('Expected state did not appear: '+query.toString());
}
function input(node, value) {
  const prototype = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(node,value);
  node.dispatchEvent(new Event('input',{bubbles:true}));
}
function check(condition, label) { if (!condition) throw new Error(label); }
const result = document.body.appendChild(document.createElement('pre'));
result.id = 'result';
result.hidden = true;

(async () => {
  if (mode === 'signup' || mode === 'signup-file') {
    await find(() => q('#signup-name'));
    for (const [selector,value] of [
      ['#signup-name','Fixture Person'], ['#signup-email','fixture@example.test'],
      ['#signup-password','an invented test passphrase'], ['#signup-confirm','an invented test passphrase'],
    ]) input(q(selector),value);
    q('#terms').click();
    await wait(25);
    q('form').requestSubmit();
    (await find(() => button('Create my recovery kit'))).click();
    const field = await find(() => q('#signup-saved-account-key'));
    const complete = () => button('Complete account setup');
    check(complete().disabled && !field.disabled && registrationCount === 0, 'Offline confirmation must be available before registration');
    check(!button('Download PDF') && document.body.textContent.includes('independently encrypted offline storage'), 'Recovery kit exposes offline custody, not weak PDF generation');
    if (mode === 'signup-file') {
      q('.zk-kit-download').open = true;
      const secret = 'Synthetic fern lagoon snowberry ridge';
      input(q('#kit-protection'),secret);
      input(q('#kit-confirmation'),secret);
      button('Prepare encrypted kit').click();
      const download = await find(() => q('a[download="ZeroKey-Recovery-Kit.zkr"]'));
      check(download.href.startsWith('blob:') && complete().disabled && registrationCount === 0, 'Preparing the download bypassed verification');
      const original = await (await fetch(download.href)).blob();
      const verify = () => button('Verify saved file');
      function choose(bytes) {
        const transfer = new DataTransfer();
        transfer.items.add(new File([bytes], 'fixture.zkr'));
        q('#kit-file').files = transfer.files;
        q('#kit-file').dispatchEvent(new Event('change', {bubbles:true}));
        input(q('#kit-protection'), secret);
        verify().click();
      }
      const other = await createRecoveryKit({accountKey:testKey,recoveryKey:'AAAAAA-AAAAAA-AAAAAA-AAAAAA'}, secret);
      choose(other);
      await find(() => q('.zk-kit-download [role=status]')?.textContent.includes('different setup'));
      check(complete().disabled && registrationCount === 0, 'Mismatched kit bypassed signup gate');
      choose(original);
      await find(() => !complete().disabled);
      check(!q('#kit-protection').value && registrationCount === 0, 'Verification retained the kit passphrase or registered prematurely');
      complete().click();
      await find(() => registrationCount === 1);
      result.textContent = 'PASS';
      return;
    }
    q('.zk-kit-confirm [role=checkbox]').click();
    await wait(25);
    check(complete().disabled && registrationCount === 0, 'Checkbox alone registered');
    input(field,'AK-' + Array(6).fill('BBBBB').join('-'));
    await wait(25);
    check(complete().disabled && registrationCount === 0, 'Wrong key can submit');
    input(field,testKey.toLowerCase().replaceAll('-',' '));
    check(complete().disabled && registrationCount === 0, 'Recovery Key confirmation is required');
    const recoveryField = q('#signup-saved-recovery-key');
    input(recoveryField, 'WRONG');
    await wait(25);
    check(complete().disabled && registrationCount === 0, 'Wrong Recovery Key can submit');
    button('Show both keys').click();
    const recovery = await find(() => {
      const code = q('.zk-kit-secrets article code')?.textContent;
      return code && !code.includes('•') ? code : undefined;
    });
    input(recoveryField, recovery.toLowerCase());
    await find(() => !complete().disabled);
    complete().click();
    await find(() => registrationCount === 1);
    check(registrationCount === 1, 'Expected one registration');
  } else {
    writeSecurityPreferences({clipboardClearSeconds:10,autoLockMinutes:17,sessionExpiryMinutes:45});
    writeSecurityPreferences({clipboardClear:true});
    writeSecurityPreferences({pinUnlock:false});
    const prefs = readSecurityPreferences();
    check(prefs.clipboardClearSeconds===10 && prefs.autoLockMinutes===17 && prefs.sessionExpiryMinutes===45,'Partial updates reset preferences');
    check(encodeVaultWebsites(['https://example.test'])==='https://example.test','Legacy URL format changed');
    const fullAddress = 'https://soundcloud.com/user-998586908';
    const customAddress = 'http://portal.example.test:8080/team/248?q=a%20b&view=full#notes';
    for (const address of [fullAddress, customAddress, 'https://bücher.example/é',
      'https://[::1]:8443/user/456', 'https://localhost:5173/entry/23?q=a#b']) {
      check(getVaultWebsiteUrl(address) === new URL(address).href, 'Valid website was rejected or lost a URL part');
    }
    check(getVaultWebsiteUrl('localhost:5173/x') === 'https://localhost:5173/x', 'Bare local host and port no longer work');
    for (const address of ['ftp://example.test', 'javascript:1', 'https:/example.test', 'https://person:secret@example.test']) {
      check(!getVaultWebsiteUrl(address), 'Unsupported website was accepted');
    }
    const login = await find(() => [...document.querySelectorAll('.zk-vault-row-open')].find(row => row.textContent.includes('Example login')));
    const iconOptIn = q('#vault-icon-privacy').closest('label').querySelector('input');
    check(!iconOptIn.checked && !readSecurityPreferences().remoteWebsiteIcons, 'External icons must default to off');
    iconOptIn.click();
    await find(() => iconOptIn.checked && readSecurityPreferences().remoteWebsiteIcons);
    iconOptIn.click();
    await find(() => !iconOptIn.checked && !readSecurityPreferences().remoteWebsiteIcons);
    const rail = q('.zk-personal-vault-filters');
    const filterSelect = q('select[aria-label="Filter vault items"]');
    if (matchMedia('(max-width: 1023px)').matches) {
      check(!rail.getClientRects().length && filterSelect.getBoundingClientRect().height >= 44, 'Mobile browse control is unavailable');
      for (const value of ['all','favorites','login','card','identity','note','sshkey','nofolder','trash']) {
        check([...filterSelect.options].some(option => option.value === value), 'Mobile filter missing ' + value);
      }
      filterSelect.value = 'note';
      filterSelect.dispatchEvent(new Event('change',{bubbles:true}));
      await find(() => !login.isConnected && q('.zk-vault-list')?.textContent.includes('Example note'));
      filterSelect.value = 'all';
      filterSelect.dispatchEvent(new Event('change',{bubbles:true}));
    } else {
      check(rail.getBoundingClientRect().width >= 208, 'Desktop vault filters are too narrow');
      const railButton = label => [...rail.querySelectorAll('button')].find(node => node.textContent.trim() === label);
      const group = railButton('Item types');
      group.click();
      await find(() => document.getElementById(group.getAttribute('aria-controls')).hidden);
      group.click();
      await find(() => !document.getElementById(group.getAttribute('aria-controls')).hidden);
      for (const label of ['My vault','Favorites','Login','Card','Identity','Note','SSH key','No folder','Trash']) {
        const row = railButton(label);
        check(row?.getBoundingClientRect().height >= 44, 'Desktop filter missing or too small ' + label);
        check(parseFloat(getComputedStyle(row).fontSize) >= 15, 'Vault filter text is too small');
        check(row.querySelector('.zk-vault-filter-icon svg').getBoundingClientRect().width >= 20, 'Vault filter icon is too small');
      }
      railButton('Note').click();
      await find(() => railButton('Note').getAttribute('aria-pressed') === 'true' && !login.isConnected);
      railButton('My vault').click();
    }
    const rockstar = await find(() => q('.zk-vault-row-open [data-site-mark="rockstar"] img')?.naturalWidth > 0);
    check(rockstar && login.querySelector('[data-kind="login"] svg'), 'Known websites need a real icon and unknown websites need the Login icon');
    const openItem = async title => (await find(() => [...document.querySelectorAll('.zk-vault-row-open')].find(row => row.textContent.includes(title)))).click();
    await openItem('Example login');
    const detail = await find(() => q('.zk-vault-item-details'));
    check(detail.textContent.includes('https://example.test') && !detail.textContent.includes('fictional-password'),'Details missing or exposed password');
    (await find(() => button('Copy password'))).click();
    await find(() => document.body.textContent.includes('Password copied to clipboard.'));
    (await find(() => button('Edit item'))).click();
    const copyIcon = await find(() => q('.zk-editor-secret-actions button[aria-label="Copy authenticator key"] svg'));
    const userIcon = q('.zk-editor-secret-actions button[aria-label="Copy username"] svg');
    const iconWidths = [getComputedStyle(copyIcon).width, getComputedStyle(userIcon).width];
    check(iconWidths.every(width => width === '16px'), 'Copy icons must fit the field (' + iconWidths.join(', ') + ')');
    check(!button('Save changes').querySelector('svg'), 'Save label must be text only');
    const generator = q('button[aria-label="Password options"]');
    generator.click();
    await find(() => q('#vault-password-length'));
    check(q('#vault-login-form-password').value === 'fictional-password','Opening password options replaced a saved password');
    check(q('#vault-password-length').getBoundingClientRect().height <= 32, 'Password range control is too tall');
    check(q('#vault-password-options').getBoundingClientRect().height < 150, 'Password options take too much vertical space');
    generator.click();
    const favorite = q('.zk-editor-favorite');
    check(favorite.getAttribute('aria-pressed') === 'false', 'Favorite starts in the wrong state');
    favorite.click();
    await find(() => storedRow.favorite && favorite.getAttribute('aria-pressed') === 'true' && !favorite.disabled);
    (await find(() => button('Add website'))).click();
    const added = await find(() => q('#vault-login-website-2'));
    check(document.activeElement===added,'Added website did not receive focus');
    check(getComputedStyle(added).borderTopWidth === '1px' && getComputedStyle(q('#vault-login-website')).borderTopWidth === '1px','Both website fields need a visible border');
    input(added,'bo.shoonya.com');
    const promote = await find(() => {
      const node = q('[aria-label="Make website 2 primary"]');
      return node && !node.disabled && node;
    });
    promote.click();
    await find(() => q('#vault-login-website')?.value === 'bo.shoonya.com');
    const addWebsite = async (index, address) => {
      button('Add website').click();
      const field = await find(() => q('#vault-login-website-' + index));
      input(field, address);
      return field;
    };
    await addWebsite(3, fullAddress);
    const customField = await addWebsite(4, 'ftp://portal.example.test');
    q('#vault-login-form').requestSubmit();
    await find(() => customField.getAttribute('aria-invalid') === 'true');
    check(writes === 1 && document.activeElement === customField, 'Invalid website should focus its field and block save');
    input(customField, customAddress);
    const otp = q('#vault-login-form-authenticatorKey');
    input(otp, 'otpauth://hotp/Fixture?secret=JBSWY3DPEHPK3PXP');
    await find(() => otp.getAttribute('aria-invalid') === 'true');
    input(otp, 'JBSW Y3DP EHPK 3PXP');
    await find(() => q('.zk-editor-otp-code')?.textContent.trim().length === 7);
    const setup = 'otpauth://totp/Fixture?secret=JBSWY3DPEHPK3PXP&digits=8&period=45';
    input(otp, setup);
    await find(() => q('.zk-editor-otp-code')?.textContent.trim().length === 9);
    q('#vault-login-form').requestSubmit();
    await find(() => writes === 2 && !q('#vault-login-form'));
    const expectedWebsites = ['https://bo.shoonya.com/', 'https://example.test/', fullAddress, customAddress];
    check(decodeVaultWebsites(storedRow.urlEncrypted).join('|') === expectedWebsites.join('|'), 'Full primary and secondary URLs must persist');
    check(!Object.hasOwn(loginUpdate,'passwordEncrypted') && storedRow.passwordEncrypted === 'fictional-password', 'Website edit altered an unchanged password');
    check(storedRow.totpSecretEncrypted===setup && storedRow.favorite,'OTP settings and favorite must persist');
    await find(() => q('.zk-vault-row-open [data-site-mark="shoonya"] img')?.naturalWidth > 0);
    await openItem('Example login');
    await find(() => q('.zk-vault-item-details .zk-vault-detail-website'));
    const detailLinks = [...document.querySelectorAll('.zk-vault-detail-website')];
    check(detailLinks.map(link => link.href).join('|') === expectedWebsites.join('|'), 'Reopened details lost a website address');
    check(detailLinks.every(link => link.target === '_blank' && link.rel.includes('noreferrer')), 'A website link lacks a safe new-tab target');
    (await find(() => button('Edit item'))).click();
    await find(() => q('#vault-login-form-authenticatorKey')?.value === setup && q('.zk-editor-otp-code')?.textContent.trim().length === 9);
    q('[aria-label="Close item editor"]').click();
    await find(() => !q('#vault-login-form'));
    await openItem('Imported login');
    (await find(() => button('Edit item'))).click();
    const importedPassword = await find(() => q('#vault-login-form-password'));
    check(!importedPassword.required && !importedPassword.value, 'Passwordless imported login requires inventing a password');
    await addWebsite(2, customAddress);
    q('#vault-login-form').requestSubmit();
    await find(() => !q('#vault-login-form') && decodeVaultWebsites(importedRow.urlEncrypted).includes(customAddress));
    check(importedRow.passwordEncrypted === '', 'A password was inserted into the import');
    check(!q('.zk-vault-list').textContent.includes('Private fixture note'), 'A note body is visible in the table');
    const note = await find(() => [...document.querySelectorAll('.zk-vault-row-open')].find(row => row.textContent.includes('Example note')));
    note.click();
    (await find(() => button('Edit item'))).click();
    const noteField = await find(() => q('#vault-note-form-notes'));
    const multiline = ['First line', 'Second line', 'Third line'].join(String.fromCharCode(10));
    input(noteField, multiline);
    const noteStyle = getComputedStyle(noteField);
    check(noteStyle.lineHeight === '26px' && noteStyle.backgroundSize.endsWith('26px') && noteStyle.backgroundAttachment === 'local', 'Note text and ruling are misaligned');
    check(noteStyle.backgroundColor === 'rgb(255, 255, 255)' && noteStyle.backgroundImage.includes('rgb(232, 235, 239)'), 'Note paper should be white with faint grey lines');
    q('.zk-editor-favorite').click();
    await find(() => storedNote.favorite);
    q('#vault-note-form').requestSubmit();
    await find(() => !q('#vault-note-form') && storedNote.notesEncrypted === multiline);
    check(storedNote.favorite, 'Note save should keep the favorite');
    check(q('.zk-vault-list').getBoundingClientRect().right <= innerWidth, 'Vault list overflows the viewport');
  }
  result.textContent = 'PASS';
})().catch(error => { result.textContent = 'FAIL ' + error.message; });
`;

// Stub secret handling and network boundaries only. Keep the real form, save, detail, and toggle logic.
const fixtureDir = path.join(output, 'fixtures');
fs.mkdirSync(fixtureDir);
const replacements = {
  'vaultContext.ts': `
    const context = {isUnlocked:true, rememberVaultCredentials(){}, encryptSecret:async value => ({ciphertext:value,nonce:'fixture'}),
      decryptItemSecret:async (_item,ciphertext) => ciphertext,
      getItemEncryptor:async envelope => ({itemEncVersion:1,...envelope,encrypt:async value => ({ciphertext:value,nonce:'fixture'})})};
    export const useVaultKey = () => context;`,
  'clipboard.ts': 'export const copyTextToClipboardSecure = async () => true;',
  'device.ts': 'export const getDeviceKeyRegistrationPayload = async () => null;',
  'account.ts': `export * from ${JSON.stringify(path.join(root, 'src/lib/accountKey.ts').replaceAll('\\','/'))}; export const generateAccountKey = () => ${JSON.stringify(signupKey)};`,
  'policy.ts': `
    export const MIN_MASTER_PASSPHRASE_LENGTH=12, MAX_MASTER_PASSPHRASE_LENGTH=128, MIN_MASTER_PASSPHRASE_ZXCVBN_SCORE=3, MASTER_PASSWORD_POLICY_TIMEOUT_MS=18000;
    const policy = {ok:true,warnings:[],strength:{score:4}};
    export const evaluateLocalMasterPasswordPolicy=()=>policy, evaluateMasterPasswordPolicy=async()=>policy,
      evaluateOfflineMasterPasswordPolicy=async()=>policy;`,
  'crypto.ts': `
    export {normalizeRecoveryKeyInput} from ${JSON.stringify(path.join(root, 'src/lib/vaultCrypto.ts').replaceAll('\\','/'))};
    export const DEFAULT_WRAP_ARGON2_PROFILE={memoryKib:65536,iterations:3,parallelism:1};
    export const prepareVaultBootstrap=async()=>({kdfMaterial:{kdfSalt:'fixture-salt'},verifyCommittedRoot:async value=>value?.kdfSalt==='fixture-salt'});
    export const deriveAuthSecret=async()=> 'fictional-verifier', deriveRecoverySecret=async()=> 'fictional-recovery-verifier';
    export const matchesRegisteredVaultProfile=(expected, actual)=>expected.kdfSalt === actual?.kdfSalt;
    export const verifyOriginalRecoveryKey=async(_master, _recovery, material)=>material.kdfSalt === 'fixture-salt';
    export const generateRecoveryKey=()=> 'AAAAAA-BBBBBB-CCCCCC-DDDDDD';
    export const DUAL_SECRET_KDF_ALGORITHM='argon2id+account-key', PERSONAL_VAULT_BINDING_ID='personal-vault', buildVaultFieldAad=()=> 'fixture';`,
};
for (const [name, body] of Object.entries(replacements)) fs.writeFileSync(path.join(fixtureDir, name), body);
const fromFixture = name => path.join(fixtureDir, name);
const { outputFiles } = buildSync({
  stdin: { contents: source, resolveDir: root, loader:'tsx' },
  bundle:true, write:false, format:'iife', jsx:'automatic',
  loader:{'.css':'empty','.ico':'dataurl','.png':'dataurl'},
  define:{'process.env.NODE_ENV':'"production"','import.meta.env':'{}','import.meta.url':'""'},
  alias:{
    '@/contexts/VaultKeyContext':fromFixture('vaultContext.ts'), '@/lib/clipboardSecurity':fromFixture('clipboard.ts'),
    '@/lib/deviceAssertion':fromFixture('device.ts'), '@/lib/accountKey':fromFixture('account.ts'),
    '@/lib/security/masterPasswordPolicy':fromFixture('policy.ts'), '@/lib/vaultCrypto':fromFixture('crypto.ts'),
    '@':path.join(root,'src'),
  },
});
const assets = path.join(root,'dist/assets');
const baseCss = fs.readFileSync(path.join(assets, fs.readdirSync(assets).find(name=>/^index-.*\.css$/.test(name))), 'utf8');
const css = baseCss + ['workspace', 'vault-workspace', 'vault-item-icon', 'vault-insights', 'vault-editor', 'auth-enrollment'].map(name => {
  const file = path.join(root,'src/styles',name+'.css');
  return fs.existsSync(file) ? fs.readFileSync(file,'utf8') : '';
}).join('\n');
const html = path.join(output,'fixture.html');
fs.writeFileSync(html,'<!doctype html><html data-app-surface="workspace"><meta name="viewport" content="width=device-width"><style>'+css+'</style><div id="root"></div><script>'+outputFiles[0].text.replaceAll('</script','<\\/script')+'</script>');
const edge = process.env.ORG_TEST_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const signupCases = [['signup',1200],['signup-file',390]];
const cases = process.argv.includes('--signup-only') ? signupCases : [...signupCases,['vault',1200],['vault',390]];
for (const [mode,width] of cases) {
  const run=spawnSync(edge,['--headless','--disable-gpu','--no-first-run','--disable-background-networking','--disable-extensions','--user-data-dir='+path.join(output,mode+width),'--window-size='+width+',900','--virtual-time-budget=110000','--dump-dom',pathToFileURL(html).href+'?mode='+mode],{encoding:'utf8',windowsHide:true,timeout:150000,maxBuffer:8*1024*1024});
  const verdict = run.stdout?.match(/<pre\b[^>]*id="result"[^>]*>([^<]*)<\/pre>/)?.[1];
  assert.equal(verdict,'PASS',mode+' '+width+' '+(verdict || run.error || 'Browser did not finish')+' '+output);
  console.log('PASS '+mode+' at '+width+' px');
}
