const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const decode=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');
function setup(){
const nodes=new Map(),storage=new Map(),events={};let editors=[],failStorage=false;
const node=s=>{if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',disabled:false,prepend(){},appendChild(){}});return nodes.get(s);};
const document={querySelector:node,createElement:()=>({}),querySelectorAll:selector=>{
if(selector!=='[data-preview-description]')return [];
editors=[...node('#statementPreviewRows').innerHTML.matchAll(/<textarea([^>]*)data-preview-description="([^"]+)"([^>]*)>([\s\S]*?)<\/textarea>/g)].map(m=>({dataset:{previewDescription:m[2]},value:decode(m[4]),readOnly:/readonly/.test(m[1]+m[3])}));return editors;
}};
const c={URL,Date,Intl,document,localStorage:{getItem:()=>null,setItem:(k,v)=>{if(failStorage)throw Error('Storage unavailable');storage.set(k,v);}},window:{addEventListener:(name,fn)=>events[name]=fn},confirm:()=>true};vm.createContext(c);vm.runInContext(fs.readFileSync('features.js','utf8'),c);vm.runInContext(fs.readFileSync('app.js','utf8').replace(/render\(\);\s*$/,''),c);
const r={sourceKey:'a'.repeat(64),date:'2026-02-03',valueDate:'2026-02-03',amount:100,currency:'EUR',direction:'debit',company:'Example',description:'Original bank reference',ledger:'expense',category:'Fortbildung',categorySelection:'manual',included:true};
c.fixture={records:[],incomeRecords:[],insuranceRecords:[],taxPaymentRecords:[],trips:[],categories:[],closedYears:{},bankImports:[{id:'batch',year:'2026',status:'needs_review',reviewStage:'allocation',uploadedAt:'2026-03-01T00:00:00Z',periodFrom:r.date,coveredThrough:r.date,selectedSourceKeys:[r.sourceKey],previewRows:[r]}]};vm.runInContext("data=fixture;statementSelection='batch';year='2026';",c);c.renderStatementPreview();return {c,node,storage,events,editor:()=>editors[0],fail:()=>failStorage=true,recover:()=>failStorage=false};
}
test('inline description is prefilled, saves without replacing the table and survives category/filter rerender',()=>{
const {c,node,storage,editor}=setup(),el=editor(),html=node('#statementPreviewRows').innerHTML;
assert.equal(el.value,'Original bank reference');el.value+=' · Office training';el.oninput();assert.equal(node('#statementPreviewRows').innerHTML,html);const draft=JSON.parse(storage.get('steuerraum-v1')),r=draft.bankImports[0].previewRows[0];assert.equal(r.description,el.value);assert.equal(r.bankDescription,'Original bank reference');assert.equal(r.category,'Fortbildung');assert.equal(r.categorySelection,'manual');assert.deepEqual(draft.bankImports[0].selectedSourceKeys,['a'.repeat(64)]);assert.equal(draft.records.length,0);
node('#statementCompany').oninput({target:{value:'Example'}});assert.equal(editor().value,el.value);assert.ok(node('#statementPreviewRows').innerHTML.includes('Банківський оригінал'));assert.match(node('#statementDescriptionState-'+r.sourceKey).textContent,/Збережено/);
});
test('existing expense starts from owner description and separate save preserves selection and financial fields',()=>{
const {c,node,editor}=setup();vm.runInContext("data.records=[{id:'old',date:'2026-02-03',amount:100,category:'Fortbildung',company:'Example',description:'Manual purpose',travelIncluded:true,links:[]}];data.bankImports[0].previewRows[0].matchId='old';data.bankImports[0].previewRows[0].included=false;data.bankImports[0].selectedSourceKeys=[];",c);c.renderStatementPreview();assert.equal(editor().value,'Manual purpose');assert.equal(editor().readOnly,false);editor().value+=' · Team workshop';editor().oninput();assert.equal(vm.runInContext('data.records[0].description',c),'Manual purpose');assert.equal(node('#statementSaveDescriptions').hidden,false);node('#statementSaveDescriptions').onclick();assert.equal(vm.runInContext('data.records[0].description',c),'Manual purpose · Team workshop');assert.equal(vm.runInContext('data.records[0].amount',c),100);assert.equal(vm.runInContext('data.records[0].travelIncluded',c),true);assert.equal(c.activeStatement().selectedSourceKeys.length,0);assert.equal(node('#statementSaveDescriptions').hidden,true);
});
test('description text is escaped inside textarea and bank original, including closing textarea markup',()=>{
const {c,node,editor}=setup(),text='</textarea><img src=x onerror=alert(1)> & "';vm.runInContext('data.bankImports[0].previewRows[0].description='+JSON.stringify(text),c);c.renderStatementPreview();const html=node('#statementPreviewRows').innerHTML;assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;/textarea&gt;'));assert.equal(editor().value,text);
});
test('posted and closed drafts render readonly descriptions',()=>{
const {c,editor}=setup();vm.runInContext("data.bankImports[0].status='completed';data.bankImports[0].reviewStage='posted';",c);c.renderStatementPreview();assert.equal(editor().readOnly,true);const before=vm.runInContext('JSON.stringify(data)',c);editor().value='Attempt';editor().oninput();assert.equal(vm.runInContext('JSON.stringify(data)',c),before);
vm.runInContext("data.bankImports[0].status='needs_review';data.closedYears['2026']={closedAt:'2027-01-01T00:00:00Z'};",c);c.renderStatementPreview();assert.equal(editor().readOnly,true);
});
test('failed local save retains text through a rerender and warns before leaving, then allows retry',()=>{
const {c,node,editor,fail,recover,events}=setup();fail();editor().value='Unsaved explanation';editor().oninput();assert.match(node('#statementDescriptionState-'+('a'.repeat(64))).textContent,/Не збережено/);assert.equal(c.activeStatement().previewRows[0].description,'Original bank reference');c.renderStatementPreviewRows();assert.equal(editor().value,'Unsaved explanation');let prevented=false;events.beforeunload({preventDefault(){prevented=true;}});assert.equal(prevented,true);recover();editor().oninput();assert.equal(c.activeStatement().previewRows[0].description,'Unsaved explanation');prevented=false;events.beforeunload({preventDefault(){prevented=true;}});assert.equal(prevented,false);
});
