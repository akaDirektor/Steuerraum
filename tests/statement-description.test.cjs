const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx={URL,Date};vm.runInNewContext(fs.readFileSync('features.js','utf8'),ctx);const f=ctx.SteuerraumFeatures;
const plain=x=>JSON.parse(JSON.stringify(x));
const row=(n,ledger='expense')=>({sourceKey:String(n).padStart(64,'a'),date:'2026-02-03',valueDate:'2026-02-03',amount:n*100,currency:'EUR',direction:ledger==='income'?'credit':'debit',company:'Example '+n,description:'Bank reference '+n,bankReference:'Reference '+n,ledger,category:'Arbeitsmittel',categorySelection:'manual',included:ledger!=='ignore',countryGroup:ledger==='income'?'Deutschland':'',reportYear:'2026',taxYear:'2026',kind:'advance'});
function fixture(rows=[row(1)]){return {records:[],incomeRecords:[],insuranceRecords:[],taxPaymentRecords:[],trips:[],categories:[],closedYears:{},bankImports:[{id:'test',year:'2026',importScope:'all',status:'needs_review',reviewStage:'allocation',periodFrom:'2026-02-03',coveredThrough:'2026-02-03',uploadedAt:'2026-03-01T00:00:00Z',selectedSourceKeys:rows.map(r=>r.sourceKey),previewRows:rows}]};}
function matched(){const r=row(1),d=fixture([{...r,matchId:'old',included:false}]);d.records=[{id:'old',date:r.date,amount:r.amount,company:r.company,description:'Owner explanation',category:'Fortbildung',travelIncluded:true,links:[{name:'Receipt',url:'https://example.org/receipt'}],bankSourceKeys:[r.sourceKey],manualFlag:true}];return d;}
test('typing changes only preview metadata, preserving categories, source identity and selection through reload',()=>{
const d=fixture(),before=JSON.stringify(d),r=d.bankImports[0].previewRows[0];let next=f.editStatementDescription(d,'test',r.sourceKey,r.description+' · Office service');next=f.editStatementDescription(next,'test',r.sourceKey,r.description+' · Team training');
assert.equal(JSON.stringify(d),before);assert.equal(next.records,d.records);assert.deepEqual(plain(next.bankImports[0].selectedSourceKeys),plain(d.bankImports[0].selectedSourceKeys));const edited=plain(next.bankImports[0].previewRows[0]);assert.equal(edited.bankDescription,r.description);assert.equal(edited.bankReference,r.bankReference);assert.equal(edited.categorySelection,'manual');assert.equal(edited.category,r.category);assert.equal(edited.sourceKey,r.sourceKey);
const reloaded=f.validateBankImports(plain(next.bankImports));assert.equal(reloaded[0].previewRows[0].description,edited.description);
});
test('explicit posting transfers edited description and bank original to each ledger',()=>{
const d=fixture(['expense','income','insurance','tax'].map((l,i)=>row(i+1,l)));let draft=d;for(const r of d.bankImports[0].previewRows)draft=f.editStatementDescription(draft,'test',r.sourceKey,r.description+' · Explained');const out=f.commitStatementPreview(draft,'test','2026-03-01T00:00:00Z');
for(const key of ['records','incomeRecords','insuranceRecords','taxPaymentRecords']){assert.equal(out[key].length,1);assert.match(out[key][0].description,/Explained/);assert.match(out[key][0].bankDescription,/Bank reference/);assert.equal(out[key][0].bankSourceKeys.length,1);}
assert.equal(out.records[0].category,'Arbeitsmittel');assert.equal(d.records.length,0);
});
test('description-only save on an existing expense preserves every other record field and selection',()=>{
const d=matched(),key=d.bankImports[0].previewRows[0].sourceKey;d.bankImports[0].selectedSourceKeys=[];
const draft=f.editStatementDescription(d,'test',key,'Owner explanation · business training');assert.equal(draft.records[0].description,'Owner explanation');assert.equal(draft.bankImports[0].previewRows[0].descriptionRecordSnapshot,'Owner explanation');
const out=f.applyStatementDescriptions(draft,'test');assert.deepEqual(plain(out.records[0]),{...plain(d.records[0]),description:'Owner explanation · business training',bankDescription:'Bank reference 1'});assert.deepEqual(plain(out.bankImports[0].selectedSourceKeys),[]);assert.equal(out.bankImports[0].reviewStage,'allocation');assert.equal(out.bankImports[0].previewRows[0].descriptionEdited,false);assert.equal(f.applyStatementDescriptions(out,'test'),out);
});
test('matched selected edits also apply during explicit confirmation, with atomic undo snapshot',()=>{
const d=matched(),r=d.bankImports[0].previewRows[0],draft=f.editStatementDescription(d,'test',r.sourceKey,'Explained expense');const out=f.commitStatementPreview(draft,'test','2026-03-01T00:00:00Z');assert.equal(out.records.length,1);assert.equal(out.records[0].description,'Explained expense');assert.equal(out.records[0].category,'Fortbildung');assert.equal(out.bankImports[0].previewRows[0].descriptionEdited,false);assert.equal(out.bankImports[0].undoSnapshot.changes[0].before.description,'Owner explanation');
});
test('unselected matched edits must be saved separately before the draft is completed',()=>{
const d=matched(),fresh=row(2);d.bankImports[0].previewRows.push(fresh);d.bankImports[0].selectedSourceKeys=[fresh.sourceKey];const draft=f.editStatementDescription(d,'test',row(1).sourceKey,'Explained expense');assert.throws(()=>f.commitStatementPreview(draft,'test'),/окремою кнопкою/);const out=f.commitStatementPreview(f.applyStatementDescriptions(draft,'test'),'test','2026-03-01T00:00:00Z');assert.equal(out.records.length,2);assert.equal(out.records[0].description,'Explained expense');
});
test('stale descriptions or amounts cannot overwrite concurrent owner edits',()=>{
const d=matched(),draft=f.editStatementDescription(d,'test',row(1).sourceKey,'Proposed');for(const patch of [{description:'Concurrent manual change'},{amount:200}]){const changed={...draft,records:[{...draft.records[0],...patch}]};assert.throws(()=>f.applyStatementDescriptions(changed,'test'),/зміни/);assert.deepEqual(plain(changed.records[0]),{...plain(d.records[0]),...patch});}
});
test('closed, posted, cancelled and non-expense matched descriptions stay protected',()=>{
const d=fixture(),key=row(1).sourceKey;for(const patch of [{status:'completed',reviewStage:'posted'},{status:'cancelled',reviewStage:'cancelled'}]){const locked=plain(d);Object.assign(locked.bankImports[0],patch);assert.throws(()=>f.editStatementDescription(locked,'test',key,'Note'));assert.throws(()=>f.applyStatementDescriptions(locked,'test'));}
const closed=f.closeYear(d,'2026','2027-01-01T00:00:00Z');assert.throws(()=>f.editStatementDescription(closed,'test',key,'Note'),/закритий/);
const other=fixture([{...row(1,'income'),matchId:'income-old'}]);assert.throws(()=>f.editStatementDescription(other,'test',key,'Note'),/своєму розділі|його розділі/);
const old=matched();old.closedYears['2025']={closedAt:'2026-01-01T00:00:00Z'};old.records[0].date='2025-12-31';assert.throws(()=>f.editStatementDescription(old,'test',key,'Note'),/закритий/);
});
test('blank text can be drafted but not posted, and oversize descriptions are rejected',()=>{
const d=fixture(),key=row(1).sourceKey;const draft=f.editStatementDescription(d,'test',key,'');assert.equal(draft.bankImports[0].previewRows[0].description,'');assert.throws(()=>f.commitStatementPreview(draft,'test'),/опис/);assert.throws(()=>f.editStatementDescription(d,'test',key,'x'.repeat(8001)),/8000/);
});
