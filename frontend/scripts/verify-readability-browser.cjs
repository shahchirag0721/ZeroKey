// Offline real-component previews: no authenticated app, network or account effects.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process'), { pathToFileURL } = require('node:url');
const esbuild = require('esbuild'), React = require('react');
const { loadSource, render } = require('./verify-vault-ui.cjs');
const output = path.resolve('../runtime', 'readability-preview-' + Date.now());
fs.mkdirSync(output, { recursive: true });
const settings = require('./settings-preview-fixture.cjs')(output, loadSource, {
  kdfProfileStatus: { kdfAlgorithm:'argon2id+account-key',kdfVersion:2,currentArgonProfileVersion:2,targetArgonProfileVersion:2,currentWrapProfile:{},targetWrapProfile:{},keyVersion:1,wrapVersion:1,profileCreatedAt:'2026-09-01',profileUpdatedAt:'2026-09-01',needsUpgrade:false },
  formatArgonProfile: () => 'm=65536KiB | t=3 | p=1',
});
const settingsHtml = render(React.createElement(loadSource('src/components/workspace/SettingsWorkspace.tsx').default, { ...settings, activeSection:'encryption' }));
const entry = `
import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter}from'react-router-dom';
import Travel from '@/components/workspace/TravelWorkspace';import Devices from '@/components/workspace/DevicesWorkspace';import Breach from '@/components/workspace/BreachWorkspace';
import{travelProps,devicesProps}from './scripts/ui-preview-fixtures.cjs';import breachProps from './scripts/breach-preview-fixture.cjs';
const c=window.__scenario;window.__errors=[];window.addEventListener('error',e=>window.__errors.push(e.message));
const items=[...travelProps.items,{...travelProps.items[0],id:'example-identity',title:'Example identity',itemType:'identity'},{...travelProps.items[0],id:'example-key',title:'Example SSH key',itemType:'sshkey'}].map((item,i)=>({...item,url:i===0?'https://example.com/private':''}));
function App(){return <MemoryRouter><main className="zk-workspace"><div className="zk-w-content" style={{padding:c.width<600?18:30}}>{c.kind==='travel'?<Travel {...travelProps} items={items}/>:c.kind==='devices'?<Devices {...devicesProps}/>:c.kind==='breach'?<Breach {...breachProps}/>:c.kind==='settings'?<div dangerouslySetInnerHTML={{__html:window.__settings}}/>:<><section className="auth-screen"><p>Sign in to your account</p><button className="auth-secondary">Continue</button></section><section className="zk-marketing"><div className="auth-visual"><p>Keep your digital essentials together.</p></div><p>Everything you need, in one place.</p></section></>}</div></main></MemoryRouter>}
createRoot(document.getElementById('root')).render(<App/>);
let originalRows=0;
setTimeout(()=>{
 const target=c.kind==='devices'?document.querySelector('.zk-dev-inventory'):c.kind==='travel'?document.querySelector('.zk-travel-items').closest('section'):c.kind==='breach'?document.querySelector('.zk-breach-queue'):c.kind==='settings'?document.querySelector('.zk-settings-control'):null;
 target?.scrollIntoView({block:'start'});
 if(c.kind==='devices'){
   const input=document.querySelector('.zk-dev-search input');input.focus();originalRows=document.querySelectorAll('.zk-dev-list-row').length;
   if(c.mode==='filter'){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'phone');input.dispatchEvent(new Event('input',{bubbles:true}));}
 }
},250);
setTimeout(()=>{
 const failures=[];const styles={};
 const check=(ok,name)=>{if(!ok)failures.push(name)};
 const luminance=color=>{const v=color.match(/[\\d.]+/g).slice(0,3).map(Number).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4});return v[0]*.2126+v[1]*.7152+v[2]*.0722};
 const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
 const typography=(selector,background)=>{const el=document.querySelector(selector);check(!!el,'missing '+selector);if(!el)return;const s=getComputedStyle(el);styles[selector]={weight:s.fontWeight,color:s.color,font:s.fontFamily};check(Number(s.fontWeight)>=500,'thin '+selector);check(contrast(s.color,background)>=4.5,'contrast '+selector)};
 if(c.kind==='devices'){
  const el=document.querySelector('.zk-dev-search input'),box=el.closest('.zk-dev-search'),s=getComputedStyle(el),p=getComputedStyle(box);
  styles.focus={input:s.outlineStyle,wrapper:p.outlineStyle,width:p.outlineWidth,visible:el.matches(':focus-visible')};
  check(document.activeElement===el,'focus lost');check(s.outlineStyle==='none'&&s.boxShadow==='none','nested focus ring');check(p.outlineStyle==='solid'&&parseFloat(p.outlineWidth)>=2,'outer ring missing');
  typography('.zk-dev-search input','rgb(255,255,255)');
  if(c.mode==='filter')check(originalRows===3&&document.querySelectorAll('.zk-dev-list-row').length===1,'filter handler');
 }
 if(c.kind==='travel'){
  const icons=[...document.querySelectorAll('.zk-travel-items .zk-vault-item-icon')];check(icons.length===7,'shared icons missing');
  for(const slot of icons){const s=slot.getBoundingClientRect(),art=slot.querySelector('svg,img')?.getBoundingClientRect();check(!!art&&art.left>=s.left&&art.right<=s.right&&art.top>=s.top&&art.bottom<=s.bottom,'icon outside frame')}
  check(!!icons[0].querySelector('.lucide-globe'),'failed favicon fallback');
  typography('.zk-travel-item-copy p','rgb(255,255,255)');typography('.zk-travel-item-copy small','rgb(255,255,255)');
 }
 if(c.kind==='breach'){
  typography('.zk-breach-incidents dt','rgb(253,249,245)');typography('.zk-breach-incidents dd','rgb(253,249,245)');typography('.zk-breach-incident-email','rgb(253,249,245)');typography('.zk-breach-incident-actions button','rgb(253,249,245)');
 }
 if(c.kind==='settings'){
  typography('.zk-settings-control p.uppercase','rgb(241,245,251)');typography('.zk-settings-control .text-muted-foreground','rgb(255,255,255)');
 }
 if(c.kind==='public'){
  typography('.auth-screen p','rgb(255,255,255)');const dark=document.querySelector('.auth-visual p'),s=getComputedStyle(dark);check(Number(s.fontWeight)>=400,'thin dark reading text');check(contrast(s.color,'rgb(22,53,102)')>=4.5,'dark surface contrast');
 }
 const result={width:innerWidth,scrollWidth:document.documentElement.scrollWidth,errors:window.__errors,failures,styles};const pre=document.createElement('pre');pre.id='readability-result';pre.hidden=true;pre.textContent=JSON.stringify(result);document.body.append(pre);
},1000);`;
const js = esbuild.buildSync({ stdin:{contents:entry,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,format:'iife',platform:'browser',jsx:'automatic',alias:{'@':path.resolve('src')},loader:{'.css':'empty'},define:{'process.env.NODE_ENV':'"production"'},minify:true }).outputFiles[0].text;
// Global CSS loads before lazy route CSS in the app. Exercise that real cascade.
const cssFiles = [...fs.readdirSync('dist/assets').filter(f=>/^index-.*\.css$/.test(f)).map(f=>'dist/assets/'+f), ...['design-tokens','readability','workspace','vault-workspace','vault-item-icon','travel-workspace','devices-workspace','device-review-cards','settings-workspace','breach-workspace','auth-marketing','marketing','workspace-heading-controls'].map(f=>'src/styles/'+f+'.css')];
const css = cssFiles.map(f=>fs.readFileSync(f,'utf8')).join('\n')+'\n*{animation:none!important;transition:none!important}';
const cases = ['travel','devices','settings','breach','public'].flatMap(kind=>[390,1240].map(width=>({kind,width,height:900}))).concat([{kind:'devices',mode:'filter',width:1240,height:900}]);
const results=[];
for(const c of cases){
 const name=[c.kind,c.mode,c.width].filter(Boolean).join('-');if(process.env.READABILITY_FILTER&&!process.env.READABILITY_FILTER.split(',').some(f=>name.includes(f)))continue;
 const inner='<!doctype html><html data-app-surface="workspace"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';script-src \'unsafe-inline\';style-src \'unsafe-inline\';img-src data:;font-src data:;"><style>'+css+'</style></head><body><div id="root"></div><script>window.__scenario='+JSON.stringify(c)+';window.__settings='+JSON.stringify(settingsHtml)+';'+js.replaceAll('</script','<\\/script')+'</script></body></html>';
 const html=path.join(output,name+'.html'),png=path.join(output,name+'.png');
 fs.writeFileSync(html,'<!doctype html><html><head><style>body{margin:0}iframe{border:0;width:'+c.width+'px;height:'+c.height+'px}</style></head><body><iframe srcdoc="'+inner.replaceAll('&','&amp;').replaceAll('"','&quot;')+'" onload="setTimeout(()=>{const r=this.contentDocument.querySelector(\'#readability-result\');if(r)document.body.append(r.cloneNode(true));},1500)"></iframe></body></html>');
 const profile=fs.mkdtempSync(path.join(output,'edge-profile-'));
 const run=spawnSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless','--disable-gpu','--no-first-run','--disable-background-networking','--disable-sync','--disable-extensions','--user-data-dir='+profile,'--window-size='+Math.max(520,c.width+26)+','+(c.height+93),'--virtual-time-budget=2800','--screenshot='+png,'--dump-dom',pathToFileURL(html).href],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:10*1024*1024});
 const match=run.stdout?.match(/<pre id="readability-result"[^>]*>([^<]+)<\/pre>/);assert.ok(match,'Missing fixture '+name);
 const result=JSON.parse(match[1].replaceAll('&quot;','"').replaceAll('&amp;','&'));results.push({name,...result});console.log(name+' '+JSON.stringify(result));assert.equal(result.errors.length,0);assert.equal(result.failures.length,0);assert.ok(result.scrollWidth<=c.width+1,'Horizontal overflow '+name);
}
fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(results,null,2));console.log('PASS: '+results.length+' browser fixtures. PREVIEWS='+output);
