// Exercises the real Organization page and API parser with an isolated browser and fake responses.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const runtime = path.resolve(root, '../runtime');
fs.mkdirSync(runtime, { recursive: true });
const output = fs.mkdtempSync(path.join(runtime, 'organization-switching-'));
const page = path.join(output, 'index.html');
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const fixture = `
  import { createRoot } from 'react-dom/client';
  import { Link, MemoryRouter, Routes, Route } from 'react-router-dom';
  import axios from 'axios';
  import OrganizationsPage from '@/pages/dashboard/OrganizationsPage';
  import DashboardLayout from '@/pages/dashboard/DashboardLayout';
  import DashboardOverview from '@/pages/dashboard/DashboardOverview';
  import AdminConsolePage from '@/pages/dashboard/AdminConsolePage';
  import { withLocalVaultAttempt, localVaultDeadline } from '@/lib/localVaultThrottle';
  import { AuthCooldownNotice } from '@/components/auth/AuthCooldown';
  import { useAuthCooldown } from '@/hooks/useAuthCooldown';
  import { captureAuthCooldown } from '@/lib/authCooldownStore';
  import { storeAuthToken } from '@/lib/authToken';
  import { buildActivitySeries } from '@/lib/organizationDashboardInsights';

  const organization = (id, name, role) => ({ id, name, role, status: 'active', slug: id, memberId: id + '-member', memberStatus: 'active', createdAt: '2026-07-15T10:00:00Z' });
  const alpha = organization('alpha', 'Alpha Workspace', 'owner');
  const beta = organization('beta', 'Beta Workspace', 'auditor');
  const mock = window.mock = { rows: [alpha], requests: [], hold: {} };
  mock.series = buildActivitySeries;
  const mode = new URLSearchParams(location.search).get('mode');
  const tenantFixture = mode === 'admin-lifetime';
  if (mode === 'empty') mock.rows = [];
  if (mode === 'multiple' || mode === 'retry') mock.rows = [alpha, beta];
  if (mode === 'retry') mock.nextList = 'fail';
  if (mode === 'hold') mock.nextList = 'hold';
  mock.design = mode === 'design';
  storeAuthToken();
  axios.defaults.adapter = async (request) => {
    const url = new URL(request.url, 'https://fixture.invalid');
    const route = url.pathname;
    mock.requests.push(route);
    if (request.method && request.method !== 'get') {
      mock.mutations ||= [];
      mock.mutations.push({ route, method: request.method, data: request.data });
    }
    let data = {};
    if (route === '/api/vault') {
      if (mock.holdPersonal) await new Promise(resolve => { mock.releasePersonal = resolve; });
      data = [];
    } else if (route === '/api/admin/organizations') {
      data = { organizations: tenantFixture ? [alpha, {...beta, role:'owner'}] : [alpha] };
    } else if (route.endsWith('/alpha/overview') && route.startsWith('/api/admin/')) {
      if (mock.holdAdmin) await new Promise((resolve, reject) => {
        mock.releaseAdmin = () => resolve();
        mock.failAdmin = () => reject(Error('Synthetic admin data request failed'));
      });
      data = { organization: alpha };
    } else if (route === '/api/orgs') {
      const snapshot = mock.rows;
      const response = mock.nextList;
      mock.nextList = null;
      if (response === 'fail') throw Error('Temporary directory error');
      if (response === 'malformed') data = {};
      else {
        if (response === 'hold') await new Promise(resolve => { mock.releaseList = resolve; });
        data = { organizations: snapshot };
      }
    } else {
      const id = route.split('/')[3];
      if (tenantFixture && route.endsWith('/approvals/queue')) {
        if (id === 'alpha') await new Promise(resolve => {
          mock.releaseAlphaApprovals = resolve;
          request.signal?.addEventListener('abort', () => { mock.alphaApprovalsCancelled = true; }, { once:true });
        });
        data = { pending: [{ requestKey: id, status:'pending', memberId: id + '-member', memberRole:'member',
          memberEmail:id+'-queue@example.test', vaultName:id+'-queue-marker', vaultId:'vault', riskLevel:'low', requiredApprovals:1 }] };
      }
      if (route.endsWith('/groups') && mock.holdGroups) await new Promise(resolve => { mock.releaseGroups = resolve; });
      if (mock.failure && route.endsWith(mock.failure)) throw new axios.AxiosError('Synthetic data failure', 'ERR_BAD_RESPONSE', request, null, { status: mock.failureStatus || 500, data: {}, headers: {}, config: request });
      if (route.endsWith('/members')) data = { members: [], stats: { total: 0, active: 0, pending: 0, suspended: 0, removed: 0 } };
      if (route.endsWith('/vaults')) data = { vaults: [] };
      if (route.endsWith('/grants/pending-issuance')) data = { pending: [] };
      if (route.endsWith('/policies')) data = { policy: { requireMfa: true, requireAdminPasskey: false } };
      if (route.endsWith('/activity')) {
        if (mock.hold[id]) {
          mock.hold[id] = false;
          await new Promise(resolve => { mock.releaseActivity = resolve; });
        }
        data = { events: [{ id, actionType: id + ' activity', createdAt: '2026-11-25T00:00:00Z' }] };
      }
      if (route.endsWith('/groups')) data = { groups: [{ id: id + '-team', name: id + ' team' }] };
      if (mock.design) {
        const approvalConfig = { matrix: ['low','medium','high','critical'].map((riskLevel,i) => ({id:riskLevel,label:riskLevel,riskLevel,requiredApprovals:i < 2 ? 1 : 2,allowedRoles:['owner','admin'],requireOwner:i === 3,escalateAfterMinutes:240})),autoDenyAfterMinutes:1440,updatedAt:new Date().toISOString() };
        if (route.endsWith('/roles/matrix')) data = { actorRole:'owner',roles:['owner','admin','manager','member','guest'].map((role,i) => ({role,canAssign:i < 2 ? ['admin','manager','member','guest'] : [],capabilities:i < 2 ? ['member.read','member.invite','role.assign','vault.manage'] : ['member.read']})) };
        if (route.endsWith('/invites')) data = { invites:mock.emptyInvites ? [] : [{inviteId:'sent-one',email:'new-teammate@example.test',role:'member',createdByMemberId:'alpha-member',createdByEmail:'owner@example.test',groupCount:1,vaultScopeCount:1,expiresAt:'2026-12-12T10:00:00Z'}] };
        if (route.endsWith('/invites/incoming')) data = { invites:[{inviteId:'incoming-one',organizationId:'partner',organizationName:'Partner workspace',role:'member',invitedByEmail:'partner@example.test',expiresAt:'2026-12-12T10:00:00Z',groupCount:1,vaultScopeCount:0}] };
        if (route.endsWith('/approvals/config')) data = { config:approvalConfig };
        if (route.endsWith('/approvals/queue')) data = { config:approvalConfig,pending:mock.emptyApprovals ? [] : ['pending','ready','denied'].map((status,i) => ({requestKey:'request-'+i,memberId:'member-'+(i+2),memberEmail:'member'+(i+2)+'@example.test',memberRole:'member',vaultId:'vault-'+i,vaultName:['Engineering','Finance','Operations'][i],riskLevel:'high',status,requiredApprovals:2,approvedCount:i === 1 ? 2 : 1,deniedCount:i === 2 ? 1 : 0,canActorDecide:i !== 2 && !(i === 0 && mock.readOnlyApprovals),readyForIssuance:i === 1,reason:i === 0 && mock.readOnlyApprovals ? 'no_active_grant' : 'Access needed for the monthly team review.',escalateAt:'2026-12-01T10:00:00Z',approvals:i === 0 && mock.readOnlyApprovals ? [] : [{actorRole:'admin',decision:'approve',decidedAt:'2026-11-25T10:00:00Z',reason:'Team responsibility confirmed.'}],vaultGovernance:{sensitivity:'high',accessApprovalMode:'approval_required',effectiveApprovalRisk:'high'}})) };
        const date = days => new Date(Date.now() - days * 86400000).toISOString();
        if (route.endsWith('/members')) data = { members: Array.from({ length: 8 }, (_, i) => ({ id: 'member-' + i, email: 'member' + i + '@example.test', role: i < 2 ? 'owner' : 'member', status: i < 6 ? 'active' : i === 6 ? 'pending' : 'suspended', lastActiveAt: date(i === 5 ? 40 : 1) })), stats: { total: 8, active: 6, pending: 1, suspended: 1, removed: 0 } };
        if (route.endsWith('/vaults')) data = { vaults: ['Engineering', 'Finance', 'Operations', 'Design', 'Support', 'Archive', 'Product research and long workspace names for wrapping checks'].map((name, i) => ({ id: 'vault-' + i, nameEncrypted: btoa(JSON.stringify({ name })), status: i === 5 ? 'archived' : 'active', updatedAt: date(i), permissions: { canRead: true, canWrite: true, canManage: true } })) };
        if (route.endsWith('/activity')) data = { events: Array.from({ length: 28 }, (_, i) => ({ id: 'event-' + i, actionType: ['member.invited', 'vault.created', 'policy.updated', 'access.granted'][i % 4], actor: { memberId: 'owner', email: 'owner@example.test', role: 'owner' }, targetType: 'organization', createdAt: date(i < 20 ? Math.floor(i / 3) : 15) })), nextBefore: date(16) };
        if (route.endsWith('/activity') && request.params?.from) {
          const from = new Date(request.params.from), until = new Date(request.params.before);
          data.events = data.events.filter(event => new Date(event.createdAt) >= from && new Date(event.createdAt) < until);
          data.nextBefore = null;
        }
        if (route.endsWith('/grants/pending-issuance')) data = { pending: [{ memberId: 'one', vaultId: 'vault-0' }, { memberId: 'two', vaultId: 'vault-0' }] };
        if (route.endsWith('/groups')) data = { groups: [
          { id: 'engineering', name: 'Engineering', description: 'Infrastructure, platform and product delivery.', memberCount: 3, members: [{ memberId: 'e1', email: 'alex@example.test', role: 'owner', status: 'active' }, { memberId: 'e2', email: 'jordan@example.test', role: 'member', status: 'active' }, { memberId: 'e3', email: 'sam@example.test', role: 'member', status: 'suspended' }] },
          { id: 'finance', name: 'Finance', description: 'Payments and treasury access.', memberCount: 1, members: [{ memberId: 'f1', email: 'finance@example.test', role: 'admin', status: 'active' }] },
          { id: 'operations', name: 'Operations and international customer experience', description: 'A long team description that should wrap cleanly on narrow screens without changing the page width.', memberCount: 1, members: [{ memberId: 'o1', email: 'a-very-long-member-email-for-responsive-checks@example.test', role: 'member', status: 'active' }] },
          { id: 'research', name: 'Research', description: '', memberCount: 0, members: [] }
        ] };
      }
      if (mock.emptyActivity && route.endsWith('/activity')) data = { events: [] };
      if (mock.malformedPolicies && route.endsWith('/policies')) data = {};
      if (mock.emptyGroups && route.endsWith('/groups')) data = { groups: [] };
      if (mock.malformedGroups && route.endsWith('/groups')) data = {};
    }
    return { data, status: 200, statusText: 'OK', headers: {}, config: request };
  };
  mock.addBeta = () => { mock.rows = [alpha, beta]; };
  mock.localFail = () => withLocalVaultAttempt('device-fixture', async () => false);
  mock.localDeadline = () => localVaultDeadline('device-fixture');
  mock.serverCooldown = () => captureAuthCooldown('password', 'countdown-fixture', { isAxiosError: true, response: { status: 429, data: { retryAfterSeconds: 30 } } });
  function CountdownFixture() {
    const cooldown = useAuthCooldown('password', 'countdown-fixture');
    return <div id="countdown-fixture"><AuthCooldownNotice seconds={cooldown.seconds} /><button disabled={cooldown.seconds > 0}>Verify fixture</button></div>;
  }
  createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={[tenantFixture
    ? '/dashboard/admin?org=alpha&tab=approvals-exceptions' : '/dashboard/organization?tab=dashboard']}>
    <Routes>
      <Route path="/dashboard" element={<DashboardLayout onLogout={() => {}} />}>
        <Route index element={<DashboardOverview />} />
        <Route path="admin" element={<AdminConsolePage />} />
        <Route path="organization" element={<>
          <nav>
            <Link to="?tab=dashboard">Dashboard test link</Link>
            <Link to="?tab=overview">Overview test link</Link>
            <Link to="?tab=members">Members test link</Link>
            <Link to="/dashboard">Personal test link</Link>
            <Link to="/dashboard/admin?tab=dashboard">Admin test link</Link>
          </nav>
          <OrganizationsPage />
          <CountdownFixture />
          <div style={{ height: 2000 }} aria-hidden="true" />
        </>} />
      </Route>
    </Routes>
  </MemoryRouter>);
`;

async function main() {
  const built = await esbuild.build({
    stdin: { contents: fixture, loader: 'tsx', resolveDir: root },
    bundle: true, write: false, format: 'iife', platform: 'browser', jsx: 'automatic',
    alias: { '@': path.join(root, 'src') }, loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
    plugins: [{
      name: 'no-vault-keys',
      setup(build) {
        build.onResolve({ filter: /^@\/hooks\/useOrganizationItemCryptoRuntime$/ }, () => ({ path: 'vault', namespace: 'fixture' }));
        build.onResolve({ filter: /^@\/contexts\/VaultKeyContext$/ }, () => ({ path: 'context', namespace: 'fixture' }));
        build.onLoad({ filter: /^vault$/, namespace: 'fixture' }, () => ({
          contents: `const empty = {}; export function useOrganizationItemCryptoRuntime() { return empty; } export function encodeBase64Utf8(value) { return btoa(value); }`,
        }));
        build.onLoad({ filter: /^context$/, namespace: 'fixture' }, () => ({
          contents: `const context = { isUnlocked: true, hasVaultCredentials: true, lock() {} }; export function useVaultKey() { return context; }`,
        }));
      },
    }],
  });
  const css = ['workspace', 'zerokey-loader'].map(name => fs.readFileSync(path.join(root, 'src/styles', name + '.css'), 'utf8')).join('\n');
  fs.writeFileSync(page, '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}' + css + '</style><div id="root"></div><script>' + built.outputFiles[0].text.replaceAll('</script', '<\\/script') + '</script>');

  const profile = path.join(output, 'profile');
  const edge = process.env.ORG_TEST_EDGE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const browser = spawn(edge, ['--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--disable-sync', '--disable-extensions', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let ws;
  try {
    let port;
    for (let i = 0; i < 100 && !port; i++) {
      try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split(/\r?\n/)[0]; }
      catch { await delay(100); }
    }
    assert.ok(port, 'Isolated browser did not start');
    const targets = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
    ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let sequence = 0;
    const pending = new Map();
    const uncaught = [];
    ws.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown') uncaught.push(message.params.exceptionDetails.exception?.description);
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id);
      if (message.error) request.reject(Error(message.error.message));
      else request.resolve(message.result);
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    await send('Runtime.enable');
    const run = async expression => {
      const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (reply.exceptionDetails) throw Error(reply.exceptionDetails.exception?.description || 'Fixture evaluation failed');
      return reply.result.value;
    };
    const waitFor = async (expression, label) => {
      for (let i = 0; i < 100; i++) {
        if (await run(expression).catch(() => false)) return;
        await delay(50);
      }
      const failureShot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(output, 'failure.png'), Buffer.from(failureShot.data, 'base64'));
      console.log('Failure evidence: ' + output);
      throw Error(label + '\n' + await run('document.body.innerText.slice(0, 1200)') + '\n' + uncaught.slice(-2).join('\n'));
    };
    const selected = (id) => waitFor(`document.querySelector('header select')?.value === '${id}'`, 'Expected selected organization ' + id);
    const select = (id) => run(`{const s = document.querySelector('header select'); s.focus(); s.value = '${id}'; s.dispatchEvent(new Event('change', { bubbles: true }));}`);
    const refresh = () => run(`document.querySelector('button[aria-label="Refresh organizations"], button[aria-label="Refresh dashboard data"]').click()`);
    const tab = (name) => run(`Array.from(document.querySelectorAll('nav a')).find(a => a.textContent === '${name} test link').click()`);
    const open = (mode) => send('Page.navigate', { url: pathToFileURL(page).href + (mode ? '?mode=' + mode : '') });

    if (process.argv.includes('--admin-lifetime')) {
      await open('admin-lifetime');
      await waitFor('!!mock.releaseAlphaApprovals', 'Hold the old tenant approval response');
      await run(`{const select = document.querySelector('select:has(option[value="beta"])');
        select.value = 'beta'; select.dispatchEvent(new Event('change', { bubbles: true }));}`);
      await waitFor('document.body.innerText.includes("beta-queue-marker")', 'Beta receives its own approval data');
      assert.equal(await run('mock.alphaApprovalsCancelled'), true);
      await run('mock.releaseAlphaApprovals()');
      await send('Runtime.evaluate', { expression: 'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))', awaitPromise: true });
      assert.equal(await run('document.body.innerText.includes("alpha-queue-marker")'), false);
      assert.equal(await run('document.body.innerText.includes("beta-queue-marker")'), true);
      assert.equal(uncaught.length, 0, uncaught.join('\n'));
      console.log('PASS: delayed approval results from an inactive Admin tenant preserve the new tenant’s queue.');
      return;
    }

    await open();
    await selected('alpha');
    await select('');
    await selected('alpha');
    assert.equal(await run('document.body.innerText.includes("Create a workspace")'), false);
    assert.equal(await run(`document.querySelector('header option[value=""]')?.disabled`), true);
    console.log('PASS single organization and blank placeholder');

    await run('mock.addBeta()');
    await refresh();
    await waitFor(`!!document.querySelector('header option[value="beta"]')`, 'Both organizations must appear');
    await run(`mock.hold.alpha = true; document.querySelector('button[aria-label="Refresh recent activity"]').click()`);
    await waitFor('!!mock.releaseActivity', 'Alpha activity request held');
    await select('beta');
    await selected('beta');
    assert.equal(await run(`document.activeElement === document.querySelector('header select')`), true);
    await waitFor('document.body.innerText.includes("Beta activity")', 'Beta activity must load');
    await run('mock.releaseActivity()');
    await delay(150);
    assert.equal(await run('document.body.innerText.includes("Alpha activity")'), false);
    await tab('Overview');
    await waitFor(`document.querySelector('.zk-org-profile-page header select')?.value === 'beta'`, 'Overview selector must show Beta');
    await select('');
    await selected('beta');
    await select('alpha');
    await selected('alpha');
    await waitFor('document.body.innerText.includes("alpha team")', 'Alpha overview data must load');
    await tab('Members');
    await waitFor(`document.querySelector('header select[aria-label="Organization"]')?.value === 'alpha'`, 'Section header selector must show Alpha');
    await select('');
    await selected('alpha');
    await select('beta');
    await waitFor('!!document.querySelector(".zk-org-profile-page")', 'Switch from restricted section redirects to Overview');
    await selected('beta');
    await tab('Dashboard');
    await waitFor('!!document.querySelector(".zk-org-command-page")', 'Dashboard must return');
    console.log('PASS switching both ways, late responses, and restricted-tab recovery');

    for (const scenario of ['fail', 'malformed']) {
      await run(`mock.nextList = '${scenario}'`);
      await refresh();
      await waitFor(`!document.querySelector('button[aria-label="Refresh organizations"], button[aria-label="Refresh dashboard data"]').disabled`, 'Refresh completed');
      await selected('beta');
      assert.equal(await run(`!!document.querySelector('header option[value="alpha"]')`), true);
    }
    await run('mock.nextList = "hold"');
    await refresh();
    await waitFor('!!mock.releaseList', 'Directory refresh held');
    assert.equal(await run(`document.querySelector('header select').disabled`), false);
    await select('alpha');
    await selected('alpha');
    await run('mock.releaseList()');
    await waitFor(`!document.querySelector('button[aria-label="Refresh organizations"], button[aria-label="Refresh dashboard data"]').disabled`, 'Held refresh completed');
    await selected('alpha');
    await select('beta');
    await selected('beta');
    console.log('PASS refresh failures retain options and slow refresh preserves latest choice');

    await open('multiple');
    await selected('beta');
    assert.equal(await run(`!!document.querySelector('header option[value="alpha"]')`), true);
    await open('retry');
    await waitFor('document.body.innerText.includes("Couldn’t load organizations")', 'Initial failure must show retry');
    await run(`Array.from(document.querySelectorAll('button')).find(button => button.textContent.trim() === 'Try again').click()`);
    await selected('beta');
    await run('mock.rows = mock.rows.filter(org => org.id === "alpha")');
    await refresh();
    await selected('alpha');
    assert.equal(await run(`!!document.querySelector('header option[value="beta"]')`), false);
    await open('empty');
    await waitFor('document.body.innerText.includes("Create a workspace")', 'Confirmed empty list must show setup');
    console.log('PASS reload and retry restore selection, removed membership falls back, and true empty list opens setup');

    await open('hold');
    await waitFor('!!window.mock?.releaseList && !!document.querySelector(".zk-loading-art")', 'A pending directory shows the branded loader');
    await run('mock.releaseList()');
    await waitFor('!!document.querySelector(".zk-org-command-page") && !document.querySelector(".zk-loading-art")', 'Loader dismisses after data arrives');
    for (const width of [1280, 390]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 500 });
      await run('window.scrollTo(0, 440)');
      await waitFor('window.scrollY === 440', 'Fixture starts scrolled');
      await tab('Overview');
      await waitFor('!!document.querySelector(".zk-org-profile-page")', 'Overview after query-only navigation');
      assert.equal(await run('window.scrollY'), 440, 'Query-only navigation preserves scroll at width ' + width);
      await tab('Dashboard');
      await waitFor('!!document.querySelector(".zk-org-command-page")', 'Back to Organization Dashboard');
      assert.equal(await run('window.scrollY'), 440);
    }
    await run('mock.holdPersonal = true');
    await tab('Personal');
    await waitFor('!!mock.releasePersonal && document.body.innerText.includes("Opening Personal Vault") && window.scrollY === 0', 'Personal Vault keeps the loader until its data is ready');
    await run('mock.releasePersonal()');
    await waitFor('!!document.querySelector(".zk-overview") && !document.querySelector(".zk-loading-art")', 'Personal Vault reveals prepared content');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await run('mock.holdAdmin = true; document.querySelector(".zk-w-sidebar .zk-w-workspace-button").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }))');
    await waitFor('!!document.querySelector("[role=menuitem]")', 'Workspace picker opens');
    await run('Array.from(document.querySelectorAll("[role=menuitem]")).find(a => a.textContent.trim() === "Organization").click()');
    await waitFor('!!document.querySelector(".zk-org-profile-page") || !!document.querySelector(".zk-org-command-page")', 'Return to Organization');
    await tab('Admin');
    await waitFor('!!mock.failAdmin && document.body.innerText.includes("Opening Admin Console")', 'Admin shows real data loading');
    await run('mock.holdAdmin = false; mock.failAdmin()');
    await waitFor('document.body.innerText.includes("Couldn’t load Admin Console") && !document.querySelector(".zk-loading-art")', 'Admin shows recovery after a failed request');
    await run('Array.from(document.querySelectorAll("button")).find(b => b.textContent.trim() === "Try again").click()');
    await waitFor('!document.querySelector(".zk-loading-art") && !document.body.innerText.includes("Couldn’t load Admin Console")', 'Admin retry dismisses the loader');
    console.log('PASS desktop and mobile query scroll, Organization/Personal/Admin loaders, and failed-request recovery');

    await open();
    await selected('alpha');
    await run('mock.serverCooldown()');
    await waitFor('document.querySelector("#countdown-fixture button")?.disabled && !!document.querySelector("#countdown-fixture [role=timer]")', 'Server cooldown disables the control and shows a countdown');
    for (let i = 0; i < 5; i++) await run('mock.localFail()');
    assert.ok(await run('mock.localDeadline() > Date.now()'));
    await open('multiple');
    await waitFor('document.querySelector("#countdown-fixture button")?.disabled && mock.localDeadline() > Date.now()', 'Both cooldowns survive a reload');
    console.log('PASS server countdown and local vault cooldown persist after browser reload');

    // Real Dashboard components and parsers, with synthetic records only.
    await open('design');
    await waitFor('!!document.querySelector(".zk-od-members .zk-od-donut")', 'Dashboard data ready');
    const count = () => run('Number(document.querySelector(".zk-od-activity-total strong").textContent)');
    assert.equal(await count(), 20);
    await run('Array.from(document.querySelectorAll(".zk-od-range button")).find(b => b.textContent === "30 days").click()');
    await waitFor('document.querySelector(".zk-od-activity-total strong")?.textContent === "28"', 'Range updates real sample counts');
    const chooseActivityView = view => run(`[...document.querySelectorAll('[aria-label="Activity chart view"] button')].find(b => b.textContent === ${JSON.stringify(view)}).click()`);
    await chooseActivityView('Calendar');
    await waitFor('document.querySelectorAll(".zk-od-calendar-grid button").length === new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate()', 'Calendar shows the full month');
    await waitFor('!document.querySelector(".zk-od-calendar-grid[aria-busy=true]")', 'Calendar retrieves the selected month');
    await run('document.querySelector(".zk-od-calendar-grid [data-level=\\"4\\"]").click()');
    assert.match(await run('document.querySelector(".zk-od-calendar-readout strong").textContent'), /^[1-9][0-9]* events?$/);
    assert.ok(await run('!document.querySelector("[aria-label=\\"Activity time range\\"]")'), 'Bar date ranges stay out of the calendar');
    await chooseActivityView('Bars');
    assert.equal(await run('document.querySelector(".zk-od-donut").getAttribute("aria-label")'), 'Active: 6, Pending: 1, Suspended: 1, Removed: 0');
    const setInput = (selector, value) => run(`{ const input = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })); }`);
    const changeSelect = (selector, value) => run(`{ const select = document.querySelector(${JSON.stringify(selector)}); select.value = ${JSON.stringify(value)}; select.dispatchEvent(new Event('change', { bubbles: true })); }`);
    await setInput('[aria-label="Find a shared vault"]', 'Finance');
    await waitFor('document.querySelectorAll(".zk-od-table-scroll tbody tr").length === 1', 'Vault search filters');
    assert.ok(await run('document.querySelector(".zk-od-table-scroll tbody").innerText.includes("Finance")'));
    await setInput('[aria-label="Find a shared vault"]', 'No matching fixture');
    await waitFor('document.body.innerText.includes("No matching vaults")', 'Filtered empty state');
    await setInput('[aria-label="Find a shared vault"]', '');
    await changeSelect('[aria-label="Vault status"]', 'archived');
    await waitFor('document.querySelectorAll(".zk-od-table-scroll tbody tr").length === 1', 'Archived filter');
    assert.ok(await run('document.querySelector(".zk-od-table-scroll tbody").innerText.includes("Archive")'));
    await changeSelect('[aria-label="Vault status"]', 'all');
    await waitFor('document.querySelectorAll(".zk-od-table-scroll tbody tr").length === 5', 'Vault pagination');
    await run('Array.from(document.querySelectorAll(".zk-od-pagination button")).find(b => b.textContent === "Next").click()');
    await waitFor('document.querySelectorAll(".zk-od-table-scroll tbody tr").length === 2', 'Next vault page');
    await run('document.querySelector(".zk-od-table-scroll thead button").click()');
    await waitFor('document.querySelector("th[aria-sort]")?.getAttribute("aria-sort") === "descending"', 'Sort direction changes');

    const refreshData = () => run(`document.querySelector('[aria-label="Refresh dashboard data"]').click()`);
    await run('mock.failure = "/policies"');
    await refreshData();
    await waitFor(`!!document.querySelector('.zk-od-error') && !document.querySelector('[aria-label="Refresh dashboard data"]').disabled`, 'Partial data error');
    assert.equal(await run('document.querySelector(".zk-org-score").hasAttribute("aria-valuenow")'), false, 'No fake score when a request fails');
    assert.equal(await count(), 28, 'Available activity is retained');
    await run('mock.failure = null; mock.malformedPolicies = true');
    await refreshData();
    await waitFor(`!document.querySelector('[aria-label="Refresh dashboard data"]').disabled`, 'Malformed policy fetch settles');
    assert.equal(await run('document.querySelector(".zk-org-score").hasAttribute("aria-valuenow")'), false, 'Malformed policy cannot become a default score');
    await run('mock.malformedPolicies = false; mock.failure = "/members"; mock.failureStatus = 403');
    await refreshData();
    await waitFor('document.querySelector(".zk-od-members").innerText.includes("Limited to authorized roles")', 'Membership permission state');
    await run('mock.failure = null; mock.hold.alpha = true');
    await refreshData();
    await waitFor('!!mock.releaseActivity && !!document.querySelector(".zk-od-activity .zk-od-skeleton")', 'Real pending request shows skeleton');
    await run('mock.hold.alpha = false; mock.releaseActivity()');
    await waitFor('!!document.querySelector(".zk-od-activity-total") && !!document.querySelector(".zk-org-score[aria-valuenow]")', 'Retry restores verified metrics');
    await run('mock.emptyActivity = true');
    await refreshData();
    await waitFor('document.body.innerText.includes("Your workspace journal starts here")', 'Genuine empty activity');
    await run('mock.emptyActivity = false');
    await refreshData();
    await waitFor('!!document.querySelector(".zk-od-activity-total")', 'Restore activity for visual checks');
    const seriesResult = await run(`(() => { const now = new Date(2026, 10, 26, 12); const today = new Date(2026, 10, 26, 1).toISOString(); return mock.series([{id:'a',createdAt:today},{id:'a',createdAt:today},{id:'b',createdAt:'invalid'},{id:'c',createdAt:new Date(2026,10,27).toISOString()},{id:'d',createdAt:new Date(2026,10,19).toISOString()}],7,now).map(d=>d.count); })()`);
    assert.deepEqual(seriesResult, [0,0,0,0,0,0,1], 'Local dates, duplicates, invalid/future dates and range boundary');
    console.log('PASS Dashboard filters, search, sorting, pagination, partial/error/restricted/loading/empty states and date aggregation');

    const assets = path.join(root, 'dist/assets');
    const baseCss = fs.readFileSync(path.join(assets, fs.readdirSync(assets).find(name => /^index-.*\.css$/.test(name))), 'utf8');
    const designCss = baseCss + ['design-tokens', 'workspace', 'product-pictograms', 'organization-workspace', 'organization-overview', 'organization-home', 'organization-dashboard', 'organization-profile', 'organization-access', 'organization-section-headers', 'readability', 'workspace-heading-controls'].map(name => fs.readFileSync(path.join(root, 'src/styles', name + '.css'), 'utf8')).join('\n') + '#workspace-content > nav, #countdown-fixture, #workspace-content > div[aria-hidden=true]{display:none}';
    await run(`{const style=document.createElement('style');style.textContent=${JSON.stringify(designCss)};document.head.append(style);}`);
    const verifySearchFocus = async (selector) => {
      const styles = await run(`(() => {
        const input = document.querySelector(${JSON.stringify(selector)});
        input.focus({ preventScroll: true });
        const field = getComputedStyle(input);
        const wrapper = getComputedStyle(input.parentElement);
        const styles = {
          focused: document.activeElement === input,
          fieldOutline: field.outlineStyle,
          fieldShadow: field.boxShadow,
          fieldBorder: field.borderTopWidth,
          fieldBackground: field.backgroundColor,
          wrapperOutline: wrapper.outlineStyle,
          wrapperOutlineWidth: wrapper.outlineWidth
        };
        input.blur();
        return styles;
      })()`);
      assert.deepEqual(styles, {
        focused: true, fieldOutline: 'none', fieldShadow: 'none', fieldBorder: '0px',
        fieldBackground: 'rgba(0, 0, 0, 0)', wrapperOutline: 'solid', wrapperOutlineWidth: '2px'
      }, selector + ' has one focus ring around the whole search field');
    };
    await verifySearchFocus('.zk-od-table-tools label input');
    await run('Array.from(document.querySelectorAll(".zk-od-range button")).find(b=>b.textContent === "7 days").click()');
    for (const [width, height] of [[1440,1000], [390,844]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
      await send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
      await run('window.scrollTo(0,0)');
      await delay(200);
      console.log('Viewport ' + width, await run('({inner:innerWidth,client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,scale:visualViewport.scale,body:document.body.getBoundingClientRect().width})'));
      if (await run(`document.documentElement.scrollWidth > ${width + 1}`)) console.log('Overflow elements', await run(`Array.from(document.querySelectorAll('body *')).filter(e=>{const r=e.getBoundingClientRect();return r.width && (r.right>${width + 1} || r.left<0)}).map(e=>({tag:e.tagName,cls:e.className?.baseVal ?? e.className,right:e.getBoundingClientRect().right,width:e.getBoundingClientRect().width,text:e.textContent.slice(0,70)})).slice(0,25)`));
      assert.ok(await run(`document.documentElement.scrollWidth <= ${width + 1} && innerWidth === ${width}`), 'No page overflow or viewport shrink at ' + width);
      assert.ok(await run('document.querySelector(".zk-od-chart .recharts-surface").getBoundingClientRect().width > 100'), 'Responsive chart rendered');
      if (width === 1440) {
        const bar = await run('(()=>{const r=document.querySelector(".zk-od-chart .recharts-bar-rectangle path").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...bar });
        await waitFor('document.querySelector(".zk-od-chart .recharts-tooltip-wrapper")?.innerText.includes("Events in sample")', 'Chart tooltip uses actual count');
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
      }
      const image = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(output, 'dashboard-' + width + '.png'), Buffer.from(image.data, 'base64'));
      await run('document.querySelector(".zk-od-vaults").scrollIntoView({block:"start"})');
      const details = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(output, 'directory-' + width + '.png'), Buffer.from(details.data, 'base64'));
      await run('window.scrollTo(0,document.querySelector(".zk-od-priorities").getBoundingClientRect().top + scrollY - 85)');
      const membership = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(output, 'membership-' + width + '.png'), Buffer.from(membership.data, 'base64'));
    }
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    assert.equal(await run('getComputedStyle(document.querySelector(".zk-od-range button")).transitionDuration'), '0s');
    await send('Page.bringToFront');
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await run('document.querySelector(".zk-od-range button").focus({preventScroll:true})');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    assert.ok(await run('document.activeElement.matches(".zk-od-range button") && getComputedStyle(document.activeElement).outlineStyle !== "none"'), 'Keyboard focus visible');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await waitFor('document.querySelector(".zk-od-range button[aria-pressed=true]").textContent === "30 days"', 'Keyboard activates range');
    await run('document.querySelector(".zk-od-chart-data summary").click()');
    assert.equal(await run('document.querySelectorAll(".zk-od-counts-scroll tbody tr").length'), 30, 'Accessible table exposes every day');
    await run('document.querySelector(".zk-od-chart-data summary").click()');
    await chooseActivityView('Calendar');
    for (const [width, height] of [[1440,1000], [390,844]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width === 390 });
      await run('window.scrollTo(0,document.querySelector(".zk-od-activity").getBoundingClientRect().top + scrollY - 85)');
      await delay(100);
      assert.ok(await run(`document.documentElement.scrollWidth <= ${width + 1}`), 'Activity calendar fits viewport');
      const calendar = await send('Page.captureScreenshot', { format:'png', captureBeyondViewport:false });
      fs.writeFileSync(path.join(output, 'activity-calendar-' + width + '.png'), Buffer.from(calendar.data, 'base64'));
    }
    await chooseActivityView('Bars');
    await run('mock.requests = []; document.querySelector(\'[aria-label="Open Finance"]\').click()');
    await waitFor('mock.requests.some(path => path.includes("/vaults/vault-1/"))', 'Vault action opens the selected vault');
    console.log('PASS Dashboard desktop/mobile rendering, keyboard filters, visible focus and reduced motion');

    await tab('Overview');
    await waitFor('!!document.querySelector(".zk-ov-team-detail h3")', 'Redesigned Overview opens');
    const refreshOverview = () => run(`document.querySelector('[aria-label="Refresh overview data"]').click()`);
    const chooseTeam = name => run(`Array.from(document.querySelectorAll('.zk-ov-team-list button')).find(button => button.querySelector('strong').textContent === ${JSON.stringify(name)}).click()`);
    assert.equal(await run('document.querySelector(".zk-ov-team-detail h3").textContent'), 'Engineering');
    assert.equal(await run('document.querySelector(".zk-ov-member-track").getAttribute("aria-valuenow")'), '2');
    assert.equal(await run('document.querySelector(".zk-ov-member-track").getAttribute("aria-valuemax")'), '3');
    await setInput('[aria-label="Find a team"]', 'payments');
    await waitFor('document.querySelectorAll(".zk-ov-team-list button").length === 1 && document.querySelector(".zk-ov-team-detail h3")?.textContent === "Finance"', 'Team search includes descriptions');
    await setInput('[aria-label="Find a team"]', 'nothing matches');
    await waitFor('document.body.innerText.includes("No matching teams")', 'Team search empty state');
    assert.equal(await run('!!document.querySelector(".zk-ov-member-list")'), false, 'Old team details hidden after filtering');
    await setInput('[aria-label="Find a team"]', '');
    await changeSelect('[aria-label="Team membership filter"]', 'empty');
    await waitFor('document.querySelector(".zk-ov-team-detail h3")?.textContent === "Research"', 'Empty teams filter');
    assert.ok(await run('document.body.innerText.includes("No members in this team yet.")'));
    assert.equal(await run('!!document.querySelector(".zk-ov-member-track")'), false, 'No zero-denominator meter');
    await changeSelect('[aria-label="Team membership filter"]', 'all');
    await chooseTeam('Finance');
    await run('Array.from(document.querySelectorAll(".zk-ov-team-detail button")).find(b=>b.textContent.includes("Open team")).click()');
    await waitFor('document.querySelector(".zk-access-group-list button[aria-pressed=true]")?.textContent.includes("Finance")', 'Open team preserves selected group');
    await tab('Overview');
    await waitFor('!!document.querySelector(".zk-ov-team-detail h3")', 'Back to Overview');

    await run('mock.holdGroups = true');
    await refreshOverview();
    await waitFor('!!mock.releaseGroups && !!document.querySelector(".zk-ov-skeleton")', 'Pending team request has loading state');
    await run('mock.holdGroups = false; mock.releaseGroups()');
    await waitFor('!!document.querySelector(".zk-ov-team-list")', 'Team loading resolves');
    await run('mock.failure = "/groups"; mock.failureStatus = 500');
    await refreshOverview();
    await waitFor('document.body.innerText.includes("Teams couldn’t be loaded")', 'Team error shows retry');
    assert.ok(await run('document.querySelector(".zk-ov-identity").innerText.includes("Alpha Workspace")'), 'Profile survives partial error');
    assert.equal(await run('!!document.querySelector(".zk-ov-member-list")'), false, 'Failed group fetch cannot expose stale members');
    await run('mock.failureStatus = 403');
    await refreshOverview();
    await waitFor('document.body.innerText.includes("Team directory is restricted")', 'Team permission state');
    await run('mock.failure = null; mock.malformedGroups = true');
    await refreshOverview();
    await waitFor('document.body.innerText.includes("Teams couldn’t be loaded")', 'Malformed response cannot look empty');
    await run('mock.malformedGroups = false; mock.emptyGroups = true');
    await refreshOverview();
    await waitFor('document.body.innerText.includes("Your first team starts here")', 'Empty team directory');
    await run('mock.emptyGroups = false; mock.failure = "/policies"; mock.failureStatus = 500');
    await refreshOverview();
    await waitFor('document.querySelector(".zk-ov-foundations").innerText.includes("Unable to load")', 'Policy readiness is not fabricated');
    assert.equal(await run('Array.from(document.querySelectorAll(".zk-ov-foundations li")).find(li=>li.textContent.includes("Security policy loaded")).querySelector("small").textContent'), 'Unable to load');
    await run('mock.failure = null');
    await refreshOverview();
    await waitFor(`!document.querySelector('[aria-label="Refresh overview data"]').disabled && !!document.querySelector('.zk-ov-team-list')`, 'Overview recovered');

    for (const [width, height] of [[1440,1000], [390,844]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
      await send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
      await chooseTeam('Engineering');
      await run('window.scrollTo(0,0)');
      await delay(100);
      assert.ok(await run(`innerWidth === ${width} && document.documentElement.scrollWidth <= ${width + 1}`), 'Overview native viewport fit ' + width);
      let shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(output, 'overview-' + width + '.png'), Buffer.from(shot.data, 'base64'));
      await chooseTeam('Operations and international customer experience');
      await waitFor('document.querySelector(".zk-ov-team-detail").innerText.includes("a-very-long-member-email")', 'Long team details shown');
      assert.ok(await run(`document.documentElement.scrollWidth <= ${width + 1}`), 'Long labels do not overflow ' + width);
      await run('window.scrollTo(0,document.querySelector(".zk-ov-team-detail").getBoundingClientRect().top + scrollY - 85)');
      shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(output, 'overview-team-' + width + '.png'), Buffer.from(shot.data, 'base64'));
      await run('window.scrollTo(0,document.querySelector(".zk-ov-foundations").getBoundingClientRect().top + scrollY - 85)');
      shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(output, 'overview-foundations-' + width + '.png'), Buffer.from(shot.data, 'base64'));
    }
    await run('window.scrollTo(0,600); document.querySelector(".zk-ov-team-list button").focus({preventScroll:true})');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await waitFor('document.querySelector(".zk-ov-team-detail h3").textContent === "Engineering"', 'Keyboard selects team');
    assert.equal(await run('window.scrollY'), 600, 'Selecting a team does not scroll the page');
    assert.ok(await run('getComputedStyle(document.activeElement).outlineStyle !== "none"'), 'Overview focus visible');
    assert.equal(await run('getComputedStyle(document.querySelector(".zk-ov-team-list button")).transitionDuration'), '0s', 'Overview respects reduced motion');
    await run('mock.rows = mock.rows.map(org=>({...org,role:"member"}));');
    await refresh();
    await waitFor('document.querySelector(".zk-ov-facts").textContent.toLowerCase().includes("member")', 'Role update reaches Overview');
    assert.equal(await run('!!document.querySelector(".zk-ov-identity-actions button")'), false, 'Member cannot invite or manage organization');
    assert.equal(await run('!!document.querySelector(".zk-ov-controls nav")'), false, 'Member cannot access admin shortcuts');

    // Access uses real panels and request handlers, with synthetic records only.
    await run('mock.rows = mock.rows.map(org=>({...org,role:"owner"}))');
    await refresh();
    await tab('Members');
    await waitFor('!!document.querySelector("[data-access-panel=members] tbody tr")', 'Members directory opens');
    const accessTab = async name => {
      await run(`Array.from(document.querySelectorAll('.zk-access-nav button')).find(b=>b.textContent.trim().startsWith(${JSON.stringify(name)})).click()`);
      const panelId = { Members:'members', Roles:'roles', Groups:'groups', 'Invite / Revoke':'invite-revoke', Approvals:'approvals', Offboarding:'offboarding' }[name];
      await waitFor(`!!document.querySelector('[data-access-panel="${panelId}"]') && !document.querySelector('.zk-access-state[aria-busy=true]')`, 'Access tab ready: ' + name);
    };
    const accessButton = label => run(`Array.from(document.querySelectorAll('.zk-access button')).find(b=>b.textContent.trim() === ${JSON.stringify(label)}).click()`);
    await setInput('[aria-label="Search members"]','member6');
    await waitFor('document.querySelectorAll("[data-access-panel=members] tbody tr").length === 1', 'Member search narrows rows');
    await accessButton('Active');
    await waitFor('document.body.innerText.includes("No members in this view")', 'Combined member filters empty state');
    await accessButton('Clear filters');
    await changeSelect('[aria-label="Sort members"]','name');
    await waitFor('document.querySelectorAll("[data-access-panel=members] tbody tr").length === 8', 'Clear filters restores members');
    await run('Array.from(document.querySelectorAll("[data-access-panel=members] tbody button")).find(b=>b.getAttribute("aria-label")==="Manage access for member2@example.test").click()');
    await waitFor('document.querySelector("#access-member-management select").value === "member-2"', 'Directory action selects the member to manage');
    assert.equal(await run('document.activeElement.id'), 'access-member-management', 'Intentional jump places keyboard focus at membership controls');
    await accessTab('Roles');
    await waitFor('!!document.querySelector(".zk-access-role-picker button")', 'Role catalog fetched');
    await run('Array.from(document.querySelectorAll(".zk-access-role-picker button")).find(b=>b.textContent.startsWith("Member")).click()');
    await waitFor('document.querySelector(".zk-access-role-detail h3")?.textContent === "Member"', 'Selected role updates capability detail');
    assert.ok(await run('document.querySelectorAll("#access-role-matrix tbody tr").length > 0'));
    assert.ok(await run('document.querySelector("#access-role-matrix table").getBoundingClientRect().height > 0'), 'Full role comparison is expanded');
    assert.ok(await run('document.querySelector("#access-role-assignment").getBoundingClientRect().top < document.querySelector("#access-role-guide").getBoundingClientRect().top'), 'Role assignment appears before reference content');
    await changeSelect('[data-access-panel=roles] .zk-access-fields select','member-2');
    await changeSelect('[data-access-panel=roles] .zk-access-fields label:last-child select','manager');
    await waitFor('document.querySelector(".zk-access-compare").textContent.includes("Manager")', 'Current/proposed role comparison updates');
    await accessButton('Update member role');
    await waitFor('mock.mutations?.some(m=>m.route.endsWith("/members/member-2/role") && JSON.parse(m.data).role === "manager")', 'Role assignment uses existing request handler');
    await accessTab('Groups');
    assert.ok(await run('document.querySelector("#access-create-group input").getBoundingClientRect().height > 0'), 'Create group form requires no expansion');
    await setInput('[aria-label="Search groups"]','Finance');
    await waitFor('document.querySelectorAll(".zk-access-group-list button").length === 1', 'Group search');
    await run('document.querySelector(".zk-access-group-list button").click()');
    await waitFor('document.querySelector(".zk-access-group-layout > section:last-child h3").textContent === "Finance"', 'Group editor selection');
    await setInput('[aria-label="Search groups"]','');
    await accessTab('Invite / Revoke');
    await waitFor('!!document.querySelector("[data-access-panel=invite-revoke]")', 'Invite composer');
    await setInput('[data-access-panel=invite-revoke] input[type=email]','designer@example.test');
    await run('document.querySelector(".zk-access-checks input").click()');
    await waitFor('document.querySelector(".zk-access-receipt").textContent.includes("designer@example.test")', 'Invite receipt follows draft');
    assert.ok(await run('document.querySelector(".zk-access-vault-scope select").getBoundingClientRect().height > 0'), 'Vault permission controls are visible');
    await changeSelect('[data-access-panel=invite-revoke] .zk-access-vault-scope select','vault-0');
    await accessButton('Add or replace vault scope');
    await waitFor('document.querySelector(".zk-access-receipt").textContent.includes("Vault scopes added1")', 'Added scope appears in receipt');
    await waitFor('document.querySelector("#access-incoming-invites").textContent.includes("Partner workspace")', 'Incoming inbox');
    await waitFor('document.querySelector("#access-grant-queue").textContent.includes("Issue grant")', 'Grant queue accessible');
    await waitFor('document.querySelector("#access-sent-invites").textContent.includes("new-teammate@example.test")', 'Sent inbox');
    assert.ok(await run('["access-sent-invites","access-incoming-invites","access-grant-queue"].every(id=>document.getElementById(id).getBoundingClientRect().height > 0)'), 'All invitation and grant sections rendered together');
    await accessTab('Approvals');
    await waitFor('document.querySelectorAll(".zk-access-request").length === 3', 'Approval queue loaded');
    assert.ok(await run(`document.querySelector('.zk-access-request').textContent.includes('Approve request') && document.querySelector('.zk-access-request').textContent.includes('Deny request') && !document.querySelector('.zk-access-request').textContent.includes('Issue grant')`), 'Pending request exposes eligible review actions');
    await accessButton('Ready');
    await waitFor('document.querySelectorAll(".zk-access-request").length === 1', 'Approval status filter');
    assert.equal(await run('document.querySelector(".zk-access-request h3").textContent'),'member3@example.test');
    assert.ok(await run(`document.querySelector('.zk-access-request').textContent.includes('No eligible grant to issue')`), 'Ready request without a grant explains the missing action');
    await accessButton('All requests');
    await waitFor('document.querySelectorAll(".zk-access-matrix-row").length === 4', 'Risk rules are expanded');
    assert.ok(await run('document.querySelector(".zk-access-matrix-row input").getBoundingClientRect().height > 0'), 'Policy editing is visible');
    assert.ok(await run('document.querySelector(".zk-access-decision-history li").getBoundingClientRect().height > 0'), 'Decision history is visible');
    await run('document.querySelector(".zk-access-matrix-row input[type=checkbox]").click()');
    assert.equal(await run('document.querySelector(".zk-access-matrix-row input[type=checkbox]").checked'),false, 'Reviewer selection editable');
    await accessTab('Offboarding');
    await waitFor('!!document.querySelector("[data-access-panel=offboarding] tbody tr")','Offboarding candidates');
    await run('Array.from(document.querySelectorAll("[data-access-panel=offboarding] tbody button")).find(b=>b.getAttribute("aria-label")==="Review access for member2@example.test").click()');
    await waitFor('document.querySelector(".zk-access-confirm input")?.disabled === false','Offboard member selected');
    assert.equal(await run('Array.from(document.querySelectorAll(".zk-access button")).find(b=>b.textContent==="Offboard member").disabled'),true);
    await run('document.querySelector(".zk-access-confirm input").click()');
    await waitFor('Array.from(document.querySelectorAll(".zk-access button")).find(b=>b.textContent==="Offboard member").disabled === false','Confirmation gates offboarding');
    await run('Array.from(document.querySelectorAll("[data-access-panel=offboarding] tbody button")).find(b=>b.getAttribute("aria-label")==="Review access for member3@example.test").click()');
    await waitFor('document.querySelector(".zk-access-confirm input").checked === false','Changing target clears confirmation');

    for (const [name,,refreshLabel,endpoint] of [
      ['Members','members','Refresh','/members'],
      ['Roles','roles','Refresh roles','/roles/matrix'],
      ['Groups','groups','Refresh groups','/groups'],
      ['Approvals','approvals','Refresh queue','/approvals/queue'],
    ]) {
      await accessTab(name);
      await run(`mock.failure = ${JSON.stringify(endpoint)}; mock.failureStatus = 500`);
      await accessButton(refreshLabel);
      await waitFor('!!document.querySelector(".zk-access-state") && document.querySelector(".zk-access-state").textContent.includes("couldn’t")',name+' error is not empty');
      await run('mock.failureStatus = 403');
      await accessButton('Try again');
      await waitFor('document.querySelector(".zk-access-state").textContent.includes("restricted")',name+' permission state');
      await run('mock.failure = null; mock.failureStatus = 500');
      await accessButton(refreshLabel);
      await waitFor('!document.querySelector(".zk-access-state")',name+' recovery');
    }
    await accessTab('Groups');
    await run('mock.holdGroups = true; mock.releaseGroups = null');
    await accessButton('Refresh groups');
    await waitFor('!!mock.releaseGroups && !!document.querySelector(".zk-access-state[aria-busy=true]")', 'Access loading follows the group request');
    assert.equal(await run('!!document.querySelector(".zk-access-group-list")'),false,'Old groups are not actionable while refreshing');
    await run('mock.holdGroups = false; mock.releaseGroups()');
    await waitFor('!!document.querySelector(".zk-access-group-list") && !document.querySelector(".zk-access-state")','Access loading resolves with data');
    await accessTab('Invite / Revoke');
    await run('mock.failure="/invites"');
    await accessButton('Refresh sent');
    await waitFor('document.querySelector(".zk-access-state")?.textContent.includes("couldn’t")','Invite inbox failure');
    assert.ok(await run('!!document.querySelector(".zk-access-receipt")'),'Invite draft survives partial inbox failure');
    assert.ok(await run('document.querySelector("#access-incoming-invites").textContent.includes("Partner workspace")'), 'Incoming invitations remain visible when sent invitations fail');
    assert.ok(await run('document.querySelector("#access-grant-queue").textContent.includes("Issue grant")'), 'Grant queue remains available during partial failure');
    await run('mock.failure=null; mock.emptyInvites=true');
    await accessButton('Try again');
    await waitFor('document.body.innerText.includes("No pending sent invitations")','True empty sent inbox');
    await run('mock.emptyInvites=false');
    await accessButton('Refresh sent');
    await waitFor('document.body.innerText.includes("new-teammate@example.test")','Sent inbox retry');

    await accessTab('Approvals');
    await run('mock.readOnlyApprovals=true');
    await accessButton('Refresh queue');
    await waitFor(`document.querySelector('.zk-access-request')?.textContent.includes('No active vault grant')`, 'Read-only request shows a human-readable reason');
    for (const width of [1440,1024,390]) {
      await send('Emulation.setDeviceMetricsOverride',{width,height:width===390?844:1000,deviceScaleFactor:1,mobile:width===390});
      for (const [name,id] of [['Members','members'],['Roles','roles'],['Groups','groups'],['Invite / Revoke','invite-revoke'],['Approvals','approvals'],['Offboarding','offboarding']]) {
        await accessTab(name);
        await waitFor(`!!document.querySelector('[data-access-panel="${id}"]')`,'Correct access section');
        if (['members', 'groups', 'approvals', 'offboarding'].includes(id)) {
          await verifySearchFocus('.zk-access-search input');
        }
        await run('window.scrollTo(0,0)');
        await delay(120);
        assert.ok(await run(`innerWidth === ${width} && document.documentElement.scrollWidth <= ${width + 1}`), id+' no horizontal page overflow '+width);
        assert.ok(await run(`!!document.querySelector('.zk-org-page-intro .zk-org-page-title > span') && !document.querySelector('.zk-org-page-intro svg, .zk-access-task-links, [aria-label="On this page"]')`), 'Icon-free header and no extra shortcut strip');
        assert.ok(await run('(() => {const nav = document.querySelector(".zk-access-nav nav"); const tabs = [...nav.querySelectorAll("button")]; const active = nav.querySelector("[aria-current]"); const row = nav.getBoundingClientRect(); const item = active.getBoundingClientRect(); return tabs.length === 6 && tabs.every(tab => tab.offsetTop === active.offsetTop) && item.left >= row.left - 1 && item.right <= row.right + 1;})()'), 'Access tabs stay in one row with the active tab visible');
        if (width >= 1024) assert.ok(await run('(() => { const row = document.querySelector(".zk-access-nav nav"); return row.scrollWidth <= row.clientWidth + 1; })()'), 'All Access tabs fit at desktop and tablet widths');
        assert.ok(await run('Array.from(document.querySelectorAll(".zk-access input:not([type=password]), .zk-access select")).every(el=>!el.closest("details:not([open])"))'), 'Important fields are not in collapsed sections: '+id);
        if (width < 1181 && ['members','offboarding'].includes(id)) {
          assert.ok(await run('Array.from(document.querySelectorAll(".zk-access-record-table tbody button")).every(el=>{const r=el.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth})'), 'Member actions fit without sideways scrolling: '+id);
        }
        const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
        fs.writeFileSync(path.join(output,'access-'+id+'-'+width+'.png'),Buffer.from(shot.data,'base64'));
        await run('window.scrollTo(0,document.querySelector(".zk-access-card")?.getBoundingClientRect().top + scrollY - 85 || 0)');
        await delay(80);
        const detail=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
        fs.writeFileSync(path.join(output,'access-'+id+'-detail-'+width+'.png'),Buffer.from(detail.data,'base64'));
        if (id === 'offboarding') {
          await run('document.querySelector(".zk-access-search input").focus({preventScroll:true})');
          const focused=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
          fs.writeFileSync(path.join(output,'access-search-focus-'+width+'.png'),Buffer.from(focused.data,'base64'));
          await run('document.activeElement.blur()');
        }
        const lowerTarget = { roles:'.zk-access-two', groups:'[aria-label="Selected group editor"]', 'invite-revoke':'[aria-label="Invitation activity"]', approvals:'.zk-access-request', offboarding:'.zk-access-offboard-layout' }[id];
        if (lowerTarget) {
          await run(`window.scrollTo(0,document.querySelector(${JSON.stringify(lowerTarget)}).getBoundingClientRect().top + scrollY - 85)`);
          await delay(80);
          const lower=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
          fs.writeFileSync(path.join(output,'access-'+id+'-workflow-'+width+'.png'),Buffer.from(lower.data,'base64'));
        }
        if (id === 'approvals') {
          assert.ok(await run(`(() => {
            const card = document.querySelector('.zk-access-request');
            const footer = card.querySelector('footer');
            return !card.querySelector('button') && card.textContent.includes('You can’t decide this request.') &&
              card.getBoundingClientRect().height < ${width === 390 ? 390 : 260} &&
              card.getBoundingClientRect().bottom - footer.getBoundingClientRect().bottom < 25;
          })()`), 'Read-only request ends close to its last line at ' + width);
          await run('window.scrollTo(0,document.querySelector("#access-approval-policy").getBoundingClientRect().top + scrollY - 85)');
          await delay(80);
          const matrix=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
          fs.writeFileSync(path.join(output,'access-approval-matrix-'+width+'.png'),Buffer.from(matrix.data,'base64'));
        }
      }
    }
    await accessTab('Members');
    await run('window.scrollTo(0,500); document.querySelector(".zk-access-filters button").focus({preventScroll:true})');
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\\r',unmodifiedText:'\\r'});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
    assert.ok(await run('getComputedStyle(document.activeElement).outlineStyle !== "none"'),'Access keyboard focus visible');
    assert.equal(await run('window.scrollY'),500,'Member filter preserves scroll');
    assert.equal(await run('getComputedStyle(document.querySelector(".zk-access-statusbar span")).transitionDuration'),'0s','Access respects reduced motion');
    console.log('PASS all six Access panels: search/filter/sort, role assignment handler, group selection, invite scope draft, inboxes, approval rules, offboarding guards, errors/retries/restrictions and desktop/mobile layouts');

    assert.equal(uncaught.length, 0, uncaught.join('\n'));
    console.log('PASS Overview team search/filter/selection, direct group navigation, loading/error/empty/permission/partial states, verified foundations, mobile/desktop, keyboard and scroll preservation');
    // A contact sheet uses the exact SVGs rendered by the Access navigation.
    // It is an isolated review artifact, never a product route or mock statistic.
    await send('Emulation.setDeviceMetricsOverride',{width:1200,height:900,deviceScaleFactor:1,mobile:false});
    await run(`{
      const items = [['members','Members','An open member directory'],['roles','Roles','A key for each responsibility'],['groups','Groups','Connected team spaces'],['invites','Invitations','A welcome arriving in the inbox'],['approvals','Approvals','A considered stamp of approval'],['offboarding','Offboarding','Close access and retire the badge']];
      const proof = document.createElement('div'); proof.className = 'access-art-proof';
      proof.innerHTML = '<style>.access-art-proof{position:fixed;inset:0;z-index:999999;background:#f1f5fa;padding:44px 54px;color:#243c54;font-family:system-ui,sans-serif}.access-art-proof h1{font-size:30px;margin:4px 0 8px}.access-art-proof p{color:#5c7288;font-size:14px}.access-art-proof section{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:28px}.access-art-proof article{background:#fff;border:1px solid #d6e1ed;border-radius:18px;padding:20px;text-align:center}.access-art-proof article svg{width:150px!important;height:150px!important;margin:auto}.access-art-proof h2{font-size:18px;margin:10px 0 4px}.access-art-proof article p{font-size:13px;margin:0}</style><p>ZEROKEY / ORGANIZATION ACCESS</p><h1>Illustrated for the way your team works.</h1><p>Six new drawings, each with its own purpose.</p><section>' + items.map(([kind,label,caption]) => '<article>'+document.querySelector('.zk-access-nav [data-access-art="'+kind+'"]').outerHTML+'<h2>'+label+'</h2><p>'+caption+'</p></article>').join('') + '</section>';
      document.body.appendChild(proof);
    }`);
    await delay(80);
    const family=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    fs.writeFileSync(path.join(output,'access-illustration-family.png'),Buffer.from(family.data,'base64'));
    console.log('Visual evidence: ' + output);
  } finally {
    ws?.close();
    browser.kill();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
