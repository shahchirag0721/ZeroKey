// Isolated marketing / generator components with synthetic data only.
// Never opens the running app, authentication handlers, account APIs or a vault.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');
const output = fs.mkdtempSync(path.resolve('../runtime/auth-motion-'));
const css = ['src/styles/design-tokens.css', 'src/styles/auth-marketing.css', 'src/styles/audit-controls.css', 'src/styles/auth-story.css', 'src/styles/generator-workspace.css', 'src/styles/workspace-cards.css'].map(file => fs.readFileSync(file, 'utf8')).join('\n');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
for (const reduced of [false, true]) {
  const code = `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { MemoryRouter } from 'react-router-dom';
    import AuthVisualPanel from './src/components/AuthVisualPanel';
    import GeneratorWorkspace from './src/components/workspace/GeneratorWorkspace';
    import PasskeysWorkspace from './src/components/workspace/PasskeysWorkspace';
    import { generatorProps, passkeyProps } from './scripts/ui-preview-fixtures.cjs';
    const reduced = ${reduced};
    if (reduced) {
      const original = window.matchMedia.bind(window);
      window.matchMedia = query => query.includes('prefers-reduced-motion') ? { matches: true, addEventListener() {}, removeEventListener() {} } : original(query);
    }
    const slides = [0,1,2].map(i => ({ kicker: 'Highlight '+i, title: 'Feature '+i, description: 'Preview information for story '+i, bullets: [] }));
    const calls = [];
    const historyValue = 'fictional-generated-value';
    let lastCopiedValue;
    const history = [
      { id: 'current', itemType: 'password', createdAt: '2026-09-11T10:00:00Z', value: historyValue },
    ];
    const props = { ...generatorProps, history, onGenerate: kind => calls.push('generate:'+kind), onCopy: (value, kind) => { lastCopiedValue = value; calls.push('copy:'+kind); }, onOptions: value => calls.push('options:'+value.uppercase) };
    const renderErrors = [];
    const root = createRoot(document.getElementById('root'), { onUncaughtError: error => renderErrors.push(error.message) });
    flushSync(() => root.render(<MemoryRouter><div className="auth-screen previews"><AuthVisualPanel variant="signup" slides={slides}/><AuthVisualPanel variant="login" slides={slides}/></div><div id="generator"><GeneratorWorkspace {...props}/></div><div id="passkeys"><PasskeysWorkspace {...passkeyProps} onRegister={() => calls.push('passkey:create')} onVerify={entry => calls.push('passkey:verify:'+entry.id)} onRemove={entry => calls.push('passkey:remove:'+entry.id)}/></div></MemoryRouter>));
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    const check = (condition, message) => { if (!condition) throw new Error(message); };
    const state = () => [...document.querySelectorAll('.auth-story')].map(panel => ({ scene: Number(panel.querySelector('.auth-story-art').dataset.scene), title: panel.querySelector('h2').textContent, feature: panel.querySelector('.auth-feature h3').textContent, artWidth: panel.querySelector('.auth-story-main').getBoundingClientRect().width }));
    (async () => {
      await delay(300);
      const initial = state();
      check(initial.length === 2 && initial.every(s => s.scene === 0 && s.artWidth > 270), 'Initial scenes / illustration size: '+JSON.stringify({ initial, width: innerWidth, renderErrors }));
      await delay(6800);
      const next = state();
      check(next.every(s => s.scene === (reduced ? 0 : 1)), 'Automatic rotation or reduced-motion pause');
      if (!reduced) {
        check(next.every((s,i) => s.title !== initial[i].title && s.feature === 'Feature 1'), 'Artwork, slogan and feature must stay synchronized');
        await delay(6600);
        check(state().every(s => s.scene === 2 && s.feature === 'Feature 2'), 'Both variants rotate through all three scenes');
      }
      document.querySelectorAll('[aria-label="Pause security highlights"]').forEach(button => button.click());
      await delay(100);
      const paused = state();
      await delay(6700);
      check(state().every((s,i) => s.scene === paused[i].scene), 'Pause must stop automatic rotation');
      document.querySelectorAll('[aria-label="Next security highlight"]').forEach(button => button.click());
      await delay(100);
      check(state().every((s,i) => s.scene === (paused[i].scene + 1) % 3), 'Manual next must work when paused / reduced motion');
      const generator = document.getElementById('generator');
      generator.querySelector('.zk-generator-primary').click();
      generator.querySelector('.zk-generator-copy').click();
      check(calls.includes('generate:password') && calls.includes('copy:password'), 'Password callbacks');
      for (const kind of ['passphrase', 'username', 'history']) {
        const button = [...generator.querySelectorAll('[role="tab"]')].find(node => node.textContent.toLowerCase() === kind);
        button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        await delay(100);
        check(button.getAttribute('aria-selected') === 'true', 'Tab '+kind+' is reachable');
        if (kind !== 'history') { generator.querySelector('.zk-generator-primary').click(); check(calls.includes('generate:'+kind), 'Generate callback '+kind); }
        else {
          const rows = generator.querySelectorAll('.zk-generator-history article');
          check(rows.length === 1 && !rows[0].textContent.includes(historyValue), 'Current history value is hidden by default');
          rows[0].querySelector('[aria-label="Copy password"]').click();
          check(lastCopiedValue === historyValue, 'History copies the exact value without revealing it');
          rows[0].querySelector('[aria-label="Show password"]').click();
          await delay(100);
          check(rows[0].querySelector('code')?.textContent === historyValue, 'Show reveals the generated value');
          rows[0].querySelector('[aria-label="Hide password"]').click();
          await delay(100);
          check(!rows[0].querySelector('code'), 'Hide removes the value from the rendered history');
        }
      }
      const passkeys = document.getElementById('passkeys');
      passkeys.querySelector('button[type="submit"]').click();
      passkeys.querySelector('[aria-label="Verify Personal laptop"]').click();
      check(calls.includes('passkey:create') && calls.includes('passkey:verify:preview-1'), 'Passkey callbacks preserve the selected record');
      passkeys.querySelector('[aria-label="Remove Personal laptop"]').click();
      await delay(150);
      check(document.querySelector('[role="dialog"]') && !calls.includes('passkey:remove:preview-1'), 'Remove opens confirmation without deleting');
      [...document.querySelectorAll('[role="dialog"] button')].find(button => button.textContent === 'Keep passkey').click();
      await delay(150);
      check(!document.querySelector('[role="dialog"]') && !calls.includes('passkey:remove:preview-1'), 'Cancel preserves the passkey');
      passkeys.querySelector('[aria-label="Remove Personal laptop"]').click();
      await delay(150);
      [...document.querySelectorAll('[role="dialog"] button')].find(button => button.textContent === 'Remove passkey').click();
      await delay(150);
      check(calls.filter(call => call === 'passkey:remove:preview-1').length === 1, 'Confirm forwards exactly one selected-record callback');
      return { passed: true, reduced, initial, automatic: next, final: state(), calls };
    })().catch(error => ({ passed: false, reduced, error: error.message })).then(result => { const pre=document.createElement('pre'); pre.id='motion-result'; pre.hidden=true; pre.textContent=JSON.stringify(result); parent.document.body.append(pre); });
  `;
  const built = buildSync({ stdin: { contents: code, resolveDir: process.cwd(), loader: 'jsx' }, jsx: 'automatic', bundle: true, write: false, minify: true, format: 'iife', platform: 'browser', alias: { '@': path.resolve('src') }, loader: { '.css': 'empty' }, define: { 'process.env.NODE_ENV': '"production"' } });
  const html = path.join(output, reduced ? 'reduced.html' : 'animated.html');
  const fixture = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:;"><style>*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif}.previews{display:grid;grid-template-columns:1fr 1fr;gap:20px;padding:20px}.previews .auth-story{min-height:650px;border-radius:20px}#generator{padding:30px}${css}</style></head><body><div id="root"></div><script>${built.outputFiles[0].text.replaceAll('</script', '<\\/script')}</script></body></html>`;
  fs.writeFileSync(html, `<!doctype html><html><body style="margin:0"><iframe title="Offline UI test" style="border:0;width:1366px;height:900px" srcdoc="${fixture.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"></iframe></body></html>`);
  const profile = fs.mkdtempSync(path.join(output, 'profile-'));
  const result = spawnSync(edge, ['--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--disable-sync', '--disable-extensions', `--user-data-dir=${profile}`, '--window-size=1380,900', '--virtual-time-budget=30000', '--dump-dom', pathToFileURL(html).href], { windowsHide: true, encoding: 'utf8', timeout: 45000, maxBuffer: 10 * 1024 * 1024 });
  if (result.error) throw result.error;
  const match = result.stdout.match(/<pre id="motion-result"[^>]*>([^<]+)<\/pre>/);
  assert.ok(match, 'Motion test must finish: browser status ' + result.status);
  const measured = JSON.parse(match[1].replaceAll('&quot;', '"'));
  fs.writeFileSync(path.join(output, reduced ? 'reduced-result.json' : 'animated-result.json'), JSON.stringify(measured, null, 2));
  console.log(JSON.stringify(measured));
  assert.ok(measured.passed, measured.error);
}
console.log('PASS: offline scene sync, pause, reduced motion, generator and passkey confirmation interactions.');
console.log('RESULTS=' + output);
