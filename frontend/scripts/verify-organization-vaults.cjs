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
const output = fs.mkdtempSync(path.join(runtime, 'organization-vaults-'));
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
      data = { organizations: [alpha] };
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
        if (route.endsWith('/approvals/queue')) data = { config:approvalConfig,pending:mock.emptyApprovals ? [] : ['pending','ready','denied'].map((status,i) => ({requestKey:'request-'+i,memberId:'member-'+(i+2),memberEmail:'member'+(i+2)+'@example.test',memberRole:'member',vaultId:'vault-'+i,vaultName:['Engineering','Finance','Operations'][i],riskLevel:'high',status,requiredApprovals:2,approvedCount:i === 1 ? 2 : 1,deniedCount:i === 2 ? 1 : 0,canActorDecide:i !== 2,readyForIssuance:i === 1,reason:'Access needed for the monthly team review.',escalateAt:'2026-12-01T10:00:00Z',approvals:[{actorRole:'admin',decision:'approve',decidedAt:'2026-11-25T10:00:00Z',reason:'Team responsibility confirmed.'}],vaultGovernance:{sensitivity:'high',accessApprovalMode:'approval_required',effectiveApprovalRisk:'high'}})) };
        const date = days => new Date(Date.now() - days * 86400000).toISOString();
        if (route.endsWith('/members')) data = { members: Array.from({ length: 8 }, (_, i) => ({ id: 'member-' + i, email: 'member' + i + '@example.test', role: i < 2 ? 'owner' : 'member', status: i < 6 ? 'active' : i === 6 ? 'pending' : 'suspended', lastActiveAt: date(i === 5 ? 40 : 1) })), stats: { total: 8, active: 6, pending: 1, suspended: 1, removed: 0 } };
        if (route.endsWith('/vaults')) data = { vaults: ['Engineering', 'Finance', 'Operations', 'Design', 'Support', 'Archive', 'Product research and long workspace names for wrapping checks'].map((name, i) => ({ id: 'vault-' + i, nameEncrypted: btoa(JSON.stringify({ name })), status: mock.vaultStatuses?.['vault-' + i] || (i === 5 ? 'archived' : 'active'), updatedAt: date(i), permissions: { canRead: true, canWrite: true, canManage: !mock.vaultReadOnly } })) };
        if (route.endsWith('/activity')) data = { events: Array.from({ length: 28 }, (_, i) => ({ id: 'event-' + i, actionType: ['member.invited', 'vault.created', 'policy.updated', 'access.granted'][i % 4], actor: { memberId: 'owner', email: 'owner@example.test', role: 'owner' }, targetType: 'organization', createdAt: date(i < 20 ? Math.floor(i / 3) : 15) })), nextBefore: date(16) };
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

    if (mock.design) {
      const date = '2026-11-26T09:30:00Z';
      const vid = route.split('/')[5];
      if (route.endsWith('/vaults')) {
        if (mock.holdVaults) await new Promise(resolve => { mock.releaseVaults = resolve; });
        if (mock.emptyVaults) data = { vaults: [] };
        if (request.method === 'post') {
          mock.createdVault = { ...JSON.parse(request.data), id:'new-vault', status:'active', permissions:{canRead:true,canWrite:true,canManage:true}, updatedAt:date };
          data = mock.createdVault;
        } else if (mock.createdVault) data.vaults.unshift(mock.createdVault);
      }
      if (request.method === 'put' && /^[/]api[/]orgs[/]alpha[/]vaults[/]vault-[0-9]+$/.test(route)) {
        const status = JSON.parse(request.data).status;
        const vaultId = route.split('/').at(-1);
        mock.vaultStatuses ||= {};
        mock.vaultStatuses[vaultId] = status;
        data = { id: vaultId, status, updatedAt: date };
      }
      if (route.endsWith('/security/key-hierarchy')) data = { keyHierarchy:{vaultKeys:[{vaultId:'vault-0',keyVersion:3,status:'active',lastRotatedAt:date}]} };
      if (route.endsWith('/governance')) data = {vaultId:vid, profile:{sensitivity:'standard',accessApprovalMode:'inherit',exportStepUpMode:'inherit',deviceApprovalMode:'inherit',notes:''},effective:{sensitivity:'standard',accessApprovalMode:'standard',requireStepUpForExport:true,requireDeviceApproval:false,effectiveApprovalRisk:'low',inheritedFields:['accessApprovalMode','exportStepUpMode'],sourceMap:{accessApprovalMode:'organization_defaults.access_approval_mode'}},updatedAt:date};
      if (route.endsWith('/permissions')) data = {permissions:[{id:'rule-one',subjectType:'member',subjectId:'member-2',canRead:true,canWrite:true,canManage:false,canExport:false,subject:{kind:'member',memberId:'member-2',email:'member2@example.test',role:'member',status:'active'}}]};
      if (route.endsWith('/items')) {
        if (mock.holdItems) await new Promise(resolve => { mock.releaseItems = resolve; });
        data = {items:mock.emptyItems ? [] : ['Team service account','Deployment notes','Billing reference'].map((title,i)=>({id:'item-'+i,vaultId:vid,type:i===1?'secure-note':'login',itemVersion:i+1,updatedAt:date,createdAt:date,deletedAt:i===2&&request.params?.includeDeleted?date:'',ciphertext:btoa(JSON.stringify({title,username:'synthetic-user',password:'synthetic-secret',url:'https://example.test',notes:'Synthetic browser fixture only',totpSeed:'fixture-only'}))}))};
      }
      if (route.endsWith('/versions')) data={versions:[{id:'version-one',versionNumber:1,createdAt:date,ciphertext:btoa(JSON.stringify({title:'Earlier synthetic record',username:'synthetic-user',password:'',url:'',notes:'',totpSeed:''}))}]};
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
  createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={['/dashboard/organization?tab=shared-vaults']}>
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
          contents: `const fixtureCrypto = { canEncryptSharedItems:false, isV3ItemEnvelope:()=>false, decryptPayloadEnvelope: async (ciphertext, fallback) => { try { return JSON.parse(atob(ciphertext)); } catch { return fallback; } } }; export function useOrganizationItemCryptoRuntime() { return fixtureCrypto; } export function encodeBase64Utf8(value) { return btoa(value); }`,
        }));
        build.onLoad({ filter: /^context$/, namespace: 'fixture' }, () => ({
          contents: `const context = { isUnlocked: true, hasVaultCredentials: true, lock() {} }; export function useVaultKey() { return context; }`,
        }));
      },
    }],
  });
  const css = fs.readFileSync(path.join(root, 'dist/assets', fs.readdirSync(path.join(root, 'dist/assets')).find(name => /^index-.*\.css$/.test(name))), 'utf8') + ['design-tokens', 'workspace', 'zerokey-loader', 'organization-workspace', 'organization-section-headers', 'readability', 'workspace-heading-controls', 'organization-vaults'].map(name => fs.readFileSync(path.join(root, 'src/styles', name + '.css'), 'utf8')).join('\n');
  fs.writeFileSync(page, '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}#workspace-content > nav,#countdown-fixture,#workspace-content > div[aria-hidden=true]{display:none}' + css + '</style><div id="root"></div><script>' + built.outputFiles[0].text.replaceAll('</script', '<\\/script') + '</script>');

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
    const refresh = () => run(`document.querySelector('button[aria-label="Refresh organizations"]').click()`);
    const tab = (name) => run(`Array.from(document.querySelectorAll('nav a')).find(a => a.textContent === '${name} test link').click()`);
    const open = (mode) => send('Page.navigate', { url: pathToFileURL(page).href + (mode ? '?mode=' + mode : '') });


    const click = text => run(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === ${JSON.stringify(text)})?.click()`);
    const view = name => run(`Array.from(document.querySelectorAll('.zk-vault-view-nav button')).find(b => b.querySelector('strong').textContent === ${JSON.stringify(name)}).click()`);
    const setInput = (selector,value) => run(`{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));}`);
    const screenshot = async (name,selector) => {
      if(selector) await run(`window.scrollTo({top:Math.max(0,document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().top+scrollY-95),behavior:'instant'})`);
      await delay(80);
      const result=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      fs.writeFileSync(path.join(output,name+'.png'),Buffer.from(result.data,'base64'));
    };
    const verifyDirectoryLayout = async () => {
      assert.ok(await run(`(() => {
        const heading = document.querySelector('.zk-vault-directory h2');
        const range = document.createRange();
        range.selectNodeContents(heading.firstChild);
        const filters = Array.from(document.querySelectorAll('.zk-vault-filters button'));
        const heights = filters.map(button => button.getBoundingClientRect().height);
        return range.getClientRects().length === 1 && heading.scrollWidth <= heading.clientWidth + 1 &&
          heights.every(height => height === heights[0]) && filters.every(button => {
            range.selectNodeContents(button);
            return range.getClientRects().length === 1 && button.scrollWidth <= button.clientWidth + 1;
          });
      })()`), 'Directory heading, count and all status labels fit without wrapping');
    };
    const overflow = () => run(`document.documentElement.scrollWidth > innerWidth + 1`);
    const injectState = async (state,selector) => {
      await run(`mock.failure=${JSON.stringify(state)};document.querySelector(${JSON.stringify(selector)}).click()`);
    };
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await open('design');
    await waitFor(`document.querySelectorAll('.zk-vault-directory-row').length === 7`, 'Vault directory loads real parser results');
    await waitFor(`document.querySelector('.zk-vault-selected-header h2')?.textContent === 'Engineering'`, 'Initial selected vault');
    await screenshot('vaults-desktop','.zk-vault-section-nav');
    assert.equal(await overflow(),false,'Desktop has no page overflow');
    await verifyDirectoryLayout();
    await send('Emulation.setDeviceMetricsOverride',{width:1024,height:900,deviceScaleFactor:1,mobile:false});
    await verifyDirectoryLayout();
    await screenshot('vaults-1024','.zk-vault-directory');
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await click('Archive vault');
    await waitFor(`document.querySelector('[role="alertdialog"]')?.textContent.includes('Archive Engineering?')`, 'Archive confirmation names selected vault');
    await screenshot('vault-archive-confirmation');
    await click('Cancel');
    await waitFor(`!document.querySelector('[role="alertdialog"]')`, 'Archive confirmation can be cancelled');
    assert.equal(await run(`(mock.mutations || []).filter(request => request.method === 'put').length`), 0, 'Cancel makes no update');
    const confirmArchive = () => run(`Array.from(document.querySelectorAll('[role="alertdialog"] button')).find(button => button.textContent.trim() === 'Archive vault').click()`);
    await click('Archive vault');
    await waitFor(`!!document.querySelector('[role="alertdialog"]')`, 'Archive confirmation reopens');
    await run(`mock.failure='/vault-0'`);
    await confirmArchive();
    await waitFor(`(mock.mutations || []).some(request => request.method === 'put') && !document.querySelector('[role="alertdialog"] button:last-child').disabled`, 'Failed archive stays open and can be retried');
    assert.equal(await run(`document.querySelector('.zk-vault-selected-header .zk-vault-status').textContent`), 'active', 'Failure keeps active status');
    await run(`mock.failure=null`);
    await confirmArchive();
    await waitFor(`!document.querySelector('[role="alertdialog"]') && document.querySelector('.zk-vault-selected-header .zk-vault-status').textContent === 'archived'`, 'Confirmed archive updates status');
    await click('Active');
    await waitFor(`document.querySelectorAll('.zk-vault-directory-row').length === 5`, 'Archived vault leaves active directory');
    await click('Archived');
    await waitFor(`document.querySelectorAll('.zk-vault-directory-row').length === 2 && document.querySelector('.zk-vault-directory-row strong').textContent === 'Engineering'`, 'Archived filter keeps both archived vaults reachable');
    await run(`document.querySelector('.zk-vault-directory-row').click()`);
    await click('Restore vault');
    await waitFor(`document.querySelectorAll('.zk-vault-directory-row').length === 1`, 'Restored vault leaves archived directory');
    await click('All');
    await waitFor(`document.querySelectorAll('.zk-vault-directory-row').length === 7`, 'Restore keeps all directory entries');
    assert.equal(await run(`mock.vaultStatuses['vault-0']`),'active');
    assert.equal(await run(`mock.mutations.some(request => request.method === 'delete')`),false,'Archive and restore use only status updates');
    await run(`mock.vaultReadOnly=true;Array.from(document.querySelectorAll('.zk-vault-checks button')).find(button => button.textContent.trim()==='Refresh checks').click()`);
    await waitFor(`![...document.querySelectorAll('.zk-vault-selected-actions button')].some(button => /Archive vault|Restore vault/.test(button.textContent))`,'View-only user has no lifecycle action');
    await run(`mock.vaultReadOnly=false;Array.from(document.querySelectorAll('.zk-vault-checks button')).find(button => button.textContent.trim()==='Refresh checks').click()`);
    await waitFor(`[...document.querySelectorAll('.zk-vault-selected-actions button')].some(button => button.textContent.trim() === 'Archive vault')`, 'Manage permission restores lifecycle action');
    await run(`document.querySelector('[aria-label="Find a vault"]').focus({preventScroll:true})`);
    const focus = await run(`(()=>{const i=document.querySelector('[aria-label="Find a vault"]'),s=getComputedStyle(i),p=getComputedStyle(i.parentElement);return {fieldBorder:s.borderTopWidth,fieldShadow:s.boxShadow,fieldOutline:s.outlineStyle,wrapperShadow:p.boxShadow}})()`);
    assert.equal(focus.fieldBorder,'0px'); assert.equal(focus.fieldShadow,'none'); assert.equal(focus.fieldOutline,'none'); assert.notEqual(focus.wrapperShadow,'none');
    await setInput('[aria-label="Find a vault"]','Finance');
    await waitFor(`document.querySelectorAll('.zk-vault-directory-row').length === 1`, 'Search narrows directory');
    await run(`document.querySelector('.zk-vault-directory-row').click()`);
    await waitFor(`document.querySelector('.zk-vault-selected-header h2').textContent === 'Finance'`, 'Selected vault changes');
    await setInput('[aria-label="Find a vault"]','unmatched fixture');
    await waitFor(`document.body.innerText.includes('No matching vaults')`, 'Search empty state');
    await screenshot('vaults-search-empty','.zk-vault-browser');
    await click('Clear filters');
    await waitFor(`document.querySelectorAll('.zk-vault-directory-row').length === 7`, 'Clear filters restores collection');
    await run(`document.querySelector('.zk-vault-directory-row').click()`);
    await waitFor(`document.querySelector('.zk-vault-selected-header h2').textContent === 'Engineering'`, 'Return to initial vault');
    await view('Key registry');
    await waitFor(`document.querySelector('.zk-vault-key-passport strong')?.textContent === 'v3'`, 'Key registry shows actual key version');
    await screenshot('vaults-keys-desktop','.zk-vault-selected-header');
    await view('Governance');
    await waitFor(`!!document.querySelector('.zk-vault-governance')`, 'Governance opens');
    await screenshot('vaults-governance-desktop','.zk-vault-selected-header');
    await run(`document.querySelector('.zk-vault-defaults summary').click()`);
    assert.ok(await run(`document.querySelector('.zk-vault-defaults').open`),'Defaults disclosure opens');
    await view('Permissions');
    await waitFor(`!!document.querySelector('.zk-vault-rule-list article')`, 'Permission mapping loads');
    assert.equal(await run(`document.querySelectorAll('.zk-vault-capabilities [role=switch]').length`),4);
    await run(`document.querySelector('[aria-label="Export permission"]').click()`);
    assert.equal(await run(`document.querySelector('[aria-label="Export permission"]').getAttribute('aria-checked')`),'true');
    await screenshot('vaults-permissions-desktop','.zk-vault-selected-header');
    await view('Settings');
    await run(`window.scrollTo(0,400)`);
    const before = await run('scrollY');
    await view('Key registry');
    await delay(80);
    assert.ok(Math.abs(await run('scrollY')-before)<4,'Switching vault views preserves scroll');
    await click('New vault');
    await waitFor(`!!document.querySelector('[role=dialog]')`, 'Creation dialog opens');
    await screenshot('vault-create-desktop');
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape'});
    await waitFor(`!document.querySelector('[role=dialog]')`, 'Escape closes dialog');
    assert.equal(await run(`document.activeElement.textContent.trim()`),'New vault','Focus returns to the opening button');
    await click('Archived');
    await setInput('[aria-label="Find a vault"]','a search that has no match');
    await click('New vault');
    await setInput('[role=dialog] input','Release planning');
    await run(`mock.failure='/vaults';document.querySelector('[role=dialog] form').requestSubmit()`);
    await delay(150);
    assert.ok(await run(`!!document.querySelector('[role=dialog]')`),'Failed creation keeps the draft');
    await run(`mock.failure=null;document.querySelector('[role=dialog] form').requestSubmit()`);
    await waitFor(`!document.querySelector('[role=dialog]')`, 'Successful creation dismisses dialog');
    await waitFor(`document.querySelector('.zk-vault-selected-header h2')?.textContent==='Release planning'`, 'Created vault becomes selected');
    assert.equal(await run("document.querySelector('.zk-vault-directory-row strong').textContent"),'Release planning','The latest vault appears first when created from Archived with a search');
    assert.ok(await run("!document.querySelector('.zk-vault-directory header button')"),'Directory header has no redundant refresh button');
    assert.ok(await run(`mock.mutations.some(r=>r.route.endsWith('/vaults') && r.method==='post')`),'Create uses existing API route');

    await run(`mock.failure='/vaults';Array.from(document.querySelectorAll('.zk-vault-checks button')).find(button => button.textContent.trim()==='Refresh checks').click()`);
    await waitFor(`document.body.innerText.includes('Couldn’t refresh vaults')`, 'Vault error shows recovery');
    assert.ok(await run(`document.querySelectorAll('.zk-vault-directory-row').length>0`),'Partial data retains existing results');
    await screenshot('vaults-error','.zk-vault-browser');
    await run('mock.failure=null');
    await click('Try again');
    await waitFor(`!document.body.innerText.includes('Couldn’t refresh vaults')`, 'Directory retry clears error');
    await view('Permissions');
    await run(`mock.failure='/permissions';mock.failureStatus=403`);
    await click('Refresh rules');
    await waitFor(`document.body.innerText.includes('Manage access is required')`, 'Permission boundary visible');
    await screenshot('vaults-restricted','.zk-vault-selected-header');
    await run(`mock.failure=null;mock.failureStatus=500`); await click('Refresh rules');
    await waitFor(`!!document.querySelector('.zk-vault-rule-list article')`, 'Permission retry restores rules');
    await click('Open items');
    await waitFor(`document.querySelectorAll('.zk-vault-item-row').length===3`, 'Items load through current API parser');
    await waitFor(`document.querySelector('.zk-vault-item-editor header h3').textContent==='Team service account'`, 'Selected item populates editor');
    assert.ok(await run(`document.querySelector('.zk-vault-items [role=status]')?.textContent.includes('verified member grants')`), 'Explains absent shared-key setup');
    assert.ok(await run(`[...document.querySelectorAll('.zk-vault-items button')].find(button => button.textContent.trim() === 'New item')?.disabled`), 'Shared item creation is disabled');
    assert.ok(await run(`document.querySelector('.zk-vault-item-editor button[type=submit]')?.disabled`), 'Cannot submit item changes without a shared key');
    assert.equal(await run(`document.querySelectorAll('.zk-vault-secret input[type=password]').length`),2,'Both secrets masked by default');
    await run(`document.querySelector('[aria-label="Show password or secret"]').click()`);
    assert.equal(await run(`document.querySelector('.zk-vault-secret input').type`),'text');
    await run(`document.querySelectorAll('.zk-vault-item-row')[1].click()`);
    await waitFor(`document.querySelector('.zk-vault-item-editor header h3').textContent==='Deployment notes'`,'Item switching updates editor');
    assert.equal(await run(`document.querySelector('.zk-vault-secret input').type`),'password','Switching record remasks secrets');
    await setInput('[aria-label="Find an item"]','Deployment');
    await waitFor(`document.querySelectorAll('.zk-vault-item-row').length===1`,'Item search');
    await setInput('[aria-label="Find an item"]','');
    await screenshot('items-desktop','.zk-vault-items-header');
    await run(`document.querySelector('.zk-vault-item-history summary').click()`);
    await click('Refresh versions');
    await waitFor(`document.body.innerText.includes('Earlier synthetic record')`,'Version history populated');
    await run(`document.querySelector('.zk-vault-item-manage summary').click()`);
    assert.ok(await run(`document.querySelectorAll('.zk-vault-item-manage select option').length > 1`),'Move destinations available');
    await run(`mock.failure='/items'`); await click('Refresh items');
    await waitFor(`document.body.innerText.includes('Couldn’t load this collection')`,'Item error has recovery');
    await screenshot('items-error','.zk-vault-items-header');
    await run(`mock.failure=null`); await click('Refresh items');
    await waitFor(`!document.body.innerText.includes('Couldn’t load this collection')`,'Item retry works');
    await run(`mock.failure='/items';mock.failureStatus=403`); await click('Refresh items');
    await waitFor(`document.body.innerText.includes('Item access is restricted')`,'Item permission state');
    await screenshot('items-restricted','.zk-vault-items-header');
    await run(`mock.failure=null;mock.failureStatus=500;mock.emptyItems=true`);
    await click('Refresh access');
    await waitFor(`document.body.innerText.includes('No items here yet')`,'Empty items');
    await run(`mock.holdItems=true;mock.emptyItems=false`); await click('Refresh items');
    await waitFor(`!!mock.releaseItems && document.body.innerText.includes('Loading shared records')`,'Loading is tied to pending item fetch');
    await screenshot('items-loading','.zk-vault-items-header');
    await run(`mock.holdItems=false;mock.releaseItems()`);
    await waitFor(`document.querySelectorAll('.zk-vault-item-row').length===3`,'Loading completes when fetch resolves');

    for (const width of [1440,390]) {
      const height=width===390?844:1000;
      await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width===390});
      await screenshot('items-'+width,'.zk-vault-items-header');
      assert.equal(await overflow(),false,'Items width '+width);
      await screenshot('items-editor-'+width,'.zk-vault-item-editor');
      await click('Vaults'); await waitFor(`!!document.querySelector('.zk-vault-browser')`,'Vault directory returns');
      await run(`document.querySelector('.zk-vault-directory-row').click()`);
      await view('Settings');
      await screenshot('vaults-'+width,'.zk-vault-section-nav');
      assert.equal(await overflow(),false,'Vault directory width '+width);
      await verifyDirectoryLayout();
      for (const name of ['Settings','Key registry','Governance','Permissions']) {
        await view(name);
        await screenshot('vault-'+name.replaceAll(' ','-').toLowerCase()+'-'+width,'.zk-vault-selected-header');
        assert.equal(await overflow(),false,name+' width '+width);
      }
      await click('New vault'); await waitFor(`!!document.querySelector('[role=dialog]')`,'Responsive dialog opens');
      await screenshot('vault-create-'+width);
      const dialogBounds = await run(`(()=>{const r=document.querySelector('[role=dialog]').getBoundingClientRect();return [r.left>=0,r.right<=innerWidth+1,r.top>=0,r.bottom<=innerHeight+1]})()`);
      assert.ok(dialogBounds.every(Boolean),'Dialog fits viewport '+width);
      await click('Cancel');
      await click('Open items'); await waitFor(`!!document.querySelector('.zk-vault-item-list')`,'Return to items');
    }
    await click('Vaults');
    await waitFor(`!!document.querySelector('.zk-vault-browser')`,'Return for empty directory checks');
    await run(`mock.emptyVaults=true;mock.createdVault=null;Array.from(document.querySelectorAll('.zk-vault-checks button')).find(button => button.textContent.trim()==='Refresh checks').click()`);
    await waitFor(`document.body.innerText.includes('Your collection starts here') && !document.querySelector('.zk-vault-selected-header')`,'Empty directory clears old selection');
    await screenshot('vaults-empty','.zk-vault-browser');
    await run(`mock.emptyVaults=false;mock.holdVaults=true;Array.from(document.querySelectorAll('.zk-vault-checks button')).find(button => button.textContent.trim()==='Refresh checks').click()`);
    await waitFor(`!!mock.releaseVaults && document.body.innerText.includes('Loading shared vaults')`,'Pending vault fetch displays loading');
    await screenshot('vaults-loading','.zk-vault-browser');
    await run(`mock.holdVaults=false;mock.releaseVaults()`);
    await waitFor(`document.querySelectorAll('.zk-vault-directory-row').length===7`,'Directory recovers from empty/loading');
    await select(''); await selected('alpha');
    await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    assert.equal(await run(`getComputedStyle(document.querySelector('.zk-vault-section-nav button')).transitionDuration`),'0s');
    assert.equal(uncaught.length,0,uncaught.join('\n'));
    fs.writeFileSync(path.join(output,'checks.json'),JSON.stringify({passed:true,focus,viewports:['1440x1000','390x844'],checks:['directory search/selection','stable view navigation','scroll preservation','creation success/failure and focus return','key registry','governance defaults','permission toggles/restrictions','items search and selection','secret remasking','version history','move destinations','API error/retry','loading/empty/partial states','responsive overflow','reduced motion'],uncaught},null,2));
    console.log('PASS Organization Vaults browser checks. Evidence: '+output);
  } finally {
    ws?.close();
    browser.kill();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
