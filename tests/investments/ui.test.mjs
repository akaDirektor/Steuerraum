import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import 'fake-indexeddb/auto';
import {dataset} from './fixture.mjs';
import {hash} from '../../investments/common.js';
import {annualReport} from '../../investments/tax.js';
import {annualOverview} from '../../investments/annual-overview.js';
import {compactAnnualOverview} from '../../investments/compact-overview.js';
test('all visible annual amounts open their exact detail and original records through read-only OneDrive access',async()=>{
 const {window,document}=parseHTML('<html><head></head><body><div id="view"></div></body></html>');
 globalThis.window=window;globalThis.document=document;
 window.HTMLElement.prototype.showModal=function(){this.setAttribute('open','');};
 window.HTMLElement.prototype.close=function(){this.dispatchEvent(new window.Event('close'));};
 const {data,sources}=await dataset([['2025',{trades:[{date:'2025-01-02',q:'1',amount:'-10'},{date:'2025-02-01',q:'-1',amount:'12'}],cash:[{amount:'2'}]}]]);
 const original=data.imports[0],source=sources.get(original.id),payload=new TextEncoder().encode(JSON.stringify(data));
 const manifest={version:1,revision:'demo',snapshot:{id:'snapshot',hash:await hash(payload)},sources:{[original.id]:{id:'original',hash:original.sourceHash}}};
 const calls=[];
 const graph=async(path,opt={})=>{calls.push({path,method:opt.method||'GET'});
  if(path==='/me/drive/root:/Synthetic/Investments')return {json:async()=>({id:'root',folder:{}})};
  if(path==='/me/drive/items/root:/manifest.json')return {json:async()=>({id:'manifest',eTag:'1',size:10})};
  if(path==='/me/drive/items/manifest/content')return {arrayBuffer:async()=>new TextEncoder().encode(JSON.stringify(manifest)).buffer};
  if(path==='/me/drive/items/snapshot')return {json:async()=>({id:'snapshot',size:payload.length})};
  if(path==='/me/drive/items/snapshot/content')return {arrayBuffer:async()=>payload.buffer};
  if(path==='/me/drive/items/original')return {json:async()=>({id:'original',size:source.length,file:{},name:original.name,webUrl:'https://example.org/synthetic-original'})};
  if(path==='/me/drive/items/original/content')return {arrayBuffer:async()=>source.buffer};
  if(path==='/me/drive/items/root:/calculation-inputs.json'||path==='/me/drive/items/root:/dividend-inputs.json'){const e=Error('Not found');e.status=404;throw e;}
  throw Error('Unexpected request: '+path);
 };
 window.getSteuerraumInvestmentsTransport=()=>({context:'synthetic-ui-'+crypto.randomUUID(),rootParts:['Synthetic','Investments'],graph});
 const {InvestmentsUI}=await import('../../investments/ui.js');await InvestmentsUI.open(document.querySelector('#view'));
 const root=document.querySelector('#view'),model=compactAnnualOverview(annualOverview(data,annualReport(data,'2025')));
 assert.equal(root.querySelector('[data-invest-scope] option').getAttribute('value'),'all');
 assert.ok(root.querySelector('[data-invest-export]'));assert.equal(root.querySelectorAll('.investAnnualTable').length,2);
 assert.equal(root.querySelectorAll('.investAnnualTable details').length,0);const panel=root.querySelector('.investOverview');assert.ok(panel);assert.ok(panel.firstElementChild.querySelector('[data-invest-year]'));assert.ok(panel.firstElementChild.nextElementSibling.querySelector('.investAnnualTables'));assert.equal(root.querySelectorAll('.investAnnualTables p,.investAnnualTables small').length,0);
 assert.match(root.querySelector('.investAnnualTables').textContent,/Собівартість і комісії/);
 for(const row of model.rows.filter(r=>!r.empty)){root.querySelector('[data-invest-trace="'+row.id+'"]').click();const dialog=document.querySelector('dialog');assert.ok(dialog,row.key);assert.match(dialog.textContent,/Формула/);assert.match(dialog.textContent,/Кроки розрахунку/);assert.match(dialog.textContent,/первинні рядки CSV/i);if(row.value!==null)assert.equal(dialog.querySelector('[data-detail-exact]').dataset.detailExact,row.value,row.key);dialog.querySelector('[data-close]').click();}
 root.querySelector('[data-invest-trace="annual-2025-stock-tax-result"]').click();
 const dialog=document.querySelector('dialog');const button=dialog.querySelector('[data-invest-source]');
 await button.onclick();const viewer=dialog.querySelector('[data-invest-source-view]');assert.match(viewer.textContent,/Quantity/);assert.match(viewer.textContent,/Завантажити оригінальний CSV/);assert.equal(viewer.querySelector('a').href,'https://example.org/synthetic-original');assert.ok(calls.every(c=>c.method==='GET'));
 dialog.querySelector('[data-close]').click();root.querySelector('[data-invest-info]').click();assert.match(document.querySelector('dialog').textContent,/Використані звіти IBKR/);document.querySelector('dialog').querySelector('[data-close]').click();
 root.querySelector('[data-invest-year]').onchange({target:{value:'2024'}});assert.match(root.querySelector('.investAnnualTables').textContent,/Не підтверджено/);assert.ok(!root.querySelector('.investAnnualTables').textContent.includes('2,00'));root.querySelector('[data-invest-year]').onchange({target:{value:'2025'}});assert.match(root.querySelector('.investAnnualTables').textContent,/2,00/);
 for(const key of ['imports','events','lots','income','funds','tax','review','docs']){root.querySelector('[data-invest-tab="'+key+'"]').click();assert.ok(root.querySelector('[data-invest-body]').textContent.length>20,key);}
 assert.match(root.textContent,/Самостійний облік/);assert.ok(root.querySelector('[data-invest-guide]'));
 delete globalThis.window;delete globalThis.document;
});
