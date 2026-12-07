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
const output = fs.mkdtempSync(path.join(runtime, 'workspace-recovery-'));
const page = path.join(output, 'index.html');
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));


const fixture = `
  import { createRoot } from 'react-dom/client';
  import { MemoryRouter, Routes, Route } from 'react-router-dom';
  import axios from 'axios';
  import OrganizationsPage from '@/pages/dashboard/OrganizationsPage';
  import DashboardLayout from '@/pages/dashboard/DashboardLayout';
  import DashboardOverview from '@/pages/dashboard/DashboardOverview';
  import AdminConsolePage from '@/pages/dashboard/AdminConsolePage';
  import Vault from '@/pages/Vault';
  import WorkspaceLoadError from '@/components/WorkspaceLoadError';
  import { storeAuthToken } from '@/lib/authToken';
  const mode = new URLSearchParams(location.search).get('mode') || 'personal';
  const mock = window.mock = { mode, requests: [], fail: true, hold: false, online: true, empty: false };
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => mock.online });
  storeAuthToken();
  const alpha = {id:'alpha',name:'Example workspace',slug:'alpha',role:'owner',status:'active',memberStatus:'active',memberId:'fixture-owner'};
  axios.defaults.adapter = async (request) => {
    const route = new URL(request.url, 'https://fixture.invalid').pathname;
    mock.requests.push(route);
    let data = {};
    const primary = mode === 'personal' || mode === 'vault' ? route === '/api/vault'
      : mode === 'organization' ? route === '/api/orgs'
      : mode === 'admin' ? route === '/api/admin/organizations'
      : mode === 'admin-content' ? route === '/api/admin/organizations/alpha/overview' : false;
    if(primary) {
      mock.primaryCount = (mock.primaryCount || 0) + 1;
      if(mock.hold) await new Promise(resolve => { mock.release = resolve; });
      if(mock.fail) throw new axios.AxiosError('PRIVATE_SYNTHETIC_DIAGNOSTIC', 'ERR_BAD_RESPONSE', request, null, {status:503,data:{},headers:{},config:request});
    }
    if(route === '/api/vault') data = [];
    if(route === '/api/orgs' || route === '/api/admin/organizations') data = {organizations:mock.empty ? [] : [alpha]};
    if(route.endsWith('/overview')) data = {organization:alpha};
    if(route.endsWith('/members')) data = {members:[],stats:{total:0,active:0,pending:0,suspended:0,removed:0}};
    if(route.endsWith('/vaults')) data = {vaults:[]};
    if(route.endsWith('/groups')) data = {groups:[]};
    if(route.endsWith('/policies')) data = {policy:{requireMfa:true,requireAdminPasskey:false}};
    if(route.endsWith('/activity')) data = {events:[]};
    if(route.endsWith('/grants/pending-issuance')) data = {pending:[]};
    return {data,status:200,statusText:'OK',headers:{},config:request};
  };
  const initial = mode === 'organization' ? '/dashboard/organization' : mode.startsWith('admin') ? '/dashboard/admin' : mode === 'vault' ? '/dashboard/vault' : '/dashboard';
  if(mode === '401' || mode === '403') {
    createRoot(document.getElementById('root')).render(<main style={{padding:24}}><WorkspaceLoadError title="Couldn’t load Personal Vault" error={{response:{status:Number(mode)}}} onRetry={async()=>{}} /></main>);
  } else createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={[initial]}><Routes>
    <Route path="/dashboard" element={<DashboardLayout onLogout={()=>{}} />}>
      <Route index element={<DashboardOverview />} />
      <Route path="organization" element={<OrganizationsPage />} />
      <Route path="admin" element={<AdminConsolePage />} />
      <Route path="vault" element={<Vault />} />
    </Route>
  </Routes></MemoryRouter>);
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
          contents: `const fixtureCrypto = { isWorkspaceCryptoReady:true, isV3ItemEnvelope:()=>false, decryptPayloadEnvelope: async (ciphertext, fallback) => { try { return JSON.parse(atob(ciphertext)); } catch { return fallback; } } }; export function useOrganizationItemCryptoRuntime() { return fixtureCrypto; } export function encodeBase64Utf8(value) { return btoa(value); }`,
        }));
        build.onLoad({ filter: /^context$/, namespace: 'fixture' }, () => ({
          contents: `const context = { isUnlocked: true, hasVaultCredentials: true, lock() {} }; export function useVaultKey() { return context; }`,
        }));
      },
    }],
  });
  const css = fs.readFileSync(path.join(root, 'dist/assets', fs.readdirSync(path.join(root, 'dist/assets')).find(name => /^index-.*\.css$/.test(name))), 'utf8') + ['design-tokens', 'workspace', 'zerokey-loader', 'organization-workspace', 'organization-section-headers', 'readability', 'workspace-heading-controls', 'organization-vaults', 'vault-workspace', 'vault-editor', 'vault-empty-states', 'workspace-recovery'].map(name => fs.readFileSync(path.join(root, 'src/styles', name + '.css'), 'utf8')).join('\n');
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

    const open = mode => send('Page.navigate', { url: pathToFileURL(page).href + '?mode=' + mode });
    const clickRetry = () => run(`document.querySelector('.zk-recovery-primary').click()`);
    const shot = async name => {
      const image = await send('Page.captureScreenshot', {format:'png',captureBeyondViewport:false});
      fs.writeFileSync(path.join(output,name+'.png'),Buffer.from(image.data,'base64'));
    };
    const checks=[];
    for(const mode of ['personal','organization','admin','admin-content','vault']) {
      await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
      await open(mode);
      await waitFor(`!!document.querySelector('.zk-recovery-panel')`, mode+' initial failure renders recovery');
      await run(`Promise.all(document.getAnimations().filter(animation=>animation.effect?.getTiming().iterations!==Infinity).map(animation=>animation.finished.catch(()=>{})))`);
      assert.equal(await run(`document.body.innerText.includes('PRIVATE_SYNTHETIC_DIAGNOSTIC')`),false,'No raw API error shown');
      await run(`window.savedPanel=document.querySelector('.zk-recovery-panel');mock.hold=true;mock.release=null;`);
      const count=await run('mock.primaryCount');
      const top=await run(`document.querySelector('.zk-recovery-panel').getBoundingClientRect().top`);
      await clickRetry();
      await waitFor(`!!mock.release && document.querySelector('.zk-recovery-primary').disabled`,mode+' real pending request');
      await clickRetry();
      assert.equal(await run('mock.primaryCount'),count+1,'Duplicate retry blocked');
      assert.equal(await run(`window.savedPanel===document.querySelector('.zk-recovery-panel')`),true,'Recovery stays mounted');
      const pendingTop=await run(`document.querySelector('.zk-recovery-panel').getBoundingClientRect().top`);
      if(Math.abs(pendingTop-top)>=2) await shot(mode+'-layout-failure');
      assert.ok(Math.abs(pendingTop-top)<2,mode+' retry layout jump: '+top+' to '+pendingTop+'; evidence '+output);
      if(mode==='personal') {
        await shot('retry-desktop');
        await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
        assert.equal(await run(`getComputedStyle(document.querySelector('.zk-recovery-spin')).animationName`),'none');
      }
      await run('mock.hold=false;mock.release()');
      await waitFor(`!document.querySelector('.zk-recovery-primary').disabled`,mode+' failed retry remains usable');
      await shot(mode+'-error-desktop');
      if(mode==='personal') {
        await run(`mock.online=false;window.dispatchEvent(new Event('offline'))`);
        await waitFor(`document.body.innerText.includes('YOU’RE OFFLINE')`,'Offline listener');
        await shot('offline-desktop');
        await run(`mock.online=true;window.dispatchEvent(new Event('online'))`);
        await waitFor(`!document.body.innerText.includes('YOU’RE OFFLINE')`,'Online listener');
        await run(`document.querySelector('.zk-recovery-primary').focus()`);
        await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab'});
        await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab'});
        assert.equal(await run(`document.activeElement.classList.contains('zk-recovery-help')`),true,'Keyboard reaches help');
        assert.notEqual(await run(`getComputedStyle(document.activeElement).outlineStyle`),'none','Visible keyboard focus');
      }
      await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
      await run(`document.querySelector('.zk-recovery-panel').scrollIntoView({block:'center'})`);
      await shot(mode+'-error-mobile');
      assert.equal(await run(`document.documentElement.scrollWidth>innerWidth+1`),false,mode+' no mobile overflow');
      assert.ok(await run(`document.querySelector('.zk-recovery-primary').getBoundingClientRect().height>=44`),'Touch target');
      if(mode==='vault') assert.equal(await run(`document.querySelector('.zk-vault-result-count').textContent`),'Items unavailable','Failed fetch is not a zero-item count');
      const mobileTop=await run(`document.querySelector('.zk-recovery-panel').getBoundingClientRect().top`);
      await run('mock.hold=true;mock.release=null;mock.fail=false;mock.empty=true');
      await clickRetry();
      await waitFor(`!!mock.release && document.querySelector('.zk-recovery-primary').disabled`,mode+' mobile pending request');
      assert.equal(await run(`window.savedPanel===document.querySelector('.zk-recovery-panel')`),true,'Mobile recovery stays mounted');
      assert.ok(Math.abs(await run(`document.querySelector('.zk-recovery-panel').getBoundingClientRect().top`)-mobileTop)<2,mode+' mobile retry position stable');
      if(mode==='personal') await shot('retry-mobile');
      await run('mock.hold=false;mock.release()');
      await waitFor(`!document.querySelector('.zk-recovery-panel')`,mode+' retry success dismisses recovery');
      if(mode==='organization') await waitFor(`document.body.innerText.includes('Create a workspace')`,'Successful empty directory is distinct from error');
      if(mode==='personal') {
        await waitFor(`!!document.querySelector('.zk-overview')`,'Overview content ready');
        await shot('personal-recovered-mobile');
        await run(`mock.fail=true;Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Sync now')).click()`);
        await waitFor(`document.body.innerText.includes('Some live data could not be loaded')`,'Refresh failure warning');
        assert.ok(await run(`!!document.querySelector('.zk-overview') && !document.querySelector('.zk-recovery-panel')`),'Loaded overview retained on refresh failure');
        await shot('personal-partial-mobile');
      }
      checks.push(mode+': initial error, stable retry, duplicate prevention, failed/successful retry, responsive layout');
    }
    for(const status of ['401','403']) {
      await open(status);
      await waitFor(`!!document.querySelector('.zk-recovery-panel')`,'Status-specific recovery');
      assert.equal(await run(`document.querySelector('.zk-recovery-badge').textContent.includes('${status==='401'?'SIGN-IN REQUIRED':'ACCESS RESTRICTED'}')`),true);
      if(status==='401') assert.equal(await run(`document.querySelector('.zk-recovery-primary').getAttribute('href')`),'/login');
      await shot('status-'+status+'-mobile');
    }
    assert.equal(uncaught.length,0,uncaught.join('\n'));
    fs.writeFileSync(path.join(output,'checks.json'),JSON.stringify({passed:true,checks,additional:['offline/online events','401 sign-in vs 403 permission','reduced motion','keyboard focus','touch targets','no raw errors','loaded overview retained'],uncaught},null,2));
    console.log('PASS Workspace recovery. Evidence: '+output);
  } finally {
    ws?.close();
    browser.kill();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
