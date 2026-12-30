import test from 'node:test';import assert from'node:assert/strict';import {parseHTML}from'linkedom';import 'fake-indexeddb/auto';import{hash}from'../../investments/common.js';import{syntheticDividends}from'./dividend-fixture.mjs';
test('production dividend UI contains only the prototype table, expandable payments, source highlights and two totals',async()=>{const{data,csv,report}=await syntheticDividends(),sourceBytes=new Map(data.imports.map(i=>[i.id,new TextEncoder().encode(i.sourceKind==='dividends'?report:csv)])),payload=new TextEncoder().encode(JSON.stringify(data)),manifest={version:1,revision:'demo',snapshot:{id:'snapshot',hash:await hash(payload)},sources:Object.fromEntries(data.imports.map(i=>[i.id,{id:'source-'+i.id,hash:i.sourceHash}]))};
 const{window,document}=parseHTML('<html><body><main><div id="view" data-investments="active"></div></main></body></html>');globalThis.window=window;globalThis.document=document;const calls=[];window.getSteuerraumInvestmentsTransport=()=>({context:'dividend-ui-'+crypto.randomUUID(),rootParts:['Synthetic','Investments'],graph:async(path,opt={})=>{calls.push({path,method:opt.method||'GET'});const json=value=>({json:async()=>value}),binary=bytes=>({arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});if(path==='/me/drive/root:/Synthetic/Investments')return json({id:'root',folder:{}});if(path==='/me/drive/items/root:/manifest.json')return json({id:'manifest',eTag:'1',size:10});if(path==='/me/drive/items/manifest/content')return binary(new TextEncoder().encode(JSON.stringify(manifest)));if(path==='/me/drive/items/snapshot')return json({id:'snapshot',size:payload.length});if(path==='/me/drive/items/snapshot/content')return binary(payload);if(path==='/me/drive/items/root:/calculation-inputs.json'||path==='/me/drive/items/root:/dividend-inputs.json'){const e=Error('Missing optional file');e.status=404;throw e;}for(const[id,bytes]of sourceBytes){if(path==='/me/drive/items/source-'+id)return json({id:'source-'+id,size:bytes.length});if(path==='/me/drive/items/source-'+id+'/content')return binary(bytes);}throw Error('Unexpected request '+path);}});
 const{InvestmentsUI}=await import('../../investments/dividends-ui.js');await InvestmentsUI.open(document.querySelector('#view'));const root=document.querySelector('#view');assert.equal(root.querySelectorAll('table').length,2);assert.equal(root.querySelectorAll('.main thead th').length,8);assert.equal(root.querySelectorAll('[data-invest-tab],.investAnnualTable').length,0);assert.equal(root.querySelectorAll('.dividendPanel:not(.stockPanel) .totals strong').length,2);assert.equal(root.querySelectorAll('.payment[hidden]').length,1);root.querySelector('[data-div-group]').click();assert.equal(root.querySelectorAll('.payment[hidden]').length,0);for(const button of root.querySelectorAll('.dividendPanel:not(.stockPanel) .number')){button.click();assert.equal(root.querySelector('[data-div-pane]').hidden,false);assert.ok(root.querySelector('[data-div-pane]').textContent.length>20);root.querySelector('[data-div-pane-close]').click();}
 root.querySelector('.payment .number').click();const refLink=root.querySelector('[data-div-source]');await refLink.onclick({preventDefault(){}});assert.equal(root.querySelectorAll('.selected-source').length,1);assert.equal(root.querySelectorAll('.selected-source mark').length,1);assert.ok(root.querySelector('.document-scroll').textContent.includes('10'));assert.equal(calls.every(c=>c.method==='GET'),true);
 root.querySelector('[data-div-year]').onchange({target:{value:'2024'}});assert.match(root.textContent,/Дані за рік не завантажено/);assert.equal(root.querySelectorAll('.summary').length,0);delete globalThis.window;delete globalThis.document;
});

async function startupHarness({connected=true,delay=false,failure=false}={}){
 const{data}=await syntheticDividends(),payload=new TextEncoder().encode(JSON.stringify(data));
 const manifest={version:1,revision:'startup',snapshot:{id:'snapshot',hash:await hash(payload)},sources:{}};
 const{window,document}=parseHTML('<html><body><main><div id="view" data-investments="active"></div></main></body></html>');
 globalThis.window=window;globalThis.document=document;
 const root=document.querySelector('#view');let reads=0,release,started;
 const gate=new Promise(resolve=>release=resolve),reading=new Promise(resolve=>started=resolve);
 const context='startup-'+crypto.randomUUID();
 const transport={context,rootParts:['Synthetic','Investments'],graph:async(path)=>{
  const json=value=>({json:async()=>value}),binary=bytes=>({arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)});
  if(path==='/me/drive/root:/Synthetic/Investments'){reads++;return json({id:'root',folder:{}});}
  if(path==='/me/drive/items/root:/manifest.json')return json({id:'manifest',eTag:'startup',size:10});
  if(path==='/me/drive/items/manifest/content')return binary(new TextEncoder().encode(JSON.stringify(manifest)));
  if(path==='/me/drive/items/snapshot')return json({id:'snapshot',size:payload.length});
  if(path==='/me/drive/items/snapshot/content'){started();if(delay)await gate;if(failure)throw Error('Не вдалося прочитати звіт');return binary(payload);}
  if(path.endsWith(':/calculation-inputs.json')||path.endsWith(':/dividend-inputs.json')){const error=Error('Missing optional file');error.status=404;throw error;}
  throw Error('Unexpected request '+path);
 }};
 window.getSteuerraumInvestmentsTransport=()=>connected?transport:null;
 const{InvestmentsUI}=await import('../../investments/dividends-ui.js?startup='+crypto.randomUUID());
 return{root,window,InvestmentsUI,reading,release,get reads(){return reads;},connect(){connected=true;},cleanup(){delete globalThis.window;delete globalThis.document;}};
}

test('slow OneDrive load displays progress, suppresses the unloaded instruction, and coalesces repeated opens',async()=>{
 const h=await startupHarness({delay:true});try{
  const opening=h.InvestmentsUI.open(h.root);await h.reading;
  assert.match(h.root.querySelector('[role="status"]').textContent,/Завантажуємо й перевіряємо/);
  assert.equal(h.root.querySelector('[role="status"]').hidden,false);
  assert.equal(h.root.querySelector('[aria-busy]').getAttribute('aria-busy'),'true');
  assert.doesNotMatch(h.root.textContent,/дані не завантажено|Відкрийте OneDrive через/);
  await h.InvestmentsUI.open(h.root);assert.equal(h.reads,1);
  h.release();await opening;
  assert.equal(h.root.querySelector('[aria-busy]').getAttribute('aria-busy'),'false');
  assert.equal(h.root.querySelectorAll('table.main').length,1);
  assert.equal(h.root.querySelector('[role="status"]').hidden,true);
 }finally{h.release();h.cleanup();}
});

test('Investments automatically retries on the main register render after Microsoft becomes ready',async()=>{
 const h=await startupHarness({connected:false});try{
  await h.InvestmentsUI.open(h.root);assert.equal(h.reads,0);
  assert.match(h.root.textContent,/Очікуємо підключення OneDrive/);
  h.connect();await h.InvestmentsUI.open(h.root);
  assert.equal(h.reads,1);assert.equal(h.root.querySelectorAll('table.main').length,1);
  await h.InvestmentsUI.open(h.root);assert.equal(h.reads,1);
 }finally{h.cleanup();}
});

test('returning to the app resumes a connection that became available after the first open',async()=>{
 const h=await startupHarness({connected:false});try{
  await h.InvestmentsUI.open(h.root);h.connect();h.window.dispatchEvent(new h.window.Event('focus'));
  for(let i=0;i<100&&!h.root.querySelector('table.main');i++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(h.reads,1);assert.equal(h.root.querySelectorAll('table.main').length,1);
 }finally{h.cleanup();}
});

test('failed load leaves an actionable error and enabled retry, without an empty successful result',async()=>{
 const h=await startupHarness({failure:true});try{
  await h.InvestmentsUI.open(h.root);
  assert.match(h.root.querySelector('[role="status"]').textContent,/Не вдалося прочитати звіт/);
  assert.equal(h.root.querySelector('[role="status"]').hidden,false);
  assert.equal(h.root.querySelector('[data-div-open]').disabled,false);
  assert.equal(h.root.querySelectorAll('table.main').length,0);
 }finally{h.cleanup();}
});

test('finishing an Investments load after navigation never replaces the other register',async()=>{
 const h=await startupHarness({delay:true});try{
  const opening=h.InvestmentsUI.open(h.root);await h.reading;
  delete h.root.dataset.investments;h.root.innerHTML='<p>Реєстр витрат</p>';
  h.release();await opening;assert.equal(h.root.textContent,'Реєстр витрат');
  h.root.dataset.investments='active';await h.InvestmentsUI.open(h.root);
  assert.equal(h.root.querySelectorAll('table.main').length,1);assert.equal(h.reads,1);
 }finally{h.release();h.cleanup();}
});
