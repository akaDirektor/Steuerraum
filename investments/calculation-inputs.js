import {canonical,clone,hash} from './common.js';
import {validate,assertClosed} from './model.js';
const TABLES=new Set(['imports','fxRates','fundProfiles','currencyTaxProfiles','fundInputs','assumptions','adjustments']);
const SETTINGS=new Set(['statementTimeZone','fxPolicyConfirmed','residencyConfirmed','residencySource','vorabHistoryMode','vorabHistorySource']);
const semantic=(table,r)=>({fundInputs:r.instrumentId+'|'+r.year,currencyTaxProfiles:r.account+'|'+r.currency+'|'+r.from,fundProfiles:r.instrumentId+'|'+r.from,assumptions:r.code+'|'+r.year,adjustments:r.kind+'|'+(r.eventId||r.cashLotId||r.year),imports:r.sourceHash,fxRates:r.currency+'|'+r.date})[table];
// Additive research facts only. Never replaces transactions, manual choices,
// closed reports or the business register. The cloud store still performs CAS.
export async function applyCalculationInputs(data,pack){
 if(pack?.version!==1||!/^research-[a-z0-9-]+$/.test(pack.id))throw Error('Непідтримуваний пакет розрахункових даних');
 const digest=await hash(canonical(pack)),applied=data.settings.calculationPackages||[],previous=applied.find(x=>x.id===pack.id);
 if(previous){if(previous.hash!==digest)throw Error('Змінився вже застосований пакет розрахункових даних');return {data,changed:false};}
 const next=clone(data);
 for(const change of pack.settings||[]){if(!SETTINGS.has(change.key))throw Error('Пакет намагається змінити непідтримувані налаштування');const current=next.settings[change.key];if(canonical(current??null)===canonical(change.value))continue;if(canonical(current??null)!==canonical(change.expected??null))throw Error('Налаштування вже змінене користувачем: '+change.key);next.settings[change.key]=clone(change.value);}
 for(const[table,rows]of Object.entries(pack.additions||{})){if(!TABLES.has(table)||!Array.isArray(rows))throw Error('Непідтримувана таблиця пакета');for(const row of rows){const old=next[table].find(x=>x.id===row.id||semantic(table,x)===semantic(table,row));if(old){if(canonical(old)!==canonical(row))throw Error('Розрахункові дані конфліктують із наявним записом: '+table);continue;}next[table].push(clone(row));}}
 next.settings.calculationPackages=[...applied,{id:pack.id,hash:digest}];validate(next);assertClosed(data,next);return {data:next,changed:true};
}
