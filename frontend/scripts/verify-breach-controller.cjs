// Exercise the real controller with a tiny hook harness and an inert transport.
// No React DOM, browser storage, credentials, network or real account is used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const source = fs.readFileSync('src/pages/dashboard/BreachMonitor.tsx','utf8');
const code = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
const snapshot = {monitoredEmails:[{id:'fixture',email:'fixture@example.invalid',breaches:0,status:'monitored',lastCheckedAt:null}],detectedBreaches:[],breachDatabase:[],provider:'local-fallback'};
const tick = () => new Promise(resolve=>setImmediate(resolve));
function harness(authenticated=true) {
  let index=0,writes=0;
  const slots=[],effects=[],cleanups=[],calls=[],pending=[];
  const same=(a,b)=>a?.length===b?.length&&a.every((value,i)=>Object.is(value,b[i]));
  const hooks={
    useState(initial){const slot=index++;slots[slot]??={value:typeof initial==='function'?initial():initial};return [slots[slot].value,value=>{writes++;slots[slot].value=typeof value==='function'?value(slots[slot].value):value;}];},
    useRef(initial){const slot=index++;return slots[slot]??=( {current:initial} );},
    useCallback(value,deps){const slot=index++;if(!slots[slot]||!same(slots[slot].deps,deps))slots[slot]={value,deps};return slots[slot].value;},
    useEffect(setup,deps){const slot=index++;if(!slots[slot]||!same(slots[slot].deps,deps)){slots[slot]={deps};effects.push(setup);}},
  };
  const request=(method,url,data)=>{calls.push({method,url,data});return new Promise((resolve,reject)=>pending.push({resolve,reject}));};
  const dependencies={
    react:hooks,'react/jsx-runtime':{jsx:(type,props)=>({type,props})},
    axios:{get:(url)=>request('get',url),post:(url,data)=>request('post',url,data),delete:url=>request('delete',url),isAxiosError:()=>false},
    'react-router-dom':{useNavigate:()=>()=>{}},sonner:{toast:{success(){},error(){}}},
    '@/components/workspace/BreachWorkspace':{default:()=>null,__esModule:true},
    '@/lib/authToken':{getAuthToken:()=>authenticated?'fictional-test-token':null},
    '@/lib/apiBase':{apiUrl:url=>url},'@/lib/activityLocal':{appendLocalActivityEvent(){}},
  };
  const compiled=new Module(path.resolve('offline-breach-controller.cjs'),module);
  compiled.filename=path.resolve('offline-breach-controller.cjs');
  compiled.require=id=>{assert.ok(Object.hasOwn(dependencies,id),'Unexpected dependency: '+id);return dependencies[id];};
  compiled._compile(code,compiled.filename);
  const view=()=>{index=0;const result=compiled.exports.default().props;while(effects.length){const cleanup=effects.shift()();if(cleanup)cleanups.push(cleanup);}return result;};
  view();
  return {view,calls,pending,get writes(){return writes;},unmount(){cleanups.forEach(cleanup=>cleanup());},async reply(data=snapshot){pending.shift().resolve({data});await tick();return view();},async fail(){pending.shift().reject(new Error('Fictional offline error'));await tick();return view();}};
}
let checks=0;
function check(label,run){run();checks++;console.log('PASS: '+label);}
(async()=>{
  const signedOut=harness(false);
  check('Missing authentication performs no request and exposes an unavailable state',()=>{assert.equal(signedOut.calls.length,0);assert.equal(signedOut.view().loaded,false);assert.match(signedOut.view().error,/Session expired/);});
  const h=harness();
  check('Initial load only requests the summary and has no invented records',()=>{assert.deepEqual(h.calls,[{method:'get',url:'/api/breach/summary',data:undefined}]);assert.equal(h.view().loaded,false);assert.equal(h.view().loading,true);});
  let view=await h.reply();
  check('Successful response preserves server records and source',()=>{assert.equal(view.loaded,true);assert.deepEqual(view.emails,snapshot.monitoredEmails);assert.equal(view.provider,'local-fallback');});
  view.onScan();view.onScan();
  check('Rapid repeated scan clicks cause one request',()=>{assert.equal(h.calls.length,2);assert.equal(h.view().busy,'scan');assert.equal(h.calls[1].url,'/api/breach/scan');});
  view=await h.fail();
  check('Failed mutation preserves the last snapshot, clears busy, and blocks more mutations',()=>{assert.equal(view.busy,null);assert.ok(view.error);assert.equal(view.emails.length,1);view.onRemove('fixture');assert.equal(h.calls.length,2);});
  view.onRefresh();view=await h.reply();
  check('Explicit refresh recovers the failed state',()=>{assert.equal(view.error,'');assert.equal(view.loading,false);assert.equal(h.calls.at(-1).method,'get');});
  view.onEmail(' NEW@EXAMPLE.INVALID ');view=h.view();view.onAdd();
  check('Adding an address normalizes it and uses the existing monitor endpoint',()=>{assert.deepEqual(h.calls.at(-1),{method:'post',url:'/api/breach/monitor',data:{email:'new@example.invalid'}});});
  view=await h.reply();
  check('Add completion clears the draft input',()=>assert.equal(view.newEmail,''));
  view.onRemove('fixture/id');
  check('Removal URL encodes the supplied identifier',()=>assert.equal(h.calls.at(-1).url,'/api/breach/monitor/fixture%2Fid'));
  view=await h.reply();view.onResolve('incident/id');
  check('Review action retains the existing resolve API contract',()=>assert.equal(h.calls.at(-1).url,'/api/breach/incidents/incident%2Fid/resolve'));
  view=await h.reply();view.onScanEmail('fixture');
  check('Single-address scan targets only the requested record',()=>assert.deepEqual(h.calls.at(-1).data,{emailId:'fixture'}));
  h.unmount();const writes=h.writes;h.pending.shift().resolve({data:snapshot});await tick();
  check('A response arriving after unmount does not update state',()=>assert.equal(h.writes,writes));
  const malformed=harness();view=await malformed.reply({});
  check('Malformed successful transport responses cannot claim an empty clean account',()=>{assert.equal(view.loaded,false);assert.ok(view.error);assert.equal(view.loading,false);});
  console.log('\n'+checks+' offline Breach controller checks passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
