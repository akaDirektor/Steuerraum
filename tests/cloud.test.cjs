
const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const clone=x=>JSON.parse(JSON.stringify(x));
const row=(id,amount=1000)=>({id,date:'2024-01-02',amount,category:'Example',description:'Example '+id,company:'Example',links:[]});
const reg=rows=>({records:rows,categories:[],trips:[],closedYears:{}});
function setup(fetchImpl,options={}){
 const nodes=new Map(),storage=options.storage||new Map(),timers=[];
 function writeStorage(key,value){
  const size=[...storage].filter(([k])=>k!==key).reduce((n,[k,v])=>n+k.length+v.length,0)+key.length+value.length;
  if(size>(options.quota??Infinity)){const error=Error('The quota has been exceeded.');error.name='QuotaExceededError';throw error;}
  storage.set(key,value);
 }
 const node=id=>{if(!nodes.has(id))nodes.set(id,{textContent:'',innerHTML:'',className:'',disabled:false,hidden:false,open:false,showModal(){this.open=true;},close(){this.open=false;}});return nodes.get(id);};
 let uid=0;const events={};const ctx=vm.createContext({
 console,URL,JSON,Date,Error,AbortController,encodeURIComponent,crypto:{randomUUID:()=>String(++uid)},setTimeout:(fn,ms)=>{const id=++uid;timers.push({id,fn,ms});return id;},clearTimeout(id){const i=timers.findIndex(t=>t.id===id);if(i>=0)timers.splice(i,1);},
 PublicClientApplication:class{async acquireTokenSilent(){return{accessToken:'TEST'};}async initialize(){}async handleRedirectPromise(){return null;}getActiveAccount(){return {homeAccountId:'test',username:'test@example.org'};}setActiveAccount(){}getAllAccounts(){return[];}},
 InteractionRequiredAuthError:class extends Error{},
 location:{origin:'https://example.org',pathname:'/Steuerraum/'},document:{getElementById:node,querySelectorAll:()=>[]},
 localStorage:{getItem:k=>storage.get(k)||null,setItem:writeStorage,removeItem:k=>storage.delete(k)},
 window:{addEventListener:(event,fn)=>events[event]=fn},fetch:fetchImpl,confirm:()=>false,prompt:()=>null,
 data:storage.has('steuerraum-v1')?JSON.parse(storage.get('steuerraum-v1')):reg([]),year:'2024',validate:x=>x,money:n=>String(n),render:()=>{},
 persist(next){try{if(options.persistToStorage)writeStorage('steuerraum-v1',JSON.stringify(next));ctx.data=next;return true;}catch{return false;}}
 });
 vm.runInContext(fs.readFileSync('sync-core.js','utf8').replace(/^export /gm,''),ctx);
 vm.runInContext(fs.readFileSync('recovery-journal.js','utf8').replace(/^export /gm,''),ctx);
 vm.runInContext(fs.readFileSync('features.js','utf8'),ctx);
 vm.runInContext(fs.readFileSync('expense-document-export.js','utf8').replace(/^export /gm,''),ctx);
 const source=fs.readFileSync('cloud-entry.js','utf8').replace(/^import .*;\n/gm,'').replace(/\ninit\(\);\s*$/,'');
 vm.runInContext(source,ctx);
 vm.runInContext("cloudAccount={homeAccountId:'test',username:'test@example.org'};configuredPath='private/folder';initializing=false;authReady=true;",ctx);
 return {ctx,node,storage,timers,events};
}
function server(remote){
 const state={remote:clone(remote),etag:'v1',calls:[],backups:[],writes:[],race:false,failBackup:false,failPut:false};
 state.fetch=async(url,options={})=>{
 const method=options.method||'GET';state.calls.push({url,options});
 const response=(json,status=200)=>({ok:status<400,status,json:async()=>clone(json)});
 if(url.startsWith('https://download.example/'))return response(state.remote);
 if(url.includes('/_recovery'))return response({id:'recovery'});
 if(method==='PUT'&&url.includes('/items/recovery:')){if(state.failBackup)return response({},503);state.backups.push(JSON.parse(options.body));return response({id:'backup'});}
 if(method==='PUT'&&url.endsWith('/items/file/content')){
 if(state.failPut)return response({},503);
 if(state.race){state.race=false;state.etag='v2';state.remote.records.push(row('racing'));return response({},412);}
 if(options.headers['If-Match']!==state.etag)return response({},412);
 state.writes.push(JSON.parse(options.body));state.remote=JSON.parse(options.body);state.etag+='n';return response({id:'file',eTag:state.etag});
 }
 return response({id:'file',eTag:state.etag,size:100,'@microsoft.graph.downloadUrl':'https://download.example/register'});
 };return state;
}
function pending(ctx,local,base=null){ctx.localStorage.setItem('steuerraum-v1',JSON.stringify(local));ctx.local=clone(local);ctx.base=base===null?null:clone(base);vm.runInContext("data=local;baseline=base?JSON.stringify(base):null;dirty=true;cloudFile='file';etag='v1';",ctx);}
const flush=()=>new Promise(setImmediate);

test('shared Graph adapter reads exact file bytes while metadata and write responses remain JSON',async()=>{
 const bytes=Uint8Array.from([0,255,1,128]),calls=[];
 const {ctx}=setup(async(url,options)=>{calls.push(options);return {ok:true,status:200,json:async()=>({eTag:'next','@microsoft.graph.downloadUrl':'https://download.example/source'}),arrayBuffer:async()=>bytes.buffer};});
 const result=await ctx.graph('/me/drive/items/source/content',{responseType:'arrayBuffer'});
 assert.deepEqual(new Uint8Array(await result.arrayBuffer()),bytes);assert.equal(calls[0].responseType,undefined);
 assert.equal(calls[1].headers,undefined);assert.equal(calls[1].credentials,'omit');assert.equal(calls[1].referrerPolicy,'no-referrer');
 const saved=await ctx.graph('/me/drive/items/manifest/content',{method:'PUT',body:'{}'});
 assert.equal((await saved.json()).eTag,'next');
});
test('a stalled binary response body remains bounded and aborts without exposing a partial file',async()=>{
 let signal,release;
 const {ctx,timers}=setup(async(url,options)=>{if(url.startsWith('https://graph.microsoft.com/'))return {ok:true,status:200,json:async()=>({'@microsoft.graph.downloadUrl':'https://download.example/source'})};signal=options.signal;return {ok:true,status:200,arrayBuffer:()=>new Promise(resolve=>{release=resolve;})};});
 const request=ctx.graph('/me/drive/items/source/content',{responseType:'arrayBuffer'});
 await flush();const rejected=assert.rejects(request,/30 секунд/);expireCloudRequest(timers);await rejected;
 assert.equal(signal.aborted,true);release(Uint8Array.from([1,2]).buffer);await flush();assert.equal(ctx.data.records.length,0);
});
test('Investments loads manifest, snapshot and original CSV through the real shared application transport',async()=>{
 const {dataset}=await import('./investments/fixture.mjs');
 const {createCloudStore}=await import('../investments/cloud.js');
 const {hash,canonical}=await import('../investments/common.js');
 const {data,sources}=await dataset([['2025',{trades:[{date:'2025-01-02',q:'1',amount:'-10'}]}]]);
 const imported=data.imports[0],source=sources.get(imported.id),payload=new TextEncoder().encode(JSON.stringify(data));
 const manifest={version:1,revision:'synthetic',snapshot:{id:'snapshot',hash:await hash(payload)},sources:{[imported.id]:{id:'original',hash:imported.sourceHash}}};
 const manifestBytes=new TextEncoder().encode(JSON.stringify(manifest)),contents={manifest:manifestBytes,snapshot:payload,original:source};let binaryReads=0;
 const {ctx}=setup(async(url,options)=>{
  assert.equal(options.responseType,undefined);
  const direct=url.startsWith('https://download.example/');
  if(direct){assert.equal(options.headers,undefined);assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');}
  const path=direct?'/me/drive/items/'+url.split('/').at(-1)+'/content':url.replace('https://graph.microsoft.com/v1.0','');
  const json=value=>({ok:true,status:200,json:async()=>value});
  if(path==='/me/drive/root:/workspace/Investments')return json({id:'root',folder:{}});
  if(path==='/me/drive/items/root:/manifest.json')return json({id:'manifest',eTag:'v1',size:manifestBytes.length});
  if(path==='/me/drive/items/root:/calculation-inputs.json'||path==='/me/drive/items/root:/dividend-inputs.json')return {ok:false,status:404,text:async()=>JSON.stringify({error:{message:'Not found'}})};
  const found=path.match(/^\/me\/drive\/items\/(manifest|snapshot|original)(\/content)?$/);
  if(!found)throw Error('Unexpected shared-transport request: '+path);
  const bytes=contents[found[1]];
  if(!found[2])return json({id:found[1],size:bytes.length,'@microsoft.graph.downloadUrl':'https://download.example/'+found[1]});
  assert.equal(direct,true,'file bytes must not use a redirecting Graph content request');
  return {ok:true,status:200,json:async()=>{throw Error('File content must be read as bytes');},arrayBuffer:async()=>{binaryReads++;return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);}};
 });
 vm.runInContext("configuredPath='workspace/ledger';",ctx);
 const store=createCloudStore(ctx.window.getSteuerraumInvestmentsTransport()),loaded=await store.load();
 assert.equal(canonical(loaded.data),canonical(data));
 assert.deepEqual(await store.readOriginal(imported,loaded.manifest),source);assert.equal(binaryReads,3);
});

function discoveryServer(remote,paths=['workspace']){
 const s=server(remote),fallback=s.fetch;s.discovery=[];
 s.fetch=async(url,options={})=>{
  const json=value=>({ok:true,status:200,json:async()=>clone(value)});
  const candidate=(path,i)=>({id:'candidate-'+i,name:'register-2025.json',file:{},parentReference:{id:'folder-'+i,driveId:'own-drive'}});
  if(url.endsWith('/me/drive?$select=id'))return json({id:'own-drive'});
  if(url.endsWith('/me/drive/root?$select=id'))return json({id:'root'});
  if(url.includes("/search(q='register-2025.json')")){s.discovery.push(url);return json({value:[...paths.map(candidate),{id:'foreign',name:'register-2025.json',file:{},remoteItem:{id:'remote'},parentReference:{driveId:'other-drive'}}]});}
  const item=url.match(/\/items\/(candidate|folder)-(\d+)\?/);
  if(item){const i=Number(item[2]);return json(item[1]==='candidate'?candidate(paths[i],i):{id:'folder-'+i,name:paths[i],folder:{},parentReference:{id:'root',driveId:'own-drive'}});}
  return fallback(url,options);
 };return s;
}
test('missing browser folder preference is recovered from the signed-in drive and existing register is loaded without a write',async()=>{
 const s=discoveryServer(reg([row('existing-cloud-record')])),{ctx,storage,node}=setup(s.fetch);
 await ctx.init();
 assert.equal(s.discovery.length,1);assert.equal(storage.get('steuerraum-cloud-test'),'workspace');
 assert.equal(ctx.data.records[0].id,'existing-cloud-record');assert.equal(s.writes.length,0);
 assert.match(node('storage').textContent,/Синхронізовано/);
});
test('ambiguous discovery waits for a folder selection and never picks the first register silently',async()=>{
 const s=discoveryServer(reg([row('cloud')]),['working','backup']),{ctx,node,storage}=setup(s.fetch);
 await ctx.init();assert.equal(node('cloudFolderPicker').open,true);assert.equal(storage.has('steuerraum-cloud-test'),false);
 assert.equal(vm.runInContext('configuredPath',ctx),'');assert.equal(ctx.data.records.length,0);assert.equal(s.writes.length,0);
 node('cloudFolderChoices').value='0';await node('cloudFolderApply').onclick();
 assert.equal(storage.get('steuerraum-cloud-test'),'backup');assert.equal(ctx.data.records[0].id,'cloud');assert.equal(s.writes.length,0);
});
test('no search result leaves recovery available without creating an empty cloud register',async()=>{
 const s=discoveryServer(reg([]),[]),{ctx,node}=setup(s.fetch);await ctx.init();
 assert.equal(node('cloudLoad').disabled,false);assert.equal(node('cloudLoad').textContent,'Знайти мій реєстр');
 assert.match(node('cloudAlert').textContent,/Новий реєстр не створено/);assert.equal(s.writes.length,0);
 assert.equal(s.calls.filter(c=>c.options.method==='PUT').length,0);
});
test('recovered folder restores its pending journal and retains edits through the existing guarded merge',async()=>{
 const base=reg([row('owner',1000)]),s=discoveryServer(base),{ctx,storage}=setup(s.fetch);
 storage.set('steuerraum-cloud-test-journal-workspace',JSON.stringify({version:2,path:'workspace',pending:true,base,local:reg([row('owner',1700)])}));
 await ctx.init();assert.equal(s.remote.records[0].amount,1700);assert.equal(s.writes.length,1);
 assert.equal(s.calls.find(c=>c.options.method==='PUT'&&c.url.endsWith('/items/file/content')).options.headers['If-Match'],'v1');
});
test('returning to an idle tab refreshes once and keeps a lost preference recoverable',async()=>{
 const s=discoveryServer(reg([row('cloud')])),{ctx,events}=setup(s.fetch);
 vm.runInContext("configuredPath='';authReady=true;",ctx);events.focus();await flush();await flush();
 assert.equal(ctx.data.records[0].id,'cloud');assert.equal(s.discovery.length,1);events.pageshow();await flush();assert.equal(s.discovery.length,1);
});
test('an unloaded empty ledger shows placeholders while existing local financial entries remain visible',()=>{
 const {ctx,node}=setup(),amount={textContent:'0.00 EUR'},detail={textContent:'0 records'};
 node('stats').querySelectorAll=selector=>selector==='b'?[amount]:[detail];
 ctx.registryAvailability();assert.equal(amount.textContent,'—');assert.match(detail.textContent,/не завантажено/);
 ctx.data=reg([row('local')]);amount.textContent='10.00 EUR';ctx.registryAvailability();assert.equal(amount.textContent,'10.00 EUR');
});

function bankPreviewFixture(){
 const sourceKey='a'.repeat(64),entry={id:'bank-review-example',year:'2024',uploadedAt:'2024-12-01T10:00:00Z',
  status:'needs_review',reviewStage:'allocation',reviewRequired:true,importScope:'income',importType:'business',
  sourceHash:'b'.repeat(64),sourceFileItemId:'statement',sourceName:'statement.pdf',
  periodFrom:'2024-01-01',coveredThrough:'2024-12-01',periodBasis:'statement',
  sourceRowCount:1,sourceSignedTotalCents:1000,previewRows:[{sourceKey,date:'2024-01-02',valueDate:null,amount:1000,
   currency:'EUR',direction:'credit',company:'Example payer',description:'Invoice example',bankAccountKey:'example-account',
   bankReference:'',ledger:'income',included:true,category:'',countryGroup:'',matchId:null}]};
 return {version:1,proposals:[{entry,sourceFileSize:100,sourceFileHash:'test-hash'}]};
}
function bankPreviewServer(remote,queue){
 const s=server(remote);s.queueTag='q1';s.changedFile=false;s.changedQueue=false;
 const fallback=s.fetch;s.fetch=async(url,options={})=>{
  const json=(value,status=200)=>({ok:status<400,status,json:async()=>clone(value)});
  if(url.includes('/bank-import-previews.json')){
   if(url.includes('$select=eTag'))return json({eTag:s.changedQueue?'q2':s.queueTag});
   return json({eTag:s.queueTag,size:100,'@microsoft.graph.downloadUrl':'https://queue.example/preview'});
  }
  if(url==='https://queue.example/preview')return json(queue);
  if(url.includes('/items/statement?'))return json({id:'statement',size:s.changedFile?101:100,file:{hashes:{quickXorHash:'test-hash'}},
   webUrl:'https://example.sharepoint.com/statement.pdf',parentReference:{id:'inbox'},
   sharepointIds:{siteUrl:'https://example.sharepoint.com/site',listItemUniqueId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'}});
  if(url.endsWith('/INBOX?$select=id'))return json({id:'inbox'});
  return fallback(url,options);
 };return s;
}
test('private bank queue prepares allocation only with backup, If-Match and readback; owner must post',async()=>{
 const original=reg([row('existing')]),queue=bankPreviewFixture(),s=bankPreviewServer(original,queue),{ctx}=setup(s.fetch);
 const result=await ctx.syncBankPreviewQueue(true);
 assert.equal(result.prepared,1);assert.equal(s.backups.length,1);assert.equal(s.writes.length,1);
 assert.deepEqual(s.remote.records,original.records);assert.equal(s.remote.incomeRecords,undefined);assert.equal(s.remote.bankExclusions,undefined);
 assert.equal(s.remote.bankImports[0].reviewStage,'allocation');assert.equal(s.remote.bankImports[0].approvedAt,undefined);
 assert.equal(s.remote.bankImports[0].previewRows[0].countryGroup,'');
 assert.equal(s.calls.find(c=>c.options.method==='PUT'&&c.url.endsWith('/items/file/content')).options.headers['If-Match'],'v1');
 const keys=Object.keys(s.remote).filter(k=>k!=='bankImports');assert.deepEqual(keys.sort(),Object.keys(original).sort());
});
test('existing bank drafts and cancelled imports retain owner choices without restoring or replacing rows',async()=>{
 for(const status of ['needs_review','cancelled','completed']){
  const queue=bankPreviewFixture(),entry={...queue.proposals[0].entry,status,previewRows:[],cancelledAt:'2024-12-02T00:00:00Z'};
  const original={...reg([]),bankImports:[entry]},s=bankPreviewServer(original,queue),{ctx}=setup(s.fetch);
  assert.equal((await ctx.syncBankPreviewQueue(true)).prepared,0);
  assert.deepEqual(s.remote,original);assert.equal(s.writes.length,0);
 }
});
test('bank queue detects changed source PDF, changed queue and backup failure before registry write',async()=>{
 for(const condition of ['changedFile','changedQueue','failBackup']){
  const s=bankPreviewServer(reg([]),bankPreviewFixture());s[condition]=true;const {ctx}=setup(s.fetch);
  await assert.rejects(ctx.syncBankPreviewQueue(true));assert.equal(s.writes.length,0);assert.equal(s.remote.bankImports,undefined);
 }
});
test('bank queue retains parallel registry edits when its conditional write loses a race',async()=>{
 const s=bankPreviewServer(reg([]),bankPreviewFixture());s.race=true;const {ctx}=setup(s.fetch);
 await assert.rejects(ctx.syncBankPreviewQueue(true));
 assert.equal(s.writes.length,0);assert.equal(s.remote.records[0].id,'racing');
 await ctx.syncBankPreviewQueue(true);
 assert.equal(s.remote.records[0].id,'racing');assert.equal(s.remote.bankImports.length,1);
});
test('bank queue verifies source totals, unique keys, changed matches and closed years',()=>{
 const {ctx}=setup(),queue=bankPreviewFixture(),proposal=queue.proposals[0],entry=proposal.entry;
 assert.throws(()=>ctx.checkedBankPreview(reg([]),{...proposal,entry:{...entry,sourceSignedTotalCents:5}}));
 assert.throws(()=>ctx.checkedBankPreview(reg([]),{...proposal,entry:{...entry,sourceRowCount:2,sourceSignedTotalCents:2000,previewRows:[...entry.previewRows,...entry.previewRows]}}));
 assert.throws(()=>ctx.checkedBankPreview(reg([]),{...proposal,entry:{...entry,previewRows:[{...entry.previewRows[0],matchId:'missing'}]}}));
 assert.throws(()=>ctx.checkedBankPreview({...reg([]),closedYears:{'2024':{closedAt:'2024-12-01T00:00:00Z'}}},proposal));
});
test('bank queue respects existing source keys and deleted-row exclusions without changing finance arrays',()=>{
 const {ctx}=setup(),proposal=bankPreviewFixture().proposals[0],sourceKey=proposal.entry.previewRows[0].sourceKey;
 const deleted=ctx.checkedBankPreview({...reg([]),bankExclusions:{[sourceKey]:{direction:'credit'}}},proposal);
 assert.equal(deleted.previewRows[0].included,false);
 const record={id:'income-existing',date:'2024-01-02',amount:1000,company:'Example payer',bankSourceKeys:[sourceKey],countryCode:'UA',countryGroup:'Drittland'};
 const existing=ctx.checkedBankPreview({...reg([]),incomeRecords:[record]},proposal);
 assert.equal(existing.previewRows[0].matchId,'income-existing');assert.equal(existing.previewRows[0].included,false);
});
test('confirmed source keys preserve owner merchant and date edits when reviewing an overlapping bank file',()=>{
 const {ctx}=setup(),proposal=bankPreviewFixture().proposals[0],sourceKey=proposal.entry.previewRows[0].sourceKey;
 const record={id:'owner-row',date:'2024-01-01',amount:1000,company:'Owner merchant',category:'Owner category',bankSourceKeys:[sourceKey]};
 const before={...reg([]),incomeRecords:[record]};
 const linked={...proposal,entry:{...proposal.entry,previewRows:[{...proposal.entry.previewRows[0],matchId:record.id}]}};
 const result=ctx.checkedBankPreview(before,linked);
 assert.equal(result.previewRows[0].matchId,record.id);assert.equal(result.previewRows[0].included,false);
 assert.equal(result.previewRows[0].date,'2024-01-02');assert.equal(before.incomeRecords[0].company,'Owner merchant');
 assert.throws(()=>ctx.checkedBankPreview({...before,incomeRecords:[{...record,amount:900}]},linked));
 assert.throws(()=>ctx.checkedBankPreview({...before,incomeRecords:[{...record,bankSourceKeys:[]}]},linked));
});

test('old clean journal frees space before a real cache write and never uploads stale data',async()=>{
 const remote={...reg([row('remote')]),bankImports:[{previewRows:[{sourceKey:'example',description:'x'.repeat(12000)}]}]};
 const cached=reg([row('cached')]),storage=new Map(),key='steuerraum-cloud-test-journal-private%2Ffolder';
 storage.set('steuerraum-v1',JSON.stringify(cached));
 storage.set(key,JSON.stringify({version:2,path:'private/folder',pending:false,base:remote,local:remote}));
 storage.set('unrelated','keep');
 const s=server(remote),{ctx,node}=setup(s.fetch,{storage,quota:30000,persistToStorage:true});
 ctx.data=cached;await ctx.loadCloud();
 assert.equal(storage.has(key),false);assert.equal(storage.get('unrelated'),'keep');
 assert.equal(JSON.parse(storage.get('steuerraum-v1')).records[0].id,'remote');
 assert.equal(node('storage').textContent,'✓ Синхронізовано з OneDrive');assert.equal(s.writes.length,0);
});

test('legacy pending journal compacts atomically before restoring cache under a quota',()=>{
 const base={...reg([row('a')]),bankImports:[{previewRows:[{description:'x'.repeat(12000)}]}]};
 const local=clone(base);local.records[0].amount=1800;
 const storage=new Map(),key='steuerraum-cloud-test-journal-private%2Ffolder';
 storage.set('steuerraum-v1',JSON.stringify(reg([])));
 storage.set(key,JSON.stringify({version:2,path:'private/folder',pending:true,base,local}));
 storage.set('other-account-pending','untouched');
 const {ctx}=setup(undefined,{storage,quota:30000,persistToStorage:true});
 ctx.recoverJournal();
 assert.equal(ctx.data.records[0].amount,1800);assert.equal(vm.runInContext('baseData().records[0].amount',ctx),1000);
 assert.equal(JSON.parse(storage.get(key)).version,4);assert.ok(storage.get(key).length<14000);
 assert.equal(storage.get('other-account-pending'),'untouched');
 const restarted=setup(undefined,{storage,quota:30000,persistToStorage:true});
 restarted.ctx.recoverJournal();
 assert.equal(restarted.ctx.data.records[0].amount,1800);
 assert.equal(vm.runInContext('baseData().records[0].amount',restarted.ctx),1000);
});

test('compact pending journal restores three-way conflicts and cloud backup after restart',async()=>{
 const base=reg([row('a')]),local=reg([row('a',1800)]),remote=reg([row('a',1900)]);
 const first=setup();pending(first.ctx,local,base);first.ctx.remember();
 const s=server(remote),{ctx,node}=setup(s.fetch,{storage:first.storage});
 ctx.recoverJournal();await ctx.loadCloud();
 assert.equal(s.backups.length,1);assert.equal(s.backups[0].base.records[0].amount,1000);
 assert.equal(s.backups[0].local.records[0].amount,1800);assert.equal(s.writes.length,0);
 assert.equal(vm.runInContext('conflict',ctx),true);assert.equal(node('syncConflict').open,true);
});

test('compact pending journal retains a null baseline for legacy recovery',()=>{
 const first=setup();pending(first.ctx,reg([row('legacy')]));first.ctx.remember();
 const second=setup(undefined,{storage:first.storage});second.ctx.recoverJournal();
 assert.equal(second.ctx.data.records[0].id,'legacy');
 assert.equal(vm.runInContext('baseline',second.ctx),null);
});

test('sign-in initializes successfully with a full legacy clean journal and preserves account settings',async()=>{
 const remote={...reg([row('a')]),bankImports:[{previewRows:[{description:'x'.repeat(12000)}]}]};
 const storage=new Map(),key='steuerraum-cloud-test-journal-private%2Ffolder';
 storage.set('steuerraum-cloud-test','private/folder');
 storage.set('steuerraum-v1',JSON.stringify(remote));
 storage.set(key,JSON.stringify({version:2,path:'private/folder',pending:false,base:remote,local:remote}));
 const s=server(remote),{ctx,node}=setup(s.fetch,{storage,quota:30000,persistToStorage:true});
 ctx.data=remote;await ctx.init();
 assert.match(node('cloudIdentity').textContent,/Ви увійшли/);
 assert.equal(node('storage').textContent,'✓ Синхронізовано з OneDrive');
 assert.equal(storage.get('steuerraum-cloud-test'),'private/folder');
 assert.equal(storage.has(key),false);assert.equal(s.writes.length,0);
});

test('failed journal compaction preserves the entire existing pending journal',()=>{
 const base=reg([row('a')]),local=reg([row('a',1800)]),storage=new Map();
 const key='steuerraum-cloud-test-journal-private%2Ffolder',raw=JSON.stringify({version:2,path:'private/folder',pending:true,base,local});
 storage.set(key,raw);const {ctx}=setup(undefined,{storage});
 ctx.localStorage.setItem=()=>{const error=Error('quota');error.name='QuotaExceededError';throw error;};
 assert.throws(()=>ctx.recoverJournal(),/сховище браузера/);
 assert.equal(storage.get(key),raw);assert.equal(ctx.data.records.length,0);
});

test('unavailable cache is reported as local storage, without sign-in error, retry storm or cloud writes',async()=>{
 const s=server(reg([row('remote')])),{ctx,node,timers}=setup(s.fetch,{quota:1,persistToStorage:true});
 ctx.data=reg([row('local')]);await ctx.loadCloud();
 assert.equal(ctx.data.records[0].id,'local');assert.equal(s.writes.length,0);
 assert.match(node('storage').textContent,/сховище браузера/);
 assert.doesNotMatch(node('storage').textContent,/OneDrive|вхід/);
 assert.doesNotMatch(node('cloudAlert').textContent,/Ваші зміни збережені/);
 assert.equal(timers.some(t=>t.ms>=5000),false);
});
function expireCloudRequest(timers){const timer=timers.find(t=>t.ms===30000);assert.ok(timer,'a bounded request must be pending');timer.fn();}

test('stalled Graph fetch aborts, releases refresh and ignores a late response after retry',async()=>{
 const remote=reg([row('cloud')]),s=server(remote);let release,signal;
 const {ctx,node,timers}=setup(async(url,options)=>{
  if(!release){signal=options.signal;return new Promise(resolve=>{release=resolve;});}
  return s.fetch(url,options);
 });
 ctx.data=reg([row('local')]);const first=ctx.loadCloud();await flush();
 assert.equal(node('cloudLoad').disabled,true);expireCloudRequest(timers);await first;
 assert.equal(signal.aborted,true);assert.equal(node('cloudLoad').disabled,false);
 assert.equal(vm.runInContext('busy',ctx),false);assert.equal(vm.runInContext('activity',ctx),'');
 assert.match(node('cloudAlert').textContent,/30 секунд/);assert.equal(ctx.data.records[0].id,'local');
 assert.ok(timers.some(t=>t.ms===5000));await ctx.loadCloud();
 assert.equal(ctx.data.records[0].id,'cloud');
 release({ok:true,json:async()=>({id:'stale',eTag:'old',size:1,'@microsoft.graph.downloadUrl':'https://download.example/stale'})});
 await flush();assert.equal(ctx.data.records[0].id,'cloud');assert.equal(vm.runInContext('cloudFile',ctx),'file');
});

test('stalled download body is aborted without replacing local data or claiming sync',async()=>{
 const s=server(reg([row('remote')]));let signal,release;
 const {ctx,node,timers}=setup(async(url,options)=>{
  if(url.startsWith('https://download.example/')){
   signal=options.signal;return {ok:true,json:()=>new Promise(resolve=>{release=resolve;})};
  }
  return s.fetch(url,options);
 });
 ctx.data=reg([row('local')]);const loading=ctx.loadCloud();await flush();expireCloudRequest(timers);await loading;
 assert.equal(signal.aborted,true);assert.equal(node('cloudLoad').disabled,false);
 assert.equal(ctx.data.records[0].id,'local');assert.equal(vm.runInContext('baseline',ctx),null);
 release(reg([row('late')]));await flush();assert.equal(ctx.data.records[0].id,'local');
});

test('stalled silent sign-in is shared, exposes re-login and ignores late credentials',async()=>{
 const {ctx,node,timers}=setup();let release,calls=0;
 ctx.stalledToken=()=>{calls++;return new Promise(resolve=>{release=resolve;});};
 vm.runInContext('client.acquireTokenSilent=stalledToken',ctx);
 pending(ctx,reg([row('local')]));const loading=ctx.loadCloud();const another=assert.rejects(ctx.token(),/Microsoft/);
 await flush();assert.equal(calls,1);expireCloudRequest(timers);await Promise.all([loading,another]);
 assert.equal(node('cloudLogin').hidden,false);assert.equal(node('cloudLogin').disabled,false);
 assert.equal(vm.runInContext('needsReauth',ctx),true);assert.equal(vm.runInContext('dirty',ctx),true);
 assert.equal(timers.some(t=>t.ms===5000),false);
 release({accessToken:'LATE'});await flush();
 assert.equal(vm.runInContext('authReady',ctx),false);assert.equal(vm.runInContext('needsReauth',ctx),true);
 vm.runInContext("client.acquireTokenSilent=async()=>({accessToken:'FRESH'})",ctx);
 assert.equal(await ctx.token(),'FRESH');assert.equal(vm.runInContext('needsReauth',ctx),false);
});

test('timed out save rereads OneDrive before retry and does not upload the same change twice',async()=>{
 const base=reg([row('a')]),s=server(base);let signal,release;
 const {ctx,node,timers}=setup(async(url,options)=>{
  const response=await s.fetch(url,options);
  if(options?.method==='PUT'&&url.endsWith('/items/file/content')){
   signal=options.signal;return {ok:true,json:()=>new Promise(resolve=>{release=resolve;})};
  }
  return response;
 });
 pending(ctx,reg([row('a',1500)]),base);
 const saving=ctx.saveCloud();await flush();assert.equal(s.writes.length,1);expireCloudRequest(timers);await saving;
 assert.equal(signal.aborted,true);assert.equal(vm.runInContext('dirty',ctx),true);
 assert.equal(node('cloudSave').disabled,false);assert.notEqual(vm.runInContext('baseline',ctx),JSON.stringify(s.remote));
 await ctx.loadCloud();assert.equal(s.writes.length,1);assert.equal(vm.runInContext('dirty',ctx),false);
 release({id:'file',eTag:'late'});await flush();assert.notEqual(vm.runInContext('etag',ctx),'late');
});

test('empty Graph deletion responses finish without trying to decode JSON or keeping a timer',async()=>{
 const {ctx,timers}=setup(async()=>({ok:true,status:204,json:async()=>{throw Error('empty body');}}));
 await ctx.graph('/me/drive/items/example',{method:'DELETE'});assert.equal(timers.length,0);
});
test('folder paths encode special characters and reject traversal',()=>{const {ctx}=setup();assert.equal(vm.runInContext("configuredPath='Some Folder/Taxes';filePath()",ctx),'/me/drive/root:/Some%20Folder/Taxes/register-2025.json');assert.throws(()=>vm.runInContext("pathParts('a/../b')",ctx));});
test('Graph requests use authenticated fixed origin',async()=>{let call;const {ctx}=setup(async(url,options)=>{call={url,options};return{ok:true,json:async()=>({})};});await ctx.graph('/me/drive');assert.equal(call.url,'https://graph.microsoft.com/v1.0/me/drive');assert.equal(call.options.headers.Authorization,'Bearer TEST');});
test('stale pending flag clears automatically when local data equals OneDrive',async()=>{const data=reg([row('a')]),s=server(data),{ctx,storage}=setup(s.fetch);pending(ctx,data);storage.set('steuerraum-cloud-test-dirty','1');await ctx.loadCloud();assert.equal(vm.runInContext('dirty',ctx),false);assert.equal(storage.has('steuerraum-cloud-test-dirty'),false);assert.equal(s.writes.length,0);assert.equal(s.backups.length,0);});
test('legacy differing versions get automatic cloud backup and concrete conflict',async()=>{const remote=reg([row('a',2000)]),s=server(remote),{ctx,node}=setup(s.fetch);pending(ctx,reg([row('a',1500)]));await ctx.saveCloud();assert.equal(s.backups.length,1);assert.equal(s.backups[0].local.records[0].amount,1500);assert.equal(s.backups[0].remote.records[0].amount,2000);assert.equal(s.writes.length,0);assert.equal(ctx.data.records[0].amount,1500);assert.equal(vm.runInContext('conflict',ctx),true);assert.equal(node('syncConflict').open,true);assert.match(node('syncConflicts').innerHTML,/1500/);assert.doesNotMatch(node('cloudStatus').textContent,/JSON/);});
test('automatic recovery preserves cloud additions alongside unrelated local edits',async()=>{const base=reg([row('a')]),local=clone(base),remote=clone(base);local.records[0].amount=1500;remote.records.push(row('b'));const s=server(remote),{ctx}=setup(s.fetch);pending(ctx,local,base);await ctx.saveCloud();assert.equal(s.backups.length,1);assert.equal(s.writes.length,1);assert.equal(s.remote.records.length,2);assert.equal(s.remote.records[0].amount,1500);assert.equal(vm.runInContext('dirty',ctx),false);assert.equal(s.calls.find(c=>c.options.method==='PUT'&&c.url.endsWith('/items/file/content')).options.headers['If-Match'],'v1');});
test('confirmed save keeps the baseline in memory and removes the redundant clean journal',async()=>{const base=reg([row('a')]),local=reg([row('a',1700)]),s=server(base),{ctx,storage}=setup(s.fetch);pending(ctx,local,base);await ctx.saveCloud();assert.equal(storage.has(vm.runInContext('journalKey()',ctx)),false);assert.equal(storage.has('steuerraum-cloud-test-dirty'),false);assert.equal(vm.runInContext('baseData().records[0].amount',ctx),1700);assert.equal(vm.runInContext('dirty',ctx),false);});
test('pending journal restores data and baseline after restart',()=>{const {ctx,storage}=setup();const key=vm.runInContext('journalKey()',ctx);storage.set(key,JSON.stringify({version:2,path:'private/folder',pending:true,base:reg([row('a')]),local:reg([row('a',1500)])}));ctx.recoverJournal();assert.equal(ctx.data.records[0].amount,1500);assert.equal(vm.runInContext('baseData().records[0].amount',ctx),1000);assert.equal(vm.runInContext('recoveryPending',ctx),true);});
test('network failure preserves pending changes and schedules automatic retry',async()=>{const {ctx,node,timers}=setup(async()=>{throw Error('offline');});pending(ctx,reg([row('a')]));await ctx.saveCloud();assert.equal(ctx.data.records[0].id,'a');assert.equal(vm.runInContext('dirty',ctx),true);assert.ok(timers.some(t=>t.ms>=5000));assert.equal(node('cloudAlert').hidden,false);assert.doesNotMatch(node('storage').className,/isConnected/);});
test('failed recovery backup prevents any register replacement or upload',async()=>{const s=server(reg([row('a',2000)]));s.failBackup=true;const {ctx}=setup(s.fetch);pending(ctx,reg([row('a',1500)]));await ctx.saveCloud();assert.equal(s.writes.length,0);assert.equal(ctx.data.records[0].amount,1500);assert.equal(vm.runInContext('conflict',ctx),false);});
test('If-Match race rereads remote and merges rather than overwriting new entries',async()=>{const base=reg([row('a')]),s=server(base);s.race=true;const {ctx}=setup(s.fetch);pending(ctx,reg([row('a',1500)]),base);await ctx.saveCloud();assert.equal(s.remote.records.length,2);assert.equal(s.remote.records.find(r=>r.id==='racing').amount,1000);assert.equal(s.remote.records.find(r=>r.id==='a').amount,1500);assert.equal(vm.runInContext('dirty',ctx),false);});
test('edits made during upload remain pending instead of being marked saved',async()=>{const base=reg([row('a')]),s=server(base);let ctx;const fetch=async(url,options)=>{if(options?.method==='PUT'&&url.endsWith('/items/file/content')){ctx.persist(reg([row('a',1800)]));}return s.fetch(url,options);};const env=setup(fetch);ctx=env.ctx;pending(ctx,reg([row('a',1500)]),base);await ctx.saveCloud();assert.equal(s.remote.records[0].amount,1500);assert.equal(ctx.data.records[0].amount,1800);assert.equal(vm.runInContext('dirty',ctx),true);});
test('closed-year changes never silently merge into a closed cloud period',async()=>{const base=reg([row('a')]),remote=clone(base);remote.closedYears={'2024':{closedAt:'2025-01-01T00:00:00Z'}};const s=server(remote),{ctx,node}=setup(s.fetch);pending(ctx,reg([row('a',1500)]),base);await ctx.saveCloud();assert.equal(s.writes.length,0);assert.equal(s.backups.length,1);assert.equal(vm.runInContext('conflict',ctx),true);assert.match(node('syncConflicts').innerHTML,/закритий/);});
test('signed-in confirmed state shows sync indicator and hides login',()=>{const {ctx,node}=setup();vm.runInContext("cloudFile='file';baseline=JSON.stringify(data);lastCloudEvent={kind:'load',at:new Date()};controls()",ctx);assert.equal(node('cloudLogin').hidden,true);assert.equal(node('cloudLogout').hidden,false);assert.match(node('cloudIdentity').textContent,/Ви увійшли.*test@example.org/);assert.equal(node('storage').textContent,'✓ Синхронізовано з OneDrive');});
test('signed-out local copy never claims cloud sync',()=>{const {ctx,node}=setup();vm.runInContext("cloudAccount=null;authReady=false;cloudFile=null;controls()",ctx);assert.equal(node('cloudLogin').hidden,false);assert.match(node('storage').textContent,/Лише локальна копія/);});
test('expired session exposes re-login and retains changes',async()=>{const {ctx,node}=setup();vm.runInContext("client.acquireTokenSilent=async()=>{throw new InteractionRequiredAuthError('expired')}",ctx);await assert.rejects(ctx.token());assert.equal(node('cloudLogin').hidden,false);assert.equal(node('storage').textContent,'Потрібен повторний вхід');});
test('initialization automatically recovers old pending marker',async()=>{const data=reg([row('a')]),s=server(data),{ctx,storage}=setup(s.fetch);ctx.data=data;storage.set('steuerraum-cloud-test','private/folder');storage.set('steuerraum-cloud-test-dirty','1');await ctx.init();assert.equal(vm.runInContext('dirty',ctx),false);assert.equal(s.writes.length,0);});

test('choosing a concrete conflict merges and saves without manual backup files',async()=>{const base=reg([row('a')]),s=server(reg([row('a',2000)])),{ctx,node}=setup(s.fetch);pending(ctx,reg([row('a',1500)]),base);await ctx.saveCloud();ctx.document.querySelectorAll=()=>[{value:'local',dataset:{syncChoice:'0'}}];await node('syncResolve').onclick();assert.equal(s.remote.records[0].amount,1500);assert.equal(vm.runInContext('dirty',ctx),false);assert.equal(vm.runInContext('conflict',ctx),false);assert.equal(node('syncConflict').open,false);});
test('conflict resolution rereads OneDrive and preserves changes made meanwhile',async()=>{const base=reg([row('a')]),s=server(reg([row('a',2000)])),{ctx,node}=setup(s.fetch);pending(ctx,reg([row('a',1500)]),base);await ctx.saveCloud();s.remote.records.push(row('added-later'));s.etag='newer';ctx.document.querySelectorAll=()=>[{value:'local',dataset:{syncChoice:'0'}}];await node('syncResolve').onclick();assert.equal(s.remote.records.length,2);assert.equal(s.remote.records[0].amount,1500);assert.equal(s.remote.records[1].id,'added-later');});
test('permission errors preserve local data without a retry storm',async()=>{const {ctx,timers}=setup(async()=>({ok:false,status:403}));pending(ctx,reg([row('a')]));await ctx.saveCloud();assert.equal(ctx.data.records.length,1);assert.equal(timers.length,0);});
test('journal does not restore pending changes from another configured folder',()=>{const {ctx,storage}=setup();storage.set(vm.runInContext('journalKey()',ctx),JSON.stringify({path:'other/folder',pending:true,local:reg([row('private-other')])}));assert.throws(()=>ctx.recoverJournal(),/папку/);assert.equal(ctx.data.records.length,0);});

test('INBOX inspection follows authenticated pagination and counts only a complete listing',async()=>{const states=[],calls=[];const {ctx}=setup(async(url)=>{calls.push(url);return {ok:true,json:async()=>calls.length===1?{value:[{id:'one',name:'2024-01-01_Example.pdf'}],'@odata.nextLink':'https://graph.microsoft.com/v1.0/me/drive/items/inbox/children?$skiptoken=next'}:{value:[{id:'two',name:'2024-01-01_Example.txt'}]}};});ctx.setInboxAuditState=state=>states.push(state);await ctx.refreshInboxAudit();assert.equal(calls.length,2);assert.ok(calls.every(url=>url.startsWith('https://graph.microsoft.com/v1.0/')));assert.equal(states.at(-1).status,'ready');assert.equal(states.at(-1).items.length,2);});
test('failed INBOX inspection reports error and leaves the register untouched',async()=>{const states=[];const {ctx}=setup(async()=>({ok:false,status:503}));ctx.setInboxAuditState=state=>states.push(state);const before=JSON.stringify(ctx.data);await ctx.refreshInboxAudit();assert.equal(states.at(-1).status,'error');assert.equal(JSON.stringify(ctx.data),before);});
test('INBOX inspection rejects next-page links outside Microsoft Graph',async()=>{const states=[];let calls=0;const {ctx}=setup(async()=>{calls++;return {ok:true,json:async()=>({value:[],'@odata.nextLink':'https://example.org/unsafe'})};});ctx.setInboxAuditState=state=>states.push(state);await ctx.refreshInboxAudit();assert.equal(calls,1);assert.equal(states.at(-1).status,'error');});

test('bank upload queues the private file and period without manufacturing expenses and skips the same file twice',async()=>{let remote=reg([row('a')]),tag='v1';const uploads=[];const {ctx}=setup(async(url,options={})=>{const json=value=>({ok:true,json:async()=>clone(value)});if(url.startsWith('https://download.example/'))return json(remote);if(url.includes('/INBOX:/children'))return json({value:[]});if(url.endsWith('/INBOX'))return json({id:'inbox'});if(options.method==='PUT'&&url.includes('/items/inbox:')){uploads.push(url);return json({id:url.includes('.txt:')?'manifest':'source',webUrl:'https://example.org/statement'});}if(options.method==='PUT'&&url.endsWith('/items/file/content')){remote=JSON.parse(options.body);tag+='n';return json({id:'file',eTag:tag});}return json({id:'file',eTag:tag,size:100,'@microsoft.graph.downloadUrl':'https://download.example/register'});});ctx.crypto.subtle={digest:async()=>new Uint8Array(32).fill(1).buffer};const file={name:'example.csv',size:10,type:'text/csv',arrayBuffer:async()=>new ArrayBuffer(10)},period={year:'2024'};const first=await ctx.window.uploadSteuerraumBank(file,period);assert.equal(first.duplicate,false);assert.equal(remote.records.length,1);assert.equal(remote.bankImports.length,1);assert.equal(remote.bankImports[0].status,'queued');assert.equal(remote.bankImports[0].coveredThrough,null);assert.equal(remote.bankImports[0].periodBasis,'pending');assert.equal(uploads.length,2);const duplicate=await ctx.window.uploadSteuerraumBank(file,period);assert.equal(duplicate.duplicate,true);assert.equal(uploads.length,2);});
test('bank upload does not accept unsupported files or oversized documents',async()=>{const {ctx}=setup();await assert.rejects(ctx.window.uploadSteuerraumBank({name:'bad.exe',size:1},{}));await assert.rejects(ctx.window.uploadSteuerraumBank({name:'huge.pdf',size:21*1024*1024},{}));});

test('typed insurance and tax uploads maintain separate private queues even for the same source file',async()=>{let remote=reg([row('a')]),tag='v1';const manifests=[];const {ctx}=setup(async(url,options={})=>{const result=value=>({ok:true,json:async()=>clone(value)});if(url.startsWith('https://download.example/'))return result(remote);if(url.includes('/INBOX:/children'))return result({value:[]});if(url.endsWith('/INBOX'))return result({id:'inbox'});if(options.method==='PUT'&&url.includes('/items/inbox:')){if(url.includes('.txt:'))manifests.push(options.body);return result({id:'source-'+manifests.length,webUrl:'https://example.org/statement'});}if(options.method==='PUT'&&url.endsWith('/items/file/content')){remote=JSON.parse(options.body);tag+='n';return result({id:'file',eTag:tag});}return result({id:'file',eTag:tag,size:100,'@microsoft.graph.downloadUrl':'https://download.example/register'});});ctx.crypto.subtle={digest:async()=>new Uint8Array(32).fill(1).buffer};const file={name:'example.csv',size:10,type:'text/csv',arrayBuffer:async()=>new ArrayBuffer(10)};await ctx.window.uploadSteuerraumBank(file,{year:'2024',ledger:'insurance'});await ctx.window.uploadSteuerraumBank(file,{year:'2024',ledger:'tax'});assert.equal(remote.records.length,1);assert.equal(remote.bankImports.length,2);assert.equal(remote.bankImports[0].importType,'insurance');assert.equal(remote.bankImports[1].importType,'tax');assert.ok(manifests[0].includes('insurance_statement'));assert.ok(manifests[1].includes('tax_payment_statement'));});

test('same statement can queue another scope but same scope is deduplicated and manifest preserves scope',async()=>{let remote=reg([]),tag='v1';const manifests=[];const {ctx}=setup(async(url,options={})=>{const result=value=>({ok:true,json:async()=>clone(value)});if(url.startsWith('https://download.example/'))return result(remote);if(url.includes('/INBOX:/children'))return result({value:[]});if(url.endsWith('/INBOX'))return result({id:'inbox'});if(options.method==='PUT'&&url.includes('/items/inbox:')){if(url.includes('.txt:'))manifests.push(options.body);return result({id:'source-'+manifests.length,webUrl:'https://example.org/statement'});}if(options.method==='PUT'&&url.endsWith('/items/file/content')){remote=JSON.parse(options.body);tag+='n';return result({id:'file',eTag:tag});}return result({id:'file',eTag:tag,size:100,'@microsoft.graph.downloadUrl':'https://download.example/register'});});ctx.crypto.subtle={digest:async()=>new Uint8Array(32).fill(1).buffer};const file={name:'example.xlsx',size:10,type:'text/csv',arrayBuffer:async()=>new ArrayBuffer(10)};await ctx.window.uploadSteuerraumBank(file,{unassigned:true,scope:'income'});assert.equal((await ctx.window.uploadSteuerraumBank(file,{unassigned:true,scope:'income'})).duplicate,true);await ctx.window.uploadSteuerraumBank(file,{unassigned:true,scope:'expenses'});assert.equal(remote.bankImports.length,2);assert.equal(remote.bankImports[0].importScope,'income');assert.equal(remote.bankImports[1].importScope,'expenses');assert.equal(remote.records.length,0);assert.ok(manifests[0].includes('"importScope": "income"'));assert.ok(manifests[1].includes('"importScope": "expenses"'));});

test('central CSV upload returns a ready preview immediately and keeps financial records unchanged',async()=>{let remote=reg([row('existing')]),tag='v1',uploads=0,parseCalls=0;const {ctx}=setup(async(url,options={})=>{const result=value=>({ok:true,json:async()=>clone(value)});if(url.startsWith('https://download.example/'))return result(remote);if(url.includes('/INBOX:/children'))return result({value:[]});if(url.endsWith('/INBOX'))return result({id:'inbox'});if(options.method==='PUT'&&url.includes('/items/inbox:')){uploads++;return result({id:'source-'+uploads,webUrl:'https://example.org/statement'});}if(options.method==='PUT'&&url.endsWith('/items/file/content')){remote=JSON.parse(options.body);tag+='n';return result({id:'file',eTag:tag});}return result({id:'file',eTag:tag,size:100,'@microsoft.graph.downloadUrl':'https://download.example/register'});});
ctx.window.SteuerraumBank={parse:async(bytes,options)=>{parseCalls++;assert.equal(options.register.records.length,1);return {year:'2025',periodFrom:'2025-01-01',coveredThrough:'2025-12-31',periodBasis:'statement',status:'needs_review',reviewStage:'allocation',previewRows:[{sourceKey:'a'.repeat(64),date:'2025-02-03',amount:10000,direction:'credit',ledger:'income',included:true}]};}};ctx.crypto.subtle={digest:async()=>new Uint8Array(32).fill(1).buffer};const file={name:'example.csv',size:10,type:'text/csv',arrayBuffer:async()=>new ArrayBuffer(10)};
const ready=await ctx.window.uploadSteuerraumBank(file,{unassigned:true,scope:'income'});assert.equal(ready.entry.previewRows.length,1);assert.equal(ready.entry.status,'needs_review');assert.equal(ready.entry.year,'2025');assert.equal(remote.records.length,1);assert.equal(remote.bankImports[0].importScope,'income');assert.equal(uploads,2);assert.equal(parseCalls,1);const duplicate=await ctx.window.uploadSteuerraumBank(file,{unassigned:true,scope:'income'});assert.equal(duplicate.duplicate,true);assert.equal(uploads,2);
});

test('notice PDF uploads only private source and review queue, without creating cash payments',async()=>{let remote=reg([]),tag='v1',uploads=0,manifest='';const {ctx}=setup(async(url,options={})=>{const result=value=>({ok:true,json:async()=>clone(value)});if(url.startsWith('https://download.example/'))return result(remote);if(url.includes('/INBOX:/children'))return result({value:[]});if(url.endsWith('/INBOX'))return result({id:'inbox'});if(options.method==='PUT'&&url.includes('/items/inbox:')){uploads++;if(url.includes('.txt:'))manifest=options.body;return result({id:'source-'+uploads,webUrl:'https://example.org/private-notice'});}if(options.method==='PUT'&&url.endsWith('/items/file/content')){remote=JSON.parse(options.body);tag+='n';return result({id:'file',eTag:tag});}return result({id:'file',eTag:tag,size:100,'@microsoft.graph.downloadUrl':'https://download.example/register'});});ctx.SteuerraumPlanning={validateNotices:n=>n};ctx.crypto.subtle={digest:async()=>new Uint8Array(32).fill(2).buffer};const file={name:'example-decision.pdf',size:10,type:'application/pdf',arrayBuffer:async()=>new ArrayBuffer(10)},hints={hintType:'insurance',hintYear:'2026'};const result=await ctx.window.uploadSteuerraumNotice(file,hints);assert.equal(result.entry.status,'queued');assert.equal(result.entry.hintType,'insurance');assert.equal(remote.records.length,0);assert.equal(remote.taxPaymentRecords,undefined);assert.equal(remote.insuranceRecords,undefined);assert.equal(remote.noticeImports.length,1);assert.ok(manifest.includes('obligation_notice'));assert.ok(manifest.includes('Do not create actual payments'));assert.equal((await ctx.window.uploadSteuerraumNotice(file,hints)).duplicate,true);assert.equal(uploads,2);});

test('a removed draft does not prevent uploading the same file again',async()=>{let remote={...reg([]),bankImports:[{id:'removed',year:'2024',status:'cancelled',sourceHash:'01'.repeat(32),importScope:'all',uploadedAt:'2024-01-01T00:00:00Z',periodFrom:null,coveredThrough:null}]},tag='v1';const {ctx}=setup(async(url,options={})=>{const result=value=>({ok:true,json:async()=>clone(value)});if(url.startsWith('https://download.example/'))return result(remote);if(url.includes('/INBOX:/children'))return result({value:[]});if(url.endsWith('/INBOX'))return result({id:'inbox'});if(options.method==='PUT'&&url.includes('/items/inbox:'))return result({id:'new-source',webUrl:'https://example.org/statement'});if(options.method==='PUT'&&url.endsWith('/items/file/content')){remote=JSON.parse(options.body);tag+='n';return result({id:'file',eTag:tag});}return result({id:'file',eTag:tag,size:100,'@microsoft.graph.downloadUrl':'https://download.example/register'});});ctx.crypto.subtle={digest:async()=>new Uint8Array(32).fill(1).buffer};const result=await ctx.window.uploadSteuerraumBank({name:'example.xlsx',size:10,type:'application/octet-stream',arrayBuffer:async()=>new ArrayBuffer(10)},{unassigned:true,scope:'all'});assert.equal(result.duplicate,false);assert.equal(remote.bankImports.length,2);assert.equal(remote.bankImports[0].status,'cancelled');assert.equal(remote.bankImports[1].status,'queued');assert.equal(remote.records.length,0);});

test('a partially posted statement allows a fresh allocation of the same file without posting financial rows',async()=>{let remote={...reg([]),bankImports:[{id:'removed',year:'2024',status:'completed',selectedSourceKeys:[],previewRows:[{sourceKey:'a'.repeat(64),direction:'debit',ledger:'expense'}],sourceHash:'01'.repeat(32),importScope:'all',uploadedAt:'2024-01-01T00:00:00Z',periodFrom:'2024-01-01',coveredThrough:'2024-12-31'}]},tag='v1';const {ctx}=setup(async(url,options={})=>{const result=value=>({ok:true,json:async()=>clone(value)});if(url.startsWith('https://download.example/'))return result(remote);if(url.includes('/INBOX:/children'))return result({value:[]});if(url.endsWith('/INBOX'))return result({id:'inbox'});if(options.method==='PUT'&&url.includes('/items/inbox:'))return result({id:'new-source',webUrl:'https://example.org/statement'});if(options.method==='PUT'&&url.endsWith('/items/file/content')){remote=JSON.parse(options.body);tag+='n';return result({id:'file',eTag:tag});}return result({id:'file',eTag:tag,size:100,'@microsoft.graph.downloadUrl':'https://download.example/register'});});ctx.crypto.subtle={digest:async()=>new Uint8Array(32).fill(1).buffer};const result=await ctx.window.uploadSteuerraumBank({name:'example.xlsx',size:10,type:'application/octet-stream',arrayBuffer:async()=>new ArrayBuffer(10)},{unassigned:true,scope:'all'});assert.equal(result.duplicate,false);assert.equal(remote.bankImports.length,2);assert.equal(remote.bankImports[0].status,'completed');assert.equal(remote.bankImports[1].status,'queued');assert.equal(remote.records.length,0);});

function attachmentScenario(){
const income={id:'payment',date:'2026-01-20',company:'Example Services',description:'Invoice A1',amount:12300,countryCode:'DE',countryGroup:'Deutschland',links:[]};
const item={id:'attachment-doc',ledger:'income',status:'matched',recordId:'payment',fileItemId:'doc',fileName:'Example.pdf',fileHash:'quickxor:synthetic',fileSize:12,documentUrl:'https://example.sharepoint.com/sites/test/_layouts/15/Doc.aspx?sourcedoc=%7B11111111-1111-1111-1111-111111111111%7D',invoice:{number:'A1',date:'2026-01-10',amount:12300,countryCode:'DE'},expected:{date:income.date,company:income.company,description:income.description,amount:income.amount,countryCode:'DE'}};
const batch={version:1,id:'batch',items:[item]},s=server({...reg([]),incomeRecords:[income]});s.moves=0;s.badHash=false;const original=s.fetch;
s.fetch=async(url,options={})=>{
const response=(value,status=200)=>({ok:status<400,status,json:async()=>clone(value)});
if(url.endsWith('/invoice-attachments.json'))return response({size:100,'@microsoft.graph.downloadUrl':'https://download.example/attachments'});
if(url==='https://download.example/attachments')return response(batch);
if(url.includes('/items/doc?')&&url.includes('sharepointIds'))return response({id:'doc',name:'Example.pdf',size:12,file:{hashes:{quickXorHash:s.badHash?'changed':'synthetic'}},sharepointIds:{siteUrl:'https://example.sharepoint.com/sites/test',listItemUniqueId:'11111111-1111-1111-1111-111111111111'}});
if(url.endsWith('/items/doc')&&options.method==='PATCH'){assert.equal(s.remote.incomeRecords[0].links.length,1);assert.equal(s.remote.inboxProcessingLog[0].status,'attached');s.moves++;return response({id:'doc'});}
if(url.includes('/items/doc?')&&url.includes('parentReference'))return response({id:'doc',parentReference:{id:'month'}});
if(url.endsWith('/me/drive/root:/private/folder'))return response({id:'root'});
if(url.includes('/items/root/children'))return response({value:[{id:'year',name:'2026',folder:{}}]});
if(url.includes('/items/year/children'))return response({value:[{id:'kind',name:'Інвойси',folder:{}}]});
if(url.includes('/items/kind/children'))return response({value:[{id:'month',name:'01',folder:{}}]});
return original(url,options);
};const env=setup(s.fetch);return {...env,s,batch};
}
test('invoice attachments use recovery, conditional registry writes and verified journal before monthly archive; repeat does not duplicate income',async()=>{
const {ctx,s}=attachmentScenario();const result=await ctx.window.applySteuerraumInvoiceAttachments();assert.equal(result.warning,false);assert.equal(s.remote.incomeRecords.length,1);assert.equal(s.remote.incomeRecords[0].links.length,1);assert.equal(s.backups.length,1);assert.equal(s.moves,1);assert.ok(s.calls.filter(c=>c.options.method==='PUT'&&c.url.endsWith('/items/file/content')).every(c=>c.options.headers['If-Match']));
await ctx.window.applySteuerraumInvoiceAttachments();assert.equal(s.remote.incomeRecords.length,1);assert.equal(s.remote.incomeRecords[0].links.length,1);assert.equal(s.remote.inboxProcessingLog.length,1);
});
test('changed document, failed backup or failed register save never archive files or claim a confirmed attachment',async()=>{
for(const flag of ['badHash','failBackup','failPut']){const {ctx,s}=attachmentScenario();s[flag]=true;await assert.rejects(ctx.window.applySteuerraumInvoiceAttachments());assert.equal(s.moves,0);assert.equal(s.remote.incomeRecords[0].links.length,0);assert.ok(!s.remote.inboxProcessingLog?.some(l=>l.status==='attached'));}
});

test('expense archive converts existing paths to stable file links before moving month folders and leaves private unrelated links alone',async()=>{
const {ctx,s}=attachmentScenario(),old='https://example.sharepoint.com/sites/test/Documents/private/folder/2025/01%20%E2%80%94%20January/expense.pdf';
s.remote.records=[{...row('expense'),date:'2025-01-20',links:[{name:'Expense.pdf',url:old}]}];
const original=ctx.fetch;ctx.fetch=async(url,options={})=>{
const reply=value=>({ok:true,json:async()=>clone(value)});
if(url.includes('expense.pdf?'))return reply({id:'expense-doc',file:{},sharepointIds:{siteUrl:'https://example.sharepoint.com/sites/test',listItemUniqueId:'22222222-2222-2222-2222-222222222222'}});
if(url.includes('/items/root/children'))return reply({value:[{id:'year-old',name:'2025',folder:{}},{id:'year',name:'2026',folder:{}}]});
if(url.includes('/items/year-old/children'))return reply({value:[{id:'old-month',name:'01 — January',folder:{}},{id:'receipts',name:'Рахунки',folder:{}}]});
if(url.endsWith('/items/old-month')&&options.method==='PATCH'){assert.ok(s.remote.records[0].links[0].url.includes('Doc.aspx'));assert.equal(s.remote.records[0].links[0].driveItemId,'expense-doc');s.monthMoved=true;return reply({id:'old-month'});}
if(url.includes('/items/old-month?'))return reply({parentReference:{id:'receipts'}});
return original(url,options);
};
const result=await ctx.window.applySteuerraumInvoiceAttachments();assert.equal(result.warning,false);assert.equal(s.monthMoved,true);assert.equal(s.remote.records[0].amount,1000);assert.equal(s.remote.records[0].links.length,1);assert.ok(s.remote.records[0].links[0].url.includes('22222222'));assert.equal(ctx.expenseArchivePath('https://public.example/unrelated.pdf'),null);
});


test('missing document report refresh replaces resolved rows and excludes other ledgers and statement attachments',async()=>{
 const before=reg([
  {...row('linked'),links:[{url:'https://example.org/linked.pdf'}]},
  {...row('bank'),date:'2025-01-01',description:'Payment IBAN DE12 3456 7890 1234 5678 90',bankAccountKey:'private',links:[{url:'https://example.org/statement.pdf'}]},
  {...row('candidate'),date:'2025-01-02',company:'Test Vendor'},
 ]);
 before.bankImports=[{sourceFileItemId:'statement',sourceUrl:'https://example.org/statement.pdf'}];
 before.incomeRecords=[row('income')];
 let remote=before,version='register-v1',exportVersion='export-v1';
 const exports=[];
 const {ctx}=setup(async(url,options={})=>{
  const response=(value,status=200)=>({ok:status<400,status,json:async()=>clone(value)});
  if(url==='https://download.example/register')return response(remote);
  if(url.endsWith('/register-2025.json'))return response({id:'register',eTag:version,size:100,'@microsoft.graph.downloadUrl':'https://download.example/register'});
  if(url.endsWith('/register-2025.json?$select=id,eTag'))return response({id:'register',eTag:version});
  if(url.includes('/INBOX:/children'))return response({value:[
   {id:'candidate-file',file:{},name:'2025-01-03_Test_Vendor_10.00EUR.pdf',webUrl:'https://example.org/candidate.pdf'},
   {id:'statement',file:{},name:'2025-01-01_Example_10.00EUR.pdf',webUrl:'https://example.org/statement.pdf'},
  ]});
  if(url.includes(':/children'))return response({value:[]});
  if(url.endsWith('/missing-expense-documents.json?$select=id,eTag,file'))return response({id:'export',eTag:exportVersion,file:{}});
  if(url.endsWith('/items/export/content')&&options.method==='PUT'){
   assert.equal(options.headers['If-Match'],exportVersion);
   exports.push(JSON.parse(options.body));
   exportVersion+='n';
   return response({id:'export',eTag:exportVersion});
  }
  throw Error('Unexpected request: '+url);
 });
 await ctx.refreshMissingExpenseDocuments();
 assert.deepEqual(exports[0].summary,{total:3,withDocuments:1,withoutDocuments:2,uploadedUnlinked:1});
 assert.equal(exports[0].summaryByYear['2025'].withoutDocuments,2);
 const bank=exports[0].transactions.find(x=>x.transactionId==='bank');
 assert.equal(bank.documentStatus,'missing');
 assert.equal(bank.source,'bank_account');
 assert.doesNotMatch(JSON.stringify(bank),/DE12|private|statement\.pdf/);
 const candidate=exports[0].transactions.find(x=>x.transactionId==='candidate');
 assert.equal(candidate.documentStatus,'uploaded_unlinked');
 assert.equal(candidate.candidateDocuments[0].itemId,'candidate-file');
 assert.equal(candidate.amountCents,1000);
 assert.equal(candidate.currency,'EUR');
 assert.ok(Number.isFinite(Date.parse(exports[0].lastSuccessfulSyncAt)));
 version='register-v2';
 remote={...before,records:before.records.map(r=>r.id==='candidate'?{...r,links:[{url:'https://example.org/candidate.pdf'}]}:r)};
 await ctx.refreshMissingExpenseDocuments();
 assert.deepEqual(exports[1].transactions.map(row=>row.transactionId),['bank']);
 assert.equal(exports[1].summary.withDocuments,2);
 assert.equal(exports.length,2);
});

test('missing document report rereads the register before publishing a superseded snapshot',async()=>{
 let reads=0, writes=0;
 const {ctx}=setup(async(url,options={})=>{
  const response=(value,status=200)=>({ok:status<400,status,json:async()=>clone(value)});
  if(url==='https://download.example/register')return response(reg([row(reads===1?'old':'current')]));
  if(url.endsWith('/register-2025.json'))return response({id:'register',eTag:'v'+(++reads),size:100,'@microsoft.graph.downloadUrl':'https://download.example/register'});
  if(url.endsWith('/register-2025.json?$select=id,eTag'))return response({id:'register',eTag:'v2'});
  if(url.includes(':/children'))return response({value:[]});
  if(url.endsWith('/missing-expense-documents.json?$select=id,eTag,file'))return response({},404);
  if(url.includes('/missing-expense-documents.json:/content')&&options.method==='PUT'){
   writes++;
   assert.equal(options.headers['If-None-Match'],'*');
   assert.deepEqual(JSON.parse(options.body).transactions.map(row=>row.transactionId),['current']);
   return response({id:'export',eTag:'created'});
  }
  throw Error('Unexpected request: '+url);
 });
 await ctx.refreshMissingExpenseDocuments();
 assert.equal(reads,2);
 assert.equal(writes,1);
});


test('verified receipts can cover two expenses or share one expense without changing the ledger',()=>{
 const {ctx}=setup();
 const a={itemId:'first',hash:'first-hash',url:'https://tenant.sharepoint.com/first.pdf',name:'first.pdf',date:'2024-01-02'};
 const b={itemId:'second',hash:'second-hash',url:'https://tenant.sharepoint.com/second.pdf',name:'second.pdf',date:'2024-01-02'};
 const c={itemId:'both',hash:'shared-hash',url:'https://tenant.sharepoint.com/both.pdf',name:'both.pdf',date:'2024-01-02'};
 const data={...reg([row('split'),row('part-1'),row('part-2'),row('unrelated')]),incomeRecords:[row('income')]};
 const target=record=>({id:record.id,amount:record.amount,date:record.date,company:record.company});
 const groups=[{targets:[target(data.records[0])],documents:[a,b]},
  {targets:data.records.slice(1,3).map(target),documents:[c]}];
 assert.equal(groups.every(group=>ctx.eligibleExpenseReceiptGroup(data,group)),true);
 const apply=(register,group)=>ctx.appendExpenseReceiptGroup(register,group,'2024-01-03T00:00:00Z');
 const next=clone(groups.reduce(apply,data));
 assert.deepEqual(next.records.map(r=>r.links.length),[2,1,1,0]);
 assert.deepEqual(next.records.map(({links,...record})=>record),data.records.map(({links,...record})=>record));
 assert.deepEqual(next.incomeRecords,data.incomeRecords);
 assert.equal(next.inboxProcessingLog.length,4);
 assert.deepEqual(clone(groups.reduce(apply,next)),next);
 const removed={...next,records:next.records.map(r=>r.id==='part-1'?{...r,links:[]}:r)};
 assert.equal(ctx.eligibleExpenseReceiptGroup(removed,groups[1]),false);
 const mismatched={...data,records:data.records.map(r=>r.id==='split'?{...r,amount:1001}:r)};
 assert.equal(ctx.eligibleExpenseReceiptGroup(mismatched,groups[0]),false);
});


test('INBOX requests the private PDF metadata and preserves the financial fields of income payments',async()=>{
 const {ctx}=setup(async url=>{
  assert.match(url,/\$select=id,name,size,file,parentReference,sharepointIds,webUrl,eTag$/);
  return {ok:true,json:async()=>({
   id:'invoice',name:'invoice.pdf',size:42,file:{hashes:{quickXorHash:'hash'}},
   parentReference:{id:'inbox'},webUrl:'https://tenant.sharepoint.com/files/invoice.pdf',
   sharepointIds:{siteUrl:'https://tenant.sharepoint.com/site',listItemUniqueId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'},
  })};
 });
 const doc=await ctx.readReceiptDocument({itemId:'invoice',name:'invoice.pdf',size:42,hash:'hash',date:'2024-01-02'},'inbox',true);
 const income={...row('payment'),countryCode:'DE',bankSourceKeys:['kept'],invoiceNumber:'owner'};
 const register={...reg([row('expense')]),incomeRecords:[income]};
 const group={ledger:'income',logId:'known-invoice',documents:[doc],
  targets:[{id:income.id,date:income.date,company:income.company,amount:income.amount,countryCode:'DE'}]};
 assert.equal(ctx.eligibleExpenseReceiptGroup(register,group),true);
 const next=clone(ctx.appendExpenseReceiptGroup(register,group,'2024-01-03T00:00:00Z'));
 const {links,...unchanged}=next.incomeRecords[0];
 assert.deepEqual(unchanged,Object.fromEntries(Object.entries(income).filter(([key])=>key!=='links')));
 assert.deepEqual(next.records,register.records);
 assert.equal(next.inboxProcessingLog[0].id,'known-invoice');
 assert.equal(next.inboxProcessingLog[0].ledger,'income');
 assert.match(links[0].url,/Doc\.aspx\?sourcedoc=/);
});


test('INBOX can attach the existing archive copy and checks its exact parent and year',async()=>{
 let path='/drive/root:/private/folder/2024/02';
 const {ctx}=setup(async()=>({ok:true,json:async()=>({
  id:'archived',name:'receipt.pdf',size:20,file:{hashes:{quickXorHash:'hash'}},
  parentReference:{id:'archive',path},webUrl:'https://tenant.sharepoint.com/receipt.pdf',
  sharepointIds:{siteUrl:'https://tenant.sharepoint.com/site',listItemUniqueId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'},
 })}));
 const doc={itemId:'archived',name:'receipt.pdf',size:20,hash:'hash',date:'2024-02-01',archiveParentId:'archive'};
 assert.equal((await ctx.readReceiptDocument(doc,'inbox',true)).parentId,'archive');
 await assert.rejects(ctx.readReceiptDocument({...doc,archiveParentId:'other'},'inbox',true),/PDF/);
 path='/drive/root:/private/elsewhere/2024/02';
 await assert.rejects(ctx.readReceiptDocument(doc,'inbox',true),/поза архівом/);
});


test('direct PDF repair updates only the existing receipt link and its journal URL',async()=>{
 const meta={
  id:'pdf',name:'Archived receipt.pdf',size:20,file:{hashes:{quickXorHash:'hash'}},
  parentReference:{id:'archive',path:'/drive/root:/private/folder/2024/02'},
  webUrl:'https://tenant.sharepoint.com/Documents/Archived%20receipt.pdf',
  sharepointIds:{siteUrl:'https://tenant.sharepoint.com/',listItemUniqueId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'},
 };
 const {ctx}=setup(async()=>({ok:true,json:async()=>meta}));
 const doc={itemId:'pdf',name:meta.name,hash:'hash',size:20,date:'2024-02-01',archiveParentId:'archive',directLink:true};
 const old={name:meta.name,driveItemId:'pdf',sourceHash:'quickxor:hash',url:'https://tenant.sharepoint.com/_layouts/15/Doc.aspx?sourcedoc=x'};
 const other={name:'Payment proof',url:'https://tenant.sharepoint.com/payment.pdf'};
 const register=reg([{...row('id'),links:[old,other]}]);
 const target={id:'id',date:'2024-01-02',amount:1000,company:'Example'};
 const archived=await ctx.readReceiptDocument(doc,'inbox',false);
 const group={documents:[archived],targets:[target]};
 assert.equal(ctx.eligibleExpenseReceiptGroup(register,group),true);
 assert.equal(ctx.eligibleExpenseReceiptGroup(reg([{...row('id'),links:[]}]),group),false);
 register.inboxProcessingLog=[{id:'expense-receipt-pdf-id',status:'attached',documentUrl:old.url,processedAt:'original'}];
 const actual=clone(ctx.appendExpenseReceiptGroup(register,group,'new'));
 assert.deepEqual(actual.records,[{...register.records[0],links:[{...old,url:meta.webUrl},other]}]);
 assert.deepEqual(actual.inboxProcessingLog,[{...register.inboxProcessingLog[0],documentUrl:meta.webUrl}]);
 meta.webUrl='https://tenant.sharepoint.com/Documents/';
 await assert.rejects(ctx.readReceiptDocument(doc,'inbox',false),/конкретного PDF/);
});

test('recurring evidence loader only reads its private file and preserves pending financial and annotation edits',async()=>{
const {ctx}=setup();vm.runInContext(fs.readFileSync('recurring-payments.js','utf8'),ctx);const evidence={schemaVersion:1,services:{},documents:[]},calls=[];ctx.graph=async(path,options={})=>{calls.push({path,options});return {json:async()=>evidence};};const before=JSON.stringify(ctx.data);assert.equal(await ctx.window.loadSteuerraumRecurringEvidence(),evidence);assert.equal(calls.length,1);assert.ok(calls[0].path.endsWith('/recurring-payment-evidence.json:/content'));assert.equal(calls[0].options.method,undefined);assert.equal(JSON.stringify(ctx.data),before);
});
test('missing or malformed recurring evidence never writes a register and a changed connection stops the read',async()=>{
const {ctx}=setup();vm.runInContext(fs.readFileSync('recurring-payments.js','utf8'),ctx);const before=JSON.stringify(ctx.data);ctx.graph=async()=>{const error=Error('Missing');error.status=404;throw error;};assert.equal((await ctx.window.loadSteuerraumRecurringEvidence()).documents.length,0);ctx.graph=async()=>({json:async()=>({schemaVersion:2})});await assert.rejects(()=>ctx.window.loadSteuerraumRecurringEvidence());ctx.graph=async()=>({json:async()=>{vm.runInContext("configuredPath='another/folder'",ctx);return {schemaVersion:1,services:{},documents:[]};}});await assert.rejects(()=>ctx.window.loadSteuerraumRecurringEvidence(),/змінилося/);assert.equal(JSON.stringify(ctx.data),before);
});

test('explicitly authorized invoice intake creates one expense with source identity and keeps existing financials and manual edits unchanged',()=>{
const {ctx}=setup(),before=reg([row('existing')]),doc={itemId:'example-doc',name:'example.pdf',size:42,hash:'hash',date:'2026-02-01',url:'https://tenant.sharepoint.com/private/example.pdf'},group={documents:[doc],targets:[{id:'invoice-example-doc',date:'2026-02-01',amount:30000,company:'Workspace Example'}],createInvoice:{authorizedByOwner:true,authorizedAt:'2026-12-11T12:00:00Z',invoiceNumber:'EX-2',currency:'EUR',category:'Büromiete/Raumkosten',description:'Office rental'}};
ctx.validExpenseReceiptQueue({version:1,groups:[group]});assert.equal(ctx.eligibleExpenseReceiptGroup(before,group),true);const out=ctx.appendExpenseReceiptGroup(before,group,'2026-12-11T12:00:00Z');assert.deepEqual(clone(out.records[0]),before.records[0]);assert.equal(out.records.length,2);assert.equal(out.records[1].recognitionBasis,'invoice');assert.equal(out.records[1].bankSourceKeys,undefined);assert.equal(out.records[1].links[0].driveItemId,'example-doc');assert.deepEqual(clone(ctx.appendExpenseReceiptGroup(out,group,'2026-12-11T12:00:00Z')),clone(out));const changed={...out,records:out.records.map(r=>r.id==='invoice-example-doc'?{...r,description:'Owner edit',category:'Manual category'}:r)};const repeated=ctx.appendExpenseReceiptGroup(changed,group,'2026-12-11T12:00:00Z');assert.equal(repeated.records[1].description,'Owner edit');assert.equal(repeated.records[1].category,'Manual category');
for(const patch of [{authorizedByOwner:false},{currency:'USD'}])assert.throws(()=>ctx.validExpenseReceiptQueue({version:1,groups:[{...group,createInvoice:{...group.createInvoice,...patch}}]}));
const duplicate=reg([{...row('different'),date:'2026-02-06',amount:30000,company:'Workspace Example',category:'Büromiete/Raumkosten'}]);assert.equal(ctx.eligibleExpenseReceiptGroup(duplicate,group),false);const closed={...before,closedYears:{'2026':{closedAt:'2026-12-11T12:00:00Z'}}};assert.equal(ctx.eligibleExpenseReceiptGroup(closed,group),false);
});
test('archive-only invoices remain visible outside financial records and cannot be mistaken for attached receipts',()=>{
const {ctx}=setup(),d=reg([row('existing')]),doc={itemId:'unassigned',name:'unassigned.pdf',size:42,hash:'hash',date:'2026-12-01',url:'https://tenant.sharepoint.com/private/unassigned.pdf'};
ctx.validExpenseReceiptQueue({version:1,groups:[],archiveOnly:[doc]});const next=ctx.appendArchivedInboxDocuments(d,[doc],'2026-12-11T12:00:00Z');assert.equal(next.records,d.records);assert.equal(next.archivedInboxDocuments.length,1);assert.equal(next.inboxProcessingLog[0].status,'needs_review');assert.equal(next.inboxProcessingLog[0].recordId,null);assert.deepEqual(clone(ctx.appendArchivedInboxDocuments(next,[doc],'2026-12-11T12:00:00Z')),clone(next));assert.throws(()=>ctx.validExpenseReceiptQueue({version:1,groups:[],archiveOnly:[doc,doc]}));
});

test('authorized invoice and archive-only intake use cloud recovery, If-Match, verified readback and only then archive',async()=>{
for(const failure of [null,'backup','write']){
const original=reg([row('existing')]);let remote=clone(original),archived=0,backups=0,writes=0;
const doc={itemId:'new-invoice',name:'invoice.pdf',size:42,hash:'one',date:'2026-02-01'},standalone={itemId:'orphan',name:'orphan.pdf',size:43,hash:'two',date:'2026-02-02'},queue={version:1,groups:[{documents:[doc],targets:[{id:'invoice-new-invoice',date:doc.date,amount:30000,company:'Workspace'}],createInvoice:{authorizedByOwner:true,authorizedAt:'2026-12-11T12:00:00Z',invoiceNumber:'EX-2',currency:'EUR',category:'Büromiete/Raumkosten',description:'Office rent'}}],archiveOnly:[standalone]};
const {ctx}=setup(async()=>({ok:true,status:200,json:async()=>clone(queue)}));ctx.data=clone(original);ctx.readRemote=async()=>({item:{id:'file',eTag:'reg-v1'},remote:clone(remote)});ctx.backupRecovery=async()=>{backups++;if(failure==='backup')throw Error('Backup failed');};ctx.syncCloud=async()=>{ctx.data=clone(remote);};ctx.readReceiptDocument=async value=>({...value,url:'https://tenant.sharepoint.com/private/'+value.itemId+'.pdf',parentId:'inbox',eTag:'doc-v1'});ctx.archiveExpenseReceipts=async(root,docs)=>{assert.equal(remote.records.length,2);assert.equal(remote.records[1].links.length,1);assert.equal(remote.archivedInboxDocuments.length,1);assert.equal(docs.length,2);archived++;};ctx.graph=async(path,options={})=>{const json=value=>({json:async()=>clone(value)});if(path.endsWith('/expense-receipt-attachments.json'))return json({eTag:'queue-v1',size:100,'@microsoft.graph.downloadUrl':'https://queue.example/file'});if(path.endsWith('/expense-receipt-attachments.json?$select=eTag'))return json({eTag:'queue-v1'});if(path.endsWith('/INBOX?$select=id'))return json({id:'inbox'});if(path==='/me/drive/items/file/content'&&options.method==='PUT'){assert.equal(backups,1);assert.equal(options.headers['If-Match'],'reg-v1');if(failure==='write')throw Error('Write failed');remote=JSON.parse(options.body);writes++;return json({eTag:'reg-v2'});}throw Error('Unexpected request '+path);};
if(failure){await assert.rejects(()=>ctx.syncExpenseReceiptQueue(true));assert.equal(archived,0);assert.deepEqual(remote,original);}else{const result=await ctx.syncExpenseReceiptQueue(true);assert.equal(result.attached,1);assert.equal(result.archived,1);assert.equal(writes,1);assert.equal(archived,1);assert.deepEqual(remote.records[0],original.records[0]);}
}
});


test('pending journal uses one full cache and restores edits within a single-copy quota',()=>{
 const base={...reg([row('a')]),bankImports:[{previewRows:[{description:'x'.repeat(24000)}]}]};
 const local=clone(base);local.records[0].amount=1800;
 const first=setup(undefined,{quota:30000,persistToStorage:true});
 pending(first.ctx,local,base);first.ctx.remember();
 const key=vm.runInContext('journalKey()',first.ctx),journal=JSON.parse(first.storage.get(key));
 assert.equal(journal.version,4);assert.equal(journal.local,undefined);
 assert.ok(first.storage.get(key).length<1200);
 const second=setup(undefined,{storage:first.storage,quota:30000,persistToStorage:true});second.ctx.recoverJournal();
 assert.equal(second.ctx.data.records[0].amount,1800);
 assert.equal(vm.runInContext('baseData().records[0].amount',second.ctx),1000);
});
test('v3 pending journal with matching cache compacts before quota-limited cache write',()=>{
 const base={...reg([row('a')]),bankImports:[{previewRows:[{description:'x'.repeat(24000)}]}]},local=clone(base);
 local.records[0].amount=1800;
 const key='steuerraum-cloud-test-journal-private%2Ffolder',storage=new Map();
 storage.set('steuerraum-v1',JSON.stringify(local));
 storage.set(key,JSON.stringify({version:3,path:'private/folder',pending:true,local,baseDelta:[{path:['records','0','amount'],value:1000}]}));
 storage.set('unrelated','preserve');
 const {ctx}=setup(undefined,{storage,quota:30000,persistToStorage:true});ctx.recoverJournal();
 assert.equal(ctx.data.records[0].amount,1800);assert.equal(JSON.parse(storage.get(key)).version,4);
 assert.equal(storage.get('unrelated'),'preserve');assert.ok(storage.get(key).length<1200);
});
test('newer cache survives a stale compact journal and requires a cautious merge',async()=>{
 const base=reg([row('a')]),local=reg([row('a',1800)]),first=setup();
 pending(first.ctx,local,base);first.ctx.remember();
 const newer=reg([row('a',2200),row('new-note')]);
 first.storage.set('steuerraum-v1',JSON.stringify(newer));
 const s=server(base),second=setup(s.fetch,{storage:first.storage,persistToStorage:true});
 second.ctx.recoverJournal();assert.equal(second.ctx.data.records[0].amount,2200);
 assert.equal(vm.runInContext('baseline',second.ctx),null);
 await second.ctx.loadCloud();assert.equal(s.writes.length,0);assert.equal(s.backups.length,1);
 assert.equal(s.backups[0].local.records[0].amount,2200);assert.equal(s.backups[0].local.records[1].id,'new-note');
 assert.equal(vm.runInContext('conflict',second.ctx),true);
});

test('quota-limited pending change reaches OneDrive and survives a reload without duplicate copies',async()=>{
 const base={...reg([row('a')]),bankImports:[{previewRows:[{description:'x'.repeat(24000)}]}]};
 const local=clone(base);local.records.push(row('new-one'),row('new-two'));local.records[0].description='Owner note';
 const s=server(base),first=setup(s.fetch,{quota:30000,persistToStorage:true});
 pending(first.ctx,local,base);first.ctx.remember();await first.ctx.loadCloud();
 assert.equal(s.writes.length,1);assert.equal(s.remote.records.length,3);assert.equal(s.remote.records[0].description,'Owner note');
 const second=setup(s.fetch,{storage:first.storage,quota:30000,persistToStorage:true});
 second.ctx.recoverJournal();await second.ctx.loadCloud();
 assert.equal(second.ctx.data.records.length,3);assert.equal(s.writes.length,1);
 assert.equal(second.node('storage').textContent,'✓ Синхронізовано з OneDrive');
});
test('a compact pending journal never overwrites itself if its cache is missing',()=>{
 const first=setup();pending(first.ctx,reg([row('a',1800)]),reg([row('a')]));first.ctx.remember();
 const key=vm.runInContext('journalKey()',first.ctx),journal=first.storage.get(key);first.storage.delete('steuerraum-v1');
 const second=setup(undefined,{storage:first.storage});
 assert.throws(()=>second.ctx.recoverJournal(),/Не знайдено локальний реєстр/);
 assert.equal(first.storage.get(key),journal);
});


test('unchanged prepared bank queue stays quiet when owner edits during its background read',async()=>{
 const queue=bankPreviewFixture(),original={...reg([]),bankImports:[queue.proposals[0].entry]},s=bankPreviewServer(original,queue);
 let ctx;const messages=[];const fallback=s.fetch;
 const env=setup(async(url,options)=>{const response=await fallback(url,options);if(url.startsWith('https://download.example/'))vm.runInContext('dirty=true',ctx);return response;});
 ctx=env.ctx;ctx.message=text=>messages.push(text);
 assert.equal((await ctx.syncBankPreviewQueue()).prepared,0);assert.equal(s.writes.length,0);assert.deepEqual(messages,[]);
});
test('new bank preview defers quietly during owner save and still blocks manual or unsafe writes',async()=>{
 for(const manual of [false,true]){
  const s=bankPreviewServer(reg([]),bankPreviewFixture());let ctx;const messages=[],fallback=s.fetch;
  const env=setup(async(url,options)=>{const response=await fallback(url,options);if(url.startsWith('https://download.example/'))vm.runInContext('dirty=true',ctx);return response;});
  ctx=env.ctx;ctx.message=text=>messages.push(text);
  if(manual)await assert.rejects(ctx.syncBankPreviewQueue(true),/Локальні дані зберігаються/);
  else assert.equal((await ctx.syncBankPreviewQueue()).prepared,0);
  assert.equal(s.writes.length,0);assert.deepEqual(messages,[]);
 }
});


test('different documented ticket numbers allow genuine repeated fares while uncertain bank matches remain blocked',()=>{
 const {ctx}=setup();
 const group=(id,number,date)=>({documents:[{itemId:id,name:id+'.pdf',size:10,hash:id,date}],targets:[{id:'invoice-'+id,date,amount:690,company:'Example Transit'}],createInvoice:{authorizedByOwner:true,authorizedAt:'2026-12-12T08:00:00Z',invoiceNumber:number,invoiceDate:'2026-12-12',currency:'EUR',category:'Reisekosten',description:'Documented business ticket'}});
 const first=group('ticket-one','001','2026-01-17'),second=group('ticket-two','002','2026-01-19');
 const existing=ctx.authorizedInvoiceRecord(first),before=reg([existing]);
 assert.equal(existing.date,'2026-01-17');assert.equal(existing.invoiceDate,'2026-12-12');
 assert.ok(ctx.invoiceCreationCandidate(before,second));
 assert.equal(ctx.invoiceCreationCandidate(before,{...second,createInvoice:{...second.createInvoice,invoiceNumber:'001'}}),null);
 const bank={...existing,id:'bank-existing',invoiceNumber:undefined,invoiceSourceItemId:undefined};
 assert.equal(ctx.invoiceCreationCandidate(reg([bank]),second),null);
 assert.equal(before.records.length,1);assert.equal(before.records[0].invoiceNumber,'001');
 assert.throws(()=>ctx.authorizedInvoiceRecord({...second,createInvoice:{...second.createInvoice,invoiceDate:'2026-02-31'}}));
});

