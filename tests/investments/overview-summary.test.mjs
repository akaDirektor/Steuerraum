import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewSummary,summaryExplanation} from '../../investments/overview-summary.js';
import {rulesFor,RULE_VERSION} from '../../investments/rules.js';
import {annualReport} from '../../investments/tax.js';
import {canonical} from '../../investments/common.js';
import {dataset} from './fixture.mjs';
const row=(kind,amount,extra={})=>({id:kind+'-'+amount,kind,date:'2025-02-01',grossEUR:amount,taxableEUR:amount,sourceRefs:[{importId:'synthetic',line:9}],...extra});
const report=rows=>({year:'2025',rows,status:'ready',ruleVersion:RULE_VERSION,rules:rulesFor('2025'),warnings:[],traces:[],vorabForNextYear:[],engine:{cashFlows:[]}});
test('separate headline totals include each income once and exclude taxes, debit interest and non-capital FX',()=>{
 const r=report([row('stock-sale','100'),row('stock-sale','-30'),row('dividend','20'),row('interest','5'),row('fx-s20','4'),row('fx-s20','-3'),row('grant-income','6',{incomeForm:'KAP'}),row('fund-distribution','50',{taxableEUR:'35'}),row('fund-sale','200',{taxableEUR:'140'}),row('vorab','10',{taxableEUR:'7'}),row('withholding','-12'),row('debit-interest','-8'),row('fx-s23','30')]);
 const {kap,kapInv}=overviewSummary(r);assert.equal(kap.value,'102');assert.equal(kapInv.value,'260');
 assert.equal(kap.inputs.length,7);assert.equal(kapInv.inputs.length,3);assert.equal(kap.exclusions.find(e=>e.label==='Утримані іноземні податки').value,'-12');
});
test('excess stock losses never reduce dividends and fund losses remain signed before partial exemption',()=>{
 const r=report([row('stock-sale','100'),row('stock-sale','-150'),row('dividend','20'),row('fund-sale','-20',{taxableEUR:'-14'}),row('fund-distribution','5',{taxableEUR:'3.5'})]);
 const {kap,kapInv}=overviewSummary(r);assert.equal(kap.value,'20');assert.equal(kapInv.value,'-15');assert.equal(kap.steps.find(s=>s.label.startsWith('Залишок поточних акційних')).value,'50');
});
test('prior-year losses are disclosed without arbitrarily allocating a common loss basket to section totals',()=>{
 const r=report([row('dividend','20'),row('fund-distribution','10')]);r.officialLossOpening={stockLossEUR:'200',generalLossEUR:'99',source:'Synthetic assessment'};
 const {kap,kapInv}=overviewSummary(r);assert.equal(kap.value,'20');assert.equal(kapInv.value,'10');assert.equal(kap.exclusions.find(e=>e.label==='Перенесені інші капітальні збитки').value,'99');
});
test('missing components and unclassified currency income cannot silently produce complete zero totals',()=>{
 let r=report([row('stock-sale',null),row('fund-distribution','10')]);assert.equal(overviewSummary(r).kap.value,null);assert.equal(overviewSummary(r).kapInv.value,'10');
 r=report([row('dividend','5'),row('fund-sale',null),row('fund-distribution','7')]);assert.equal(overviewSummary(r).kap.value,'5');assert.equal(overviewSummary(r).kapInv.value,null);assert.equal(overviewSummary(r).kapInv.knownValue,'7');
 r.warnings=[{code:'fx-profile',message:'Unclassified currency income'}];assert.equal(overviewSummary(r).kap.value,null);
 r.warnings=[{code:'year-incomplete',message:'Incomplete year'}];assert.equal(overviewSummary(r).kap.value,null);assert.equal(overviewSummary(r).kapInv.value,null);
});
test('Vorabpauschale uses receipt year and never includes next-year preview or applies Teilfreistellung to the gross headline',()=>{
 const r=report([row('vorab','12',{date:'2025-01-02',taxableEUR:'8.4'}),row('vorab','99',{date:'2026-01-02'})]);r.vorabForNextYear=[{grossEUR:'99'}];
 const s=overviewSummary(r).kapInv;assert.equal(s.value,'12');assert.equal(s.exclusions.find(e=>e.label.startsWith('Vorabpauschale за поточний')).value,'99');
 assert.equal(overviewSummary({...r,year:'2026',rules:rulesFor('2026')}).kapInv.value,'99');
});
test('explanation substitutes actual values and preserves exact decimal arithmetic before display rounding',()=>{
 const r=report([row('dividend','0.100000000000000001'),row('interest','0.200000000000000002')]),summary=overviewSummary(r).kap;
 assert.equal(summary.value,'0.300000000000000003');const html=summaryExplanation(summary,'Synthetic source rows');
 assert.match(html,/Формула/);assert.match(html,/0\.30 EUR/);assert.match(html,/Дивіденди акцій/);assert.match(html,/Первинні рядки CSV/);assert.doesNotMatch(html,/рядок декларації|Zeile/);
});
test('dashboard projection leaves yearly tax reports, accountant inputs and source ledger unchanged',async()=>{
 const {data}=await dataset([['2025',{trades:[{date:'2025-01-02',q:'1',amount:'-10'},{date:'2025-02-01',q:'-1',amount:'12'}]}]]);
 const ledgerBefore=canonical(data),r=annualReport(data,'2025'),before=canonical(r);overviewSummary(r);
 assert.equal(canonical(r),before);assert.equal(canonical(data),ledgerBefore);
});
