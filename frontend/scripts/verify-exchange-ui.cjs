// Isolated presentation-only interactions. No application, account, vault or API access.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { buildSync } = require('esbuild');
const assert = require('node:assert/strict');
const output = fs.mkdtempSync(path.resolve('../runtime/exchange-interactions-'));
const code = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import SharingWorkspace from './src/components/workspace/SharingWorkspace';
import EmergencyWorkspace from './src/components/workspace/EmergencyWorkspace';
import { sharingProps, emergencyProps } from './scripts/ui-preview-fixtures.cjs';
let sharing = {...sharingProps};
let emergency = {...emergencyProps};
const calls=[];
const root=createRoot(document.getElementById('root'));
const render=()=>flushSync(()=>root.render(<><SharingWorkspace {...sharing} onRefresh={()=>calls.push('share:refresh')} onCopy={link=>calls.push('copy:'+link.id)} onRevoke={async link=>{calls.push('revoke:'+link.id); sharing={...sharing,links:sharing.links.map(row=>row.id===link.id?{...row,status:'revoked'}:row)}; render();}}/><EmergencyWorkspace {...emergency}
  requestForm={<p>Fictional create form slot</p>} ownerPackage={<p>Fictional owner package slot</p>} incomingPackage={<p>Fictional recipient package slot</p>}
  onRefresh={()=>calls.push('emergency:refresh')}
  onSelectOutgoing={id=>{ emergency={...emergency,selectedOutgoingId:id};render(); }}
  onSelectIncoming={id=>{ emergency={...emergency,selectedIncomingId:id};render(); }}
  onApprove={id=>calls.push('approve:'+id)} onDecline={id=>calls.push('decline:'+id)} onRevoke={id=>calls.push('emergency:revoke:'+id)}/></>));
const $=selector=>document.querySelector(selector), $$=selector=>[...document.querySelectorAll(selector)];
const delay=()=>new Promise(resolve=>setTimeout(resolve,60));
let checks=0;
const check=(condition,message)=>{if(!condition)throw new Error(message);checks++;};
const button=(selector,text)=>$$(selector).find(node=>node.textContent.trim()===text);
(async()=>{
 render(); await delay();
 check($$('.zk-share-link').length===4,'All four real fixture records');
 button('.zk-share-filters button','Active').click();await delay();
 check($$('.zk-share-link').length===2,'Active link filter');
 const input=$('[aria-label="Search shared items"]');
 Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'travel');input.dispatchEvent(new Event('input',{bubbles:true}));await delay();
 check($$('.zk-share-link').length===1 && $('.zk-share-link').textContent.includes('Example travel note'),'Search composes with status filter');
 $('[aria-label="Clear search"]').click();await delay();
 button('.zk-share-link button','Copy link').click();check(calls.includes('copy:share-1'),'Copy delegates selected link only');
 button('.zk-share-link button','Revoke').click();await delay();
 check($('.zk-share-confirm') && !calls.some(v=>v.startsWith('revoke:')),'Revoke requires confirmation');
 button('.zk-share-confirm button','Keep link').click();await delay();
 check(!$('.zk-share-confirm') && !calls.some(v=>v.startsWith('revoke:')),'Cancel is non-mutating');
 button('.zk-share-link button','Revoke').click();await delay();button('.zk-share-confirm button','Yes, revoke').click();await delay();
 check(calls.includes('revoke:share-1') && $$('.zk-share-link').length===1,'Confirmed revoke updates active filtered history');
 sharing={...sharing,error:'Example offline state'};render();await delay();
 check($$('.zk-share-link footer button').every(node=>node.disabled),'Stale history does not allow copy/revoke');
 check($('.zk-emergency-plan').textContent.includes('Fictional owner package slot'),'Owner plan shows owner package slot');
 $$('.zk-emergency-person')[1].click();await delay();
 check($('.zk-emergency-plan').textContent.includes('sa***@example.invalid') && $('.zk-emergency-plan').textContent.includes('Owner preparation needed'),'Selected request changes readiness');
 button('.zk-emergency-actions button','Revoke request').click();await delay();
 check($('.zk-emergency-confirm') && !calls.some(v=>v.startsWith('emergency:revoke:')),'Emergency revocation also needs confirmation');
 button('.zk-emergency-confirm button','Cancel').click();await delay();check(!$('.zk-emergency-confirm'),'Emergency revoke cancel');
 $$('.zk-emergency-tabs button')[1].click();await delay();
 check($('.zk-emergency-plan').textContent.includes('Fictional recipient package slot'),'Incoming tab has its own package workflow');
 button('.zk-emergency-actions button','Approve request').click();await delay();
 check(!calls.includes('approve:in-1'),'Approval waits for confirmation');
 button('.zk-emergency-confirm button','Confirm approve').click();await delay();check(calls.includes('approve:in-1'),'Approval invokes existing protected callback');
 button('.zk-emergency-actions button','Decline').click();await delay();button('.zk-emergency-confirm button','Confirm decline').click();await delay();check(calls.includes('decline:in-1'),'Decline delegates correct request');
 $('.zk-emergency-hero .zk-emergency-primary').click();await delay();
 check($('#emergency-create').textContent.includes('Fictional create form slot') && $$('.zk-emergency-tabs button')[0].getAttribute('aria-pressed')==='true','Create opens actual slot and outgoing context');
 $('[aria-label="Close new request form"]').click();await delay();check(!$('#emergency-create'),'Create form can close without mutation');
 $('.zk-share-heading button').click();$('.zk-emergency-heading button').click();check(calls.includes('share:refresh')&&calls.includes('emergency:refresh'),'Both refresh callbacks');
 emergency={...emergency,error:'Example offline snapshot'};render();await delay();check($$('.zk-emergency-actions button').every(node=>node.disabled),'Stale snapshot blocks request mutations');
 return {passed:true,checks,calls};
})().catch(error=>({passed:false,error:error.message,checks,calls})).then(result=>{const pre=document.createElement('pre');pre.id='exchange-result';pre.textContent=JSON.stringify(result);document.body.append(pre);});
`;
const built = buildSync({ stdin:{contents:code,resolveDir:process.cwd(),loader:'jsx'}, jsx:'automatic',bundle:true,write:false,minify:true,format:'iife',platform:'browser',alias:{'@':path.resolve('src')},loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'} });
const html=path.join(output,'fixture.html');
fs.writeFileSync(html,`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:;"></head><body><div id="root"></div><script>${built.outputFiles[0].text.replaceAll('</script','<\\/script')}</script></body></html>`);
const result=spawnSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless','--disable-gpu','--no-first-run','--disable-background-networking','--disable-sync','--disable-extensions','--user-data-dir='+path.join(output,'profile'),'--virtual-time-budget=5000','--dump-dom',pathToFileURL(html).href],{windowsHide:true,encoding:'utf8',timeout:30000,maxBuffer:5*1024*1024});
if(result.error)throw result.error;
const match=result.stdout.match(/<pre id="exchange-result">([^<]+)<\/pre>/);
assert.ok(match,'Isolated interaction tests must finish.');
const measured=JSON.parse(match[1].replaceAll('&quot;','"'));
fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(measured,null,2));
console.log(JSON.stringify(measured));assert.ok(measured.passed,measured.error);
console.log('RESULTS='+output);
