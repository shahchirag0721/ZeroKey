// Fictional values only. No browser profile, account, network, or real key is used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const React = require('react');
const { loadSource, render } = require('./verify-vault-ui.cjs');
const fixture = require('./enrollment-preview-fixtures.cjs');
const visuals = loadSource('src/components/auth/EnrollmentVisuals.tsx');
const account = loadSource('src/lib/accountKey.ts');
const qr = loadSource('src/lib/localAuthenticatorQr.ts');
let checks = 0;
function check(label, run) { run(); checks++; console.log('PASS: ' + label); }
function view(kind, changes = {}) {
  const { component, props } = fixture(kind);
  return render(React.createElement(loadSource('src/components/auth/' + component + '.tsx').default, { ...props, ...changes }));
}
function button(html, label) { return [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map(x => x[0]).find(x => x.includes(label)); }
const keyA = 'AK-' + Array(6).fill('AAAAA').join('-');
const keyB = 'AK-' + Array(6).fill('BBBBB').join('-');
function storage() { const data = new Map(); return { writes: 0, getItem: key => data.get(key) ?? null, setItem(key, value) { this.writes++; data.set(key, value); }, removeItem: key => data.delete(key) }; }
const local = storage();
global.window = { sessionStorage: storage(), localStorage: local };
check('Account lookup is email-specific and normalized', () => {
  account.saveAccountKeyForEmail(' FIRST@EXAMPLE.INVALID ', keyA);
  account.saveAccountKeyForEmail('second@example.invalid', keyB);
  assert.equal(account.readAccountKeyForEmail('first@example.invalid'), keyA);
  assert.equal(account.readAccountKeyForEmail('SECOND@example.invalid'), keyB);
  assert.equal(account.readAccountKeyForEmail('unknown@example.invalid'), '');
});
check('Forgetting one account preserves the other account', () => {
  account.clearAccountKeyForEmail('first@example.invalid');
  assert.equal(account.readAccountKeyForEmail('first@example.invalid'), '');
  assert.equal(account.readAccountKeyForEmail('second@example.invalid'), keyB);
});
check('A fresh independent tab storage does not inherit a saved key', () => {
  window.sessionStorage = storage();
  assert.equal(account.readAccountKeyForEmail('second@example.invalid'), '');
  assert.equal(local.writes, 0);
});
check('Blocked storage getters are handled without crashing login', () => {
  global.window = Object.defineProperties({}, { sessionStorage: { get() { throw Error('blocked'); } }, localStorage: { get() { throw Error('blocked'); } } });
  assert.doesNotThrow(() => account.saveAccountKeyForEmail('first@example.invalid', keyA));
  assert.equal(account.readAccountKeyForEmail('first@example.invalid'), '');
  assert.doesNotThrow(() => account.clearAccountKeyForEmail('first@example.invalid'));
});
delete global.window;
check('Blocked pending-challenge storage safely returns to sign in', () => {
  const pending = loadSource('src/lib/pendingTwoFactor.ts');
  Object.defineProperty(global, 'sessionStorage', { configurable: true, get() { throw Error('blocked'); } });
  try { assert.equal(pending.readPendingTwoFactorLogin(), null); assert.doesNotThrow(() => pending.clearPendingTwoFactorLogin()); }
  finally { delete global.sessionStorage; }
});
check('The derived sign-in proof stays in memory and belongs only to its unexpired challenge', () => {
  const pending = loadSource('src/lib/pendingTwoFactor.ts');
  global.sessionStorage = storage();
  try {
    const data = { challengeId: 'fixture-challenge', email: 'fixture@example.invalid', rememberMe: false, authSecret: 'fictional-auth-proof' };
    pending.savePendingTwoFactorLogin({ ...data, expiresAt: new Date(Date.now() + 60000).toISOString() });
    assert.equal(pending.readPendingTwoFactorProof(data.challengeId), data.authSecret);
    assert.equal(pending.readPendingTwoFactorProof('unrelated-challenge'), '');
    assert.equal(pending.readPendingTwoFactorLogin().challengeId, data.challengeId);
    assert.doesNotMatch(sessionStorage.getItem('pending_two_factor_login'), /fictional-auth-proof/);
    pending.savePendingTwoFactorLogin({ ...data, expiresAt: new Date(Date.now() - 1).toISOString() });
    assert.equal(pending.readPendingTwoFactorProof(data.challengeId), '');
  } finally {
    pending.clearPendingTwoFactorLogin();
    delete global.sessionStorage;
  }
});
check('Invalid keys are never returned as valid crypto material', () => {
  assert.equal(account.normalizeAccountKeyForCrypto('not a key'), '');
  assert.equal(account.isValidNormalizedAccountKey(keyA), true);
});
check('Authenticator QR is generated as local image data', () => {
  const uri = fixture('two-factor-setup').props.setup.otpauthUri;
  assert.match(qr.createLocalAuthenticatorQr(uri), /^data:image\/gif;base64,/);
  for (const invalid of ['', 'https://example.invalid/?secret=test', 'otpauth://totp/Test', 'otpauth://hotp/Test?secret=test', 'x'.repeat(4097)]) assert.equal(qr.createLocalAuthenticatorQr(invalid), '');
});
check('Setup ignores remote QR URLs and does not render external image requests', () => {
  const html = view('two-factor-setup');
  assert.match(html, /src="data:image\/gif;base64,/);
  assert.doesNotMatch(html, /never-request-this|src="https?:/);
  assert.match(html, /Generated locally/);
});
check('Unknown and failed 2FA status do not claim enabled protection', () => {
  for (const changes of [{ loaded: false }, { error: 'Status unavailable' }]) {
    const html = view('two-factor-off', changes);
    assert.doesNotMatch(html, /Start 2FA setup|Your second factor is on/);
    assert.match(html, /Loading status|Unavailable/);
  }
});
check('Setup confirmation requires six numeric digits, not just six characters', () => {
  for (const setupCode of ['', '123', 'abcdef']) assert.match(button(view('two-factor-setup', { setupCode }), 'Verify &amp; enable'), / disabled=""/);
  assert.doesNotMatch(button(view('two-factor-setup', { setupCode: '123456' }), 'Verify &amp; enable'), / disabled=""/);
});
check('Busy setup cannot submit verification again', () => assert.match(button(view('two-factor-setup', { setupCode: '123456', busy: true }), 'Verifying'), / disabled=""/));
check('Enabled state reports actual remaining recovery codes', () => {
  assert.match(view('two-factor-enabled'), /<strong>6<\/strong>/);
  const props = fixture('two-factor-enabled').props;
  assert.match(view('two-factor-enabled', { status: { ...props.status, recoveryCodesRemaining: 0 } }), /No unused codes/);
});
check('Code readiness reports entry, never verified success', () => {
  const html = render(React.createElement(visuals.CodeReadiness, { value: '12a345678' }));
  assert.match(html, /6\/6 digits entered · not yet verified/);
  assert.equal((html.match(/data-filled="true"/g) || []).length, 6);
});
check('Passphrase meter is a bounded local estimate with actual check counts', () => {
  for (const [score, expected] of [[NaN, 0], [-1, 0], [140, 100]]) {
    const html = render(React.createElement(visuals.PassphraseReadiness, { score, label: 'Example', requirements: [{ met: true, text: 'Length' }, { met: false, text: 'Pattern' }] }));
    assert.match(html, new RegExp('aria-valuenow="' + expected + '"'));
    assert.match(html, /Local strength estimate/); assert.match(html, /1\/2/); assert.doesNotMatch(html, /NaN/);
  }
});
check('Preparation does not claim the account is already created', () => assert.match(view('prepare'), /Your account is created only after the final step/));
check('Recovery keys are masked and absent from the initial document', () => {
  const html = view('recovery');
  assert.doesNotMatch(html, /FICTIONAL-RECOVERY-KIT|AK-AAAAA/);
  assert.match(html, /Show both keys/);
});
check('Signup requires offline custody confirmation and both matching keys', () => {
  assert.match(button(view('recovery'), 'Complete account setup'), / disabled=""/);
  assert.match(button(view('recovery', { saved: true }), 'Complete account setup'), / disabled=""/);
  assert.match(button(view('recovery', { savedKeyMatches: true }), 'Complete account setup'), / disabled=""/);
  assert.match(button(view('recovery', { saved: true, savedKeyMatches: true }), 'Complete account setup'), / disabled=""/);
  assert.doesNotMatch(button(view('recovery', { saved: true, savedKeyMatches: true, savedRecoveryKeyMatches: true }), 'Complete account setup'), / disabled=""/);
  assert.match(button(view('recovery', { saved: true, savedKeyMatches: true, savedRecoveryKeyMatches: true, busy: true }), 'Complete account setup'), / disabled=""/);
  assert.doesNotMatch(view('recovery'), /Download PDF|Preparing PDF/);
  assert.match(view('recovery'), /independently encrypted offline storage/);
});
check('2FA login uses real expiry time, with a bounded time bar', () => {
  assert.match(view('verify'), /7:00/);
  assert.match(view('verify', { remainingMs: 99999999 }), /width:100%/);
  assert.match(button(view('verify', { remainingMs: 0, masterPassword: 'fictional', authCode: '123456' }), 'Verify &amp; unlock'), / disabled=""/);
  assert.doesNotMatch(view('verify', { durationMs: NaN }), /role="meter"|NaN/);
});
check('2FA login requests missing Account Secret Key and reuses only a valid available one', () => {
  assert.match(view('verify'), /Account Secret Key available/);
  assert.doesNotMatch(view('verify'), /AK-AAAAA/);
  const html = view('verify', { accountKey: '', masterPassword: 'fictional', authCode: '123456' });
  assert.match(html, /Account Secret Key required/);
  assert.match(button(html, 'Verify &amp; unlock'), / disabled=""/);
});
check('Authenticator and recovery inputs are separate selected modes', () => {
  assert.match(view('verify'), /id="two-factor-code"/);
  assert.doesNotMatch(view('verify'), /id="two-factor-recovery"/);
  assert.match(view('verify', { useRecoveryCode: true }), /id="two-factor-recovery"/);
  assert.doesNotMatch(view('verify', { useRecoveryCode: true }), /id="two-factor-code"/);
  assert.match(button(view('verify', { masterPassword: 'fictional', authCode: 'abcdef' }), 'Verify &amp; unlock'), / disabled=""/);
});
// Execute the actual controller handlers in isolation rather than duplicating their logic.
function handler(file, name, bindings) {
  const source = fs.readFileSync(file, 'utf8'); let expression;
  traverse(parser.parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] }), { VariableDeclarator(p) { if (p.node.id.name === name) expression = source.slice(p.node.init.start, p.node.init.end); } });
  assert.ok(expression, name + ' must exist');
  const compiled = ts.transpileModule('const handler = ' + expression, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(bindings), compiled + ';return handler;')(...Object.values(bindings));
}
check('Changing login email replaces the carried key and clears its visibility', () => {
  const state = {};
  const bindings = { email: 'old@example.invalid', readAccountKeyForEmail: email => email === 'new@example.invalid' ? keyB : '' };
  for (const key of ['Email', 'AccountKey', 'KeyFromSession', 'AccountKeyRequired', 'EditAccountKey', 'ShowAccountKey']) bindings['set' + key] = value => { state[key] = value; };
  handler('src/pages/LoginPage.tsx', 'handleEmailChange', bindings)('new@example.invalid');
  assert.equal(state.AccountKey, keyB); assert.equal(state.KeyFromSession, true); assert.equal(state.ShowAccountKey, false);
  handler('src/pages/LoginPage.tsx', 'handleEmailChange', bindings)('unknown@example.invalid');
  assert.equal(state.AccountKey, ''); assert.equal(state.KeyFromSession, false);
});
check('Both login controllers apply Secret Key only for the server-required dual-secret profile', () => {
  assert.match(fs.readFileSync('src/pages/LoginPage.tsx', 'utf8'), /effectiveAccountKey = requiresAccountKey && isValidNormalizedAccountKey/);
  assert.match(fs.readFileSync('src/pages/LoginTwoFactorPage.tsx', 'utf8'), /effectiveAccountKey = pending.accountKeyRequired && isValidNormalizedAccountKey/);
});
(async () => {
  async function attempt(changes) {
    const calls = []; const errors = [];
    const cooldown = { isBlocked: () => false, capture() {} };
    const bindings = { isSubmitting: false, pending: { challengeId: 'fictional', accountKeyRequired: true }, masterPassword: 'fictional', accountKey: keyA, useRecoveryCode: false, twoFactorCode: '123456', recoveryCode: 'BACKUP-EXAMPLE', getPendingTwoFactorRemainingMs: () => 10000, isValidNormalizedAccountKey: account.isValidNormalizedAccountKey, setIsSubmitting() {}, getOrCreateDeviceId: () => 'fixture-device', verifyLoginTwoFactor: async value => { calls.push(value); throw Error('Offline stop before authentication'); }, lock() {}, axios: { isAxiosError: () => false }, toast: { error: value => errors.push(value) }, handleBackToLogin() {}, otpCooldown: cooldown, vaultCooldown: cooldown, ...changes };
    await handler('src/pages/LoginTwoFactorPage.tsx', 'handleSubmit', bindings)({ preventDefault() {} });
    return { calls, errors };
  }
  const otp = await attempt({});
  check('Actual 2FA handler submits only selected authenticator code', () => { assert.equal(otp.calls.length, 1); assert.equal(otp.calls[0].code, '123456'); assert.equal(otp.calls[0].recoveryCode, undefined); });
  const recovery = await attempt({ useRecoveryCode: true });
  check('Actual 2FA handler submits only selected recovery code', () => { assert.equal(recovery.calls.length, 1); assert.equal(recovery.calls[0].code, undefined); assert.equal(recovery.calls[0].recoveryCode, 'BACKUP-EXAMPLE'); });
  for (const [label, changes] of [['Missing key', { accountKey: '' }], ['Invalid OTP', { twoFactorCode: 'abcdef' }], ['Expired challenge', { getPendingTwoFactorRemainingMs: () => 0 }], ['Already submitting', { isSubmitting: true }]]) {
    const result = await attempt(changes);
    check(label + ' cannot consume a 2FA challenge', () => assert.equal(result.calls.length, 0));
  }
  const replayActions = [];
  await attempt({
    verifyLoginTwoFactor: async () => { throw { response: { data: { code: 'TOTP_ALREADY_USED', error: 'Code already used. Wait for the next code.' } } }; },
    axios: { isAxiosError: () => true },
    setTwoFactorCode: value => replayActions.push(value),
    handleBackToLogin: () => replayActions.push('redirect'),
  });
  check('A replay clears only the code and leaves the sign-in challenge open', () => assert.deepEqual(replayActions, ['']));

  let finishUpgrade;
  let upgradeStarted;
  const enteredUpgrade = new Promise(resolve => { upgradeStarted = resolve; });
  const upgradeResult = new Promise(resolve => { finishUpgrade = resolve; });
  const actions = [];
  const material = { fixture: 'authenticated vault profile' };
  const inProgress = attempt({
    pending: { challengeId: 'fictional', email: 'owner@example.invalid' },
    normalizeAccountKeyInput: account.normalizeAccountKeyInput,
    verifyLoginTwoFactor: async () => { actions.push('verify'); return { kdfMaterial: material, verifierUpgradeRequired: true }; },
    isValidVaultKdfMaterial: value => value === material,
    unlock: async () => { actions.push('unlock'); return true; },
    storeAuthToken: () => actions.push('session'),
    readPendingTwoFactorProof: id => id === 'fictional' ? 'fictional-derived-proof' : '',
    apiUrl: path => path,
    axios: { isAxiosError: () => false, post: async (url, data) => {
      actions.push([url, data.authSecret]);
      upgradeStarted();
      return upgradeResult;
    } },
    deriveFingerprintPhraseFromAuthPayload: async () => null,
    saveStoredUserProfile() {}, clearPendingTwoFactorLogin() {},
    onLogin: () => actions.push('onLogin'),
    navigate: path => actions.push(path),
    window: { setTimeout() {} },
  });
  await Promise.race([enteredUpgrade, inProgress]);
  check('MFA uses the challenge-bound proof for the authenticated upgrade before navigation', () => assert.deepEqual(actions, [
    'verify', 'unlock', 'session', ['/api/auth/verifier/upgrade', 'fictional-derived-proof'],
  ]));
  finishUpgrade({ data: { current: true, upgraded: false } });
  const migrated = await inProgress;
  check('An already-current verifier completes normal login', () => {
    assert.deepEqual(migrated.errors, []);
    assert.deepEqual(actions.slice(-2), ['onLogin', '/dashboard']);
  });

  const settingsActions = [];
  const disable = handler('src/pages/dashboard/SettingsPage.tsx', 'handleDisableTwoFactor', {
    twoFactorDisableCode: '', twoFactorRecoveryCode: 'fictional-code',
    setIsTwoFactorLoading: value => settingsActions.push(['busy', value]),
    disableTwoFactor: async body => { settingsActions.push(body); return { enabled: false }; },
    setTwoFactorState: state => settingsActions.push(state), setTwoFactorDisableCode() {}, setTwoFactorRecoveryCode() {},
    setLatestRecoveryCodes() {}, setTwoFactorSetup() {}, appendLocalActivityEvent() {},
    toast: { success: message => settingsActions.push(message) },
  });
  await disable();
  check('MFA disable uses one selected code and immediately updates Settings from the server response', () => {
    assert.deepEqual(settingsActions, [
      ['busy', true], { code: undefined, recoveryCode: 'FICTIONAL-CODE' }, { enabled: false }, '2FA disabled.', ['busy', false],
    ]);
    assert.match(view('two-factor-enabled'), /wait for the next code/);
  });
  console.log('\n' + checks + ' enrollment/security regression checks passed. Fictional fixtures only.');
})().catch(error => { console.error(error); process.exitCode = 1; });
