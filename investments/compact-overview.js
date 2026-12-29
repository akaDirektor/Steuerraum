import {D,sum} from './common.js';

// Presentation only: keep the complete annual projection and calculation engine
// intact. Combined rows display existing components, without feeding tax results.
const amount=v=>v!==null&&v!==undefined;
const nonzero=r=>r&&amount(r.value)&&!new D(r.value).isZero();
const hasRecords=r=>!!r?.parts?.length;
const applied=r=>r&&(nonzero(r)||r.value===null&&hasRecords(r));
function combined(model,key,label,components){
 const inputs=components.filter(Boolean),parts=inputs.flatMap(r=>r.parts.map(p=>({...p,operation:r.label}))),unknown=inputs.some(r=>r.value===null),value=unknown?null:sum(parts.map(p=>p.value));
 return {id:'annual-'+model.year+'-compact-'+key,key:'compact-'+key,label,value,knownValue:sum(parts.filter(p=>amount(p.value)).map(p=>p.value)),parts,formula:inputs.map(r=>r.label).join(' + '),note:'Об’єднано лише відображення наявних складових. Річні податкові розрахунки не змінено.',ruleRefs:[...new Set(inputs.flatMap(r=>r.ruleRefs))],estimated:inputs.some(r=>r.estimated),reason:unknown?'Частина складових не підтверджена.':'',unverifiedEvidenceEUR:null,total:false,componentRows:inputs};
}
function costs(model,type,get){
 const inputs=['basis','buy-fees','sell-fees'].map(k=>get(type+'-'+k));
 const first=inputs[0];
 const parts=first.parts.map((p,i)=>{const source=inputs.map(r=>r.parts[i]),values=source.map(p=>p?.value??null),value=values.some(v=>!amount(v))?null:sum(values);
  return {...p,value,formula:values.map(v=>amount(v)?v:'Не підтверджено').join(' + ')+' = '+(value??'Не підтверджено'),calculation:{purpose:'Собівартість і всі транзакційні комісії',formula:'FIFO-вартість без комісій + комісії купівлі проданих часток + комісії продажу',inputs:source.map((p,i)=>({label:inputs[i].label,value:p?.value??null,sourceRefs:p?.sourceRefs||[]})),steps:source.map((p,i)=>({label:inputs[i].label,value:p?.value??null})),result:value,ruleRefs:[...new Set(inputs.flatMap(r=>r.ruleRefs))],warnings:value===null?['Частина собівартості або комісій невідома']:[]}};
 });
 return {...first,id:'annual-'+model.year+'-compact-'+type+'-cost',key:'compact-'+type+'-cost',label:'Собівартість і комісії',parts,value:inputs.some(r=>r.value===null)?null:sum(parts.map(p=>p.value)),knownValue:sum(parts.filter(p=>amount(p.value)).map(p=>p.value)),note:'Включено собівартість придбання з комісіями купівлі та комісії продажу. Ці складові не віднімаються повторно. Це компактне відображення тих самих розрахунків.',formula:'FIFO-вартість без комісій + комісії купівлі + комісії продажу',estimated:inputs.some(r=>r.estimated),componentRows:inputs};
}
export function compactAnnualOverview(model){
 if(model.compact)return model;
 const get=key=>model.rows.find(r=>r.key===key),sales=[],income=[],visible=[];
 const copy=(key,label)=>({...get(key),label});
 const group=(list,id,title,rows)=>{if(rows.length){list.push({id,title,rows});visible.push(...rows);}};
 for(const[type,title]of [['stock','Акції'],['fund','ETF'],['other','Інші активи']]){
  if(!hasRecords(get(type+'-proceeds')))continue;
  const rows=[copy(type+'-proceeds','Виручка'),costs(model,type,get),copy(type+'-gains','Прибутки'),copy(type+'-losses','Збитки')];
  for(const[key,label]of [[type+'-residency','Поза резидентством'],...(type==='fund'?[['fund-prior-vorab','Попередні Vorabpauschalen'],['fund-sale-exemption','Teilfreistellung']]:[])])if(applied(get(key)))rows.push(copy(key,label));
  rows.push({...copy(type+'-tax-result','Підсумок'),total:true});group(sales,'compact-'+type,title,rows);
 }
 const openShort=get('open-short');
 if(hasRecords(openShort))for(const[type,title]of [['stock','Акції'],['fund','ETF'],['other','Інші активи']]){const parts=openShort.parts.filter(p=>type==='other'?!['stock','fund'].includes(p.lot?.type):p.lot?.type===type);if(!parts.length)continue;const r={...openShort,id:'annual-'+model.year+'-compact-short-'+type,key:'compact-short-'+type,label:'Короткі продажі',parts};const existing=sales.find(s=>s.id==='compact-'+type);if(existing){existing.rows.push(r);visible.push(r);}else group(sales,'compact-'+type,title,[r]);}
 if(!sales.length){const confirmed=model.complete&&model.coverage.complete;
  group(sales,'compact-no-sales','',[{...get('stock-realized'),key:'compact-no-sales',label:confirmed?'Продажів не було':'Продажі',value:confirmed?'0':null,empty:confirmed,parts:[],reason:confirmed?'':'Немає повного підтвердженого покриття року.'}]);
 }
 const ordinary=[];
 for(const[key,label]of [['stock-dividends','Дивіденди акцій'],['fund-distributions','Виплати ETF'],['credit-interest','Відсотки'],['substitute-dividends','Заміна дивідендів'],['unclassified-dividends','Інші виплати']])if(hasRecords(get(key)))ordinary.push(copy(key,label));
 const exemptions=['fund-income-exemption','vorab-exemption'].map(get).filter(applied);if(exemptions.length)ordinary.push(combined(model,'income-exemption','Teilfreistellung',exemptions));
 if(applied(get('vorab-receipt')))ordinary.push(copy('vorab-receipt','Vorabpauschale'));
 for(const[key,label]of [['foreign-withholding','Іноземний податок'],['foreign-tax-refunds','Повернення податку'],['domestic-tax','Податок у Німеччині']])if(applied(get(key)))ordinary.push(copy(key,label));
 // Unknown country is represented in the existing foreign subtotal as unknown;
 // do not display the same withholding again as another income component.
 group(income,'compact-income','',ordinary);
 const other=[];
 const fx=['fx-s20','fx-s23'].map(get).filter(hasRecords);
 for(const r of fx)other.push({...r,label:fx.length>1?'Валютний результат ('+(r.key==='fx-s20'?'§20':'§23')+')':'Валютний результат'});
 if(!fx.length&&model.warnings.some(w=>w.code==='fx-profile'))other.push({...get('fx-s20'),label:'Валютний результат'});
 for(const r of model.rows.filter(r=>r.key.startsWith('grants-')||r.key==='unsupported'))if(hasRecords(r))other.push({...r,label:r.key.startsWith('grants-')?'Бонусні акції':'Інші операції'});
 for(const[key,label]of [['kap-stockCarryforward','Обмеження акційних збитків'],['kap-generalCarryforward','Обмеження інших збитків']])if(nonzero(get(key))||get(key)?.value===null&&!new D(get(key).knownValue).isZero())other.push(copy(key,label));
 group(income,'compact-other','',other);
 const totals=[];
 const stockActivity=hasRecords(get('stock-proceeds'))||['stock-dividends','credit-interest','substitute-dividends','unclassified-dividends'].some(k=>hasRecords(get(k)))||fx.some(r=>r.key==='fx-s20')||other.some(r=>r.key.startsWith('grants-')||r.key==='unsupported')||hasRecords(openShort)||model.warnings.some(w=>w.code==='fx-profile');
 const fundActivity=hasRecords(get('fund-proceeds'))||hasRecords(get('fund-distributions'))||applied(get('vorab-receipt'));
 const duplicateStockSale=hasRecords(get('stock-proceeds'))&&ordinary.length===0&&other.length===0&&!fundActivity&&get('kap-total').value!==null&&get('stock-tax-result').value!==null&&new D(get('kap-total').value).eq(get('stock-tax-result').value);
 if(stockActivity&&!duplicateStockSale)totals.push({...copy('kap-total',model.mappingVerified?'Підсумок KAP':'Акції та інші доходи — разом'),total:true});
 if(fundActivity)totals.push({...copy('kap-inv-total',model.mappingVerified?'Підсумок KAP-INV (до звільнення)':'ETF — разом до Teilfreistellung'),total:true});
 group(income,'compact-totals','',totals);
 if(!income.length){const confirmed=model.complete&&model.coverage.complete;group(income,'compact-no-income','',[{...get('stock-dividends'),key:'compact-no-income',label:confirmed?'Доходів не було':'Доходи',value:confirmed?'0':null,empty:confirmed,parts:[],reason:confirmed?'':'Немає повного підтвердженого покриття року.'}]);}
 return {...model,compact:true,sections:{sales,income},rows:visible,fullModel:model};
}
