// Node-only checks: mocked activity transport and server-rendered export states.
// No browser, real network, account, vault file, or download is accessed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { importProps } = require('./ui-preview-fixtures.cjs');
let checks = 0;
function check(label, action) { action(); checks++; console.log('PASS: ' + label); }
function compile(source, file, dependencies) {
  const compiled = new Module(path.resolve(file), module);
  compiled.filename = path.resolve(file);
  compiled.paths = module.paths;
  compiled.require = id => {
    if (Object.hasOwn(dependencies, id)) return dependencies[id];
    throw new Error('Unexpected dependency in offline test: ' + id);
  };
  const code = ts.transpileModule(source, { fileName:file, compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true} }).outputText;
  compiled._compile(code, compiled.filename);
  return compiled.exports;
}
const activitySource = fs.readFileSync('src/lib/activityApi.ts', 'utf8');
let token = 'fictional-test-token';
let replies = [], calls = [];
const activity = compile(activitySource, 'src/lib/activityApi.ts', {
  axios: { get: async url => { calls.push(url); const reply = replies.shift(); if (reply instanceof Error) throw reply; if (!reply) throw new Error('No mock response'); return {data:reply}; } },
  '@/lib/apiBase': {apiUrl:value=>value}, '@/lib/authToken':{getAuthToken:()=>token},
});
const activityRow = {id:'fictional-event',action:'vault_password_changed',createdAt:'2026-09-11T10:00:00Z',status:'success'};
const legacyRow = {id:'fictional-item',itemType:'login',createdAt:'2026-09-01T10:00:00Z',updatedAt:'2026-09-10T10:00:00Z'};
async function response(queue, options={}) { replies=[...queue];calls=[];return activity.fetchActivityEventsResult(options); }

(async()=>{
  let result=await response([{events:[activityRow]}],{limit:200,actions:['vault_password_changed']});
  check('Activity response preserves real records and requested query',()=>{assert.equal(result.source,'server');assert.deepEqual(result.events,[activityRow]);assert.match(calls[0],/limit=200/);assert.match(calls[0],/actions=vault_password_changed/);});
  result=await response([{events:[]}]);
  check('An empty successful response is distinct from unavailable history',()=>{assert.deepEqual(result,{events:[],source:'server'});assert.equal(calls.length,1);});
  result=await response([new Error('Mock offline'),[legacyRow]]);
  check('Legacy timestamps have explicit inferred provenance and neutral status',()=>{assert.equal(result.source,'legacy');assert.equal(result.events[0].metadata.source,'legacy_vault_fallback');assert.equal(result.events[0].status,'info');});
  result=await response([new Error('Mock offline'),[legacyRow]],{status:'success'});
  check('Legacy fallback respects requested filters',()=>assert.equal(result.events.length,0));
  result=await response([new Error('Mock offline'),new Error('Mock offline')]);
  check('Both failed sources report unavailable, not an empty successful result',()=>assert.deepEqual(result,{events:[],source:'unavailable'}));
  result=await response([{unexpected:'shape'},[legacyRow]]);
  check('Malformed activity responses cannot silently claim an empty history',()=>assert.equal(result.source,'legacy'));
  token='';result=await response([]);
  check('Missing authentication never requests an endpoint',()=>{assert.equal(result.source,'unavailable');assert.equal(calls.length,0);});
  token='fictional-test-token';replies=[{events:[activityRow]}];
  check('Existing activity consumers retain their array contract',()=>assert.equal(typeof activity.fetchActivityEvents,'function'));
  assert.deepEqual(await activity.fetchActivityEvents(),[activityRow]);

  // Extract only pure helpers. The actual history controller/effects never run.
  const historySource=fs.readFileSync('src/pages/dashboard/PasswordHistory.tsx','utf8');
  const tree=ts.createSourceFile('history.tsx',historySource,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const helperNames=['toPositiveInt','getEventPasswordPair','formatPasswordSnapshot','deriveReason'];
  const helpers=tree.statements.filter(node=>ts.isFunctionDeclaration(node)&&helperNames.includes(node.name?.text)).map(node=>node.getText(tree)).join('\n');
  const redaction=compile(helpers+'\nexport { '+helperNames.join(', ')+' };','offline-history-helpers.ts',{});
  const pair=redaction.getEventPasswordPair({metadata:{passwordPair:{oldPassword:'fictional-raw-old',newPassword:'fictional-raw-new',oldPasswordLength:12,newPasswordLength:24}}});
  check('Legacy plaintext password values are discarded',()=>{assert.equal(pair.oldPassword,null);assert.equal(pair.newPassword,null);assert.equal(pair.newPasswordLength,24);});
  check('History formatting never renders a supplied raw value',()=>{assert.equal(redaction.formatPasswordSnapshot('fictional-raw-old',12,true),'Redacted (12 chars)');assert.equal(redaction.formatPasswordSnapshot('fictional-raw-old',null,false),'Unavailable for this record');});
  check('Failed changes are not described as successful rotations',()=>assert.match(redaction.deriveReason({action:'vault_password_changed',status:'failed',metadata:{changedFields:['passwordEncrypted']}}),/did not succeed/));
  check('Warnings are not described as successful item creation',()=>assert.match(redaction.deriveReason({action:'vault_item_created',status:'warning',metadata:{}}),/warning/));

  // Select the export branch in a test-only copy of the component's initial state.
  const viewSource=fs.readFileSync('src/components/workspace/ImportWorkspace.tsx','utf8');
  const initializer="useState<'import' | 'export'>('import')";
  assert.ok(viewSource.includes(initializer),'Export test must target the initial mode explicitly');
  const View=compile(viewSource.replace(initializer,"useState<'import' | 'export'>('export')"),'src/components/workspace/ImportWorkspace.tsx',{
    react:React,'react/jsx-runtime':require('react/jsx-runtime'),'lucide-react':require('lucide-react'),
    '@/components/ui/ZeroKeyLoader':{ZeroKeyMark:()=>React.createElement('svg',{'aria-hidden':true})},'@/styles/import-workspace.css':{},
  }).default;
  const render=overrides=>renderToStaticMarkup(React.createElement(View,{...importProps,...overrides}));
  const disabled=html=>/class="zk-import-primary"[^>]*disabled=""/.test(html);
  let html=render({});
  check('Encrypted export starts disabled without a passphrase',()=>{assert.match(html,/Archive passphrase/);assert.ok(disabled(html));assert.match(html,/No export prepared yet/);});
  check('Seven-character archive passphrase cannot start export',()=>assert.ok(disabled(render({passphrase:'example'}))));
  check('Valid archive passphrase enables explicit export action',()=>assert.ok(!disabled(render({passphrase:'fictional-archive-phrase'}))));
  check('Plain export requires a visible readable-secret acknowledgement',()=>{const plain=render({exportFormat:'json',passphrase:'fictional-archive-phrase'});assert.ok(disabled(plain));assert.match(plain,/This file will contain readable secrets/);assert.match(plain,/No file encryption/);});
  check('Acknowledged CSV enables export and uses its own manifest',()=>{const csv=render({exportFormat:'csv',acknowledged:true});assert.ok(!disabled(csv));assert.match(csv,/>\.csv</);assert.doesNotMatch(csv,/Archive passphrase/);});
  for(const flag of ['parsing','importing','exporting','pendingVerification'])check(flag+' blocks export controls',()=>assert.ok(disabled(render({[flag]:true,passphrase:'fictional-archive-phrase'}))));
  check('Locked vault disables export even after acknowledging risk',()=>assert.ok(disabled(render({unlocked:false,exportFormat:'json',acknowledged:true}))));
  check('Manifest reflects excluded notes and actual last prepared count',()=>{const file=render({includeNotes:false,lastExportCount:4});assert.match(file,/>Excluded</);assert.match(file,/>4 items</);});
  check('Encrypted archive does not promise unsupported re-import',()=>assert.match(html,/import formats on this page do not include \.zkx/));
  console.log(`\n${checks} records/export state checks passed. Mocked transport and server-rendered UI only.`);
})().catch(error=>{console.error(error);process.exitCode=1;});
