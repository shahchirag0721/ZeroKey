// Pure data/SSR regression checks; fictional data, no browser or account access.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const React = require('react');
const { loadSource, render } = require('./verify-vault-ui.cjs');
const model = loadSource('src/lib/breachInsights.ts');
const View = loadSource('src/components/workspace/BreachWorkspace.tsx').default;
let checks = 0;
function check(label, action) { action(); checks++; console.log('PASS: ' + label); }
const email = { id:'example-address', email:'example@example.invalid', breaches:0, status:'monitored', lastCheckedAt:null };
const incident = { id:'example-incident', email:email.email, breach:'Example report', sourceDomain:'example.invalid', breachDate:null, severity:'high', leakedData:['Email addresses'], action:'review', isResolved:false };
const props = {
  loaded:true, loading:false, error:'', provider:'local-fallback', loadedAt:'2026-09-13T10:00:00Z', busy:null,
  emails:[email], incidents:[incident], archive:[], newEmail:'',
  onEmail(){}, onAdd(){}, onRefresh(){}, onScan(){}, onScanEmail(){}, onRemove(){}, onResolve(){}, onSecurity(){}, onRegistry(){},
};
const html = changes => render(React.createElement(View,{...props,...changes}));
check('Coverage categories are exclusive and use only recorded checks', () => {
  assert.deepEqual(model.getBreachCoverage([email,{...email,breaches:2},{...email,lastCheckedAt:'2026-09-13T10:00:00Z'}]),{total:3,reported:1,noOpenReports:1,unchecked:1});
  assert.deepEqual(model.getBreachCoverage([]),{total:0,reported:0,noOpenReports:0,unchecked:0});
});
check('Invalid report counts and dates never become a clean result', () => {
  for(const changes of [{breaches:NaN},{breaches:Infinity},{breaches:-1},{lastCheckedAt:'invalid'}])assert.equal(model.getEmailReportState({...email,...changes}),'unknown');
  assert.equal(model.breachDate('invalid'),'Not recorded');
  assert.match(html({emails:[{...email,lastCheckedAt:'invalid'}]}),/data-state="unknown">Not checked/);
});
check('Fallback and unknown sources are explicit, never labeled live or safe', () => {
  assert.match(html({}),/Local example data/);
  assert.match(html({}),/not verified breaches of your email addresses/);
  assert.match(html({provider:'unknown'}),/Source not confirmed/);
  assert.match(html({provider:'hibp'}),/does not verify the origin of every individual result/);
  assert.doesNotMatch(html({}),/Safe accounts|Live monitoring|All clear/);
});
check('Loading hides cached addresses, incidents and numeric coverage', () => {
  const result=html({loading:true,busy:'refresh'});
  assert.match(result,/Loading your watchlist/);
  assert.doesNotMatch(result,/example@example.invalid|Example report|class="zk-breach-distribution"/);
});
check('Empty monitoring is a setup state, not a security guarantee', () => {
  const result=html({emails:[],incidents:[]});
  assert.match(result,/Your watchlist starts here/);
  assert.match(result,/Add an email address to start your coverage view/);
  assert.doesNotMatch(result,/class="zk-breach-distribution"/);
  assert.match(result,/<button(?=[^>]*disabled="")[^>]*>[\s\S]*?Check all emails/);
});
check('Scan animation is indeterminate and does not invent a percentage', () => {
  const result=html({busy:'scan'});
  assert.match(result,/class="zk-breach-scan" role="status"/);
  assert.match(result,/does not report a percentage/);
  assert.doesNotMatch(result,/aria-valuenow|\d+% complete/);
});
check('A failed refresh keeps the snapshot labeled stale and disables mutations', () => {
  const result=html({error:'Example offline failure'});
  assert.match(result,/Showing the last loaded view/);
  assert.match(result,/example@example.invalid/);
  assert.match(result,/<input(?=[^>]*id="zk-breach-email")(?=[^>]*disabled="")[^>]*>/);
  for(const label of ['Check example@example.invalid','Remove example@example.invalid from monitoring']){
    const button=(result.match(/<button[^>]*>/g)||[]).find(tag=>tag.includes('aria-label="'+label+'"'));
    assert.ok(button?.includes('disabled=""'));
  }
  assert.doesNotMatch(result.match(/<button[^>]*>/)[0],/ disabled=""/);
});
check('Resolved incidents leave the open queue without claiming remediation', () => {
  const result=html({incidents:[{...incident,isResolved:true}]});
  assert.match(result,/No open records in this view/);
  assert.doesNotMatch(result,/Example report/);
  assert.match(result,/does not change a password or remove exposed data/);
});
check('Coverage chart exposes exact counts and checked status', () => {
  const result=html({emails:[{...email,breaches:2},{...email,id:'checked',lastCheckedAt:'2026-09-13T10:00:00Z'},{...email,id:'unchecked'}]});
  assert.match(result,/aria-label="1 with open reports, 1 no open reports, 1 not checked"/);
  assert.match(result,/No open reports/);
  assert.match(result,/not a safety guarantee/);
});
check('Long lists have keyboard-accessible bounded scroll containers and reduced motion', () => {
  const result=html({});
  assert.match(result,/aria-label="Monitored email addresses" tabindex="0"/);
  assert.match(result,/aria-label="Open breach reports" tabindex="0"/);
  const css=fs.readFileSync('src/styles/breach-workspace.css','utf8');
  assert.match(css,/max-height:600px;overflow-y:auto/);
  assert.match(css,/scrollbar-gutter:stable/);
  assert.match(css,/prefers-reduced-motion:reduce/);
  assert.match(css,/@media\(max-width:480px\)/);
});
check('Controller keeps the API contract, prevents duplicate actions, and discards stale responses', () => {
  const source=fs.readFileSync('src/pages/dashboard/BreachMonitor.tsx','utf8');
  for(const value of ['/api/breach/summary','/api/breach/monitor','/api/breach/scan','/api/breach/incidents/','/resolve','getAuthToken()','busyRef.current || !loaded || error','requestId !== revision.current','mounted.current = false','encodeURIComponent(emailId)'])assert.ok(source.includes(value),value);
  assert.doesNotMatch(source,/localStorage|setInterval|scanProgress/);
});
console.log('\n'+checks+' Breach Monitor checks passed. Fictional data only.');
