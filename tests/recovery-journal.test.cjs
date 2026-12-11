const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const ctx=vm.createContext({});vm.runInContext(fs.readFileSync('recovery-journal.js','utf8').replace(/^export /gm,''),ctx);
const clone=x=>JSON.parse(JSON.stringify(x));
function roundtrip(local,base){
 const before=JSON.stringify({local,base}),delta=clone(ctx.recoveryDelta(local,base));
 assert.deepEqual(clone(ctx.restoreRecoveryBase(local,delta)),clone(base));
 assert.equal(JSON.stringify({local,base}),before);return delta;
}
test('compact recovery handles edits, deleted fields, added fields, reordering and array lengths',()=>{
 roundtrip({rows:[{id:'b',links:['new']},{id:'a',amount:12}],newField:2},{rows:[{id:'a',links:[]},{id:'b',amount:10}],oldField:{a:1}});
 roundtrip({rows:[1,2],value:null},{rows:[],value:{a:2}});
 roundtrip({rows:[]},{rows:[{id:'a'}]});
 roundtrip({value:undefined},{});
 roundtrip({},{value:undefined});
});
test('large unchanged previews are omitted while individual changed choices remain recoverable',()=>{
 const base={previewRows:Array.from({length:100},(_,i)=>({sourceKey:String(i),description:'x'.repeat(1000),included:true}))};
 const local=clone(base);local.previewRows[56].included=false;
 const delta=roundtrip(local,base);assert.ok(JSON.stringify(delta).length<150);
});
test('recovery handles JSON property names without changing object prototypes',()=>{
 const base=JSON.parse('{"__proto__":{"private":1},"constructor":3}'),local={};
 roundtrip(local,base);roundtrip(base,local);assert.equal({}.private,undefined);
});
test('malformed recovery paths fail rather than reconstructing an invented baseline',()=>{
 assert.throws(()=>ctx.restoreRecoveryBase({},[{path:['missing','amount'],value:3}]));
 assert.throws(()=>ctx.restoreRecoveryBase({},[{path:['a']}]));
 assert.throws(()=>ctx.restoreRecoveryBase({},[{path:[4],value:1}]));
 assert.throws(()=>ctx.restoreRecoveryBase({},[{path:[],remove:true}]));
});
