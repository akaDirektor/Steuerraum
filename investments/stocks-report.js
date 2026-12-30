import {remainingStockBasis} from './stock-remaining.js';
import {D,sum,date} from './common.js';
import {calculate} from './engine.js';
import {convert} from './fx.js';
import {saleBreakdown} from './annual-overview.js';
const exact=values=>values.some(v=>v===null||v===undefined)?null:sum(values);
const kinds=new Set(['trade','split','grant','corporate']);
const active=i=>i.status!=='superseded'&&i.account&&i.period;
export function stockPeriods(data){
 const imports=data.imports.filter(active),dates=imports.flatMap(i=>[i.period.from,i.period.to]).sort();
 return {from:dates[0]||data.settings.historyStart,to:dates.at(-1)||data.settings.historyStart,years:[...new Set(imports.map(i=>i.year||i.period.to.slice(0,4)))].sort().reverse()};
}
export function stockRange(data,filter={}){
 const bounds=stockPeriods(data);let from=bounds.from,to=bounds.to;
 if(filter.mode==='year'){const year=String(filter.year||bounds.years[0]||'');if(!/^\d{4}$/.test(year))throw Error('Оберіть рік для таблиці акцій.');from=year+'-01-01';to=year+'-12-31';}
 else if(filter.mode==='custom'){from=date(filter.from);to=date(filter.to);}
 else if(filter.mode&&filter.mode!=='all')throw Error('Невідомий період акцій.');
 if(from>to)throw Error('Дата «Від» має бути не пізнішою за дату «До».');
 return {from,to,mode:filter.mode||'all',year:filter.year||bounds.years[0],bounds};
}
function coverage(data,from,to,accounts){
 return accounts.length>0&&accounts.every(account=>{const spans=data.imports.filter(i=>active(i)&&i.account===account&&i.period.to>=from&&i.period.from<=to).map(i=>i.period).sort((a,b)=>a.from.localeCompare(b.from));let next=from;for(const span of spans){if(span.from>next)return false;if(span.to>=to)return true;if(span.to>=next)next=new Date(Date.parse(span.to+'T12:00:00Z')+86400000).toISOString().slice(0,10);}return false;});
}
function operation(data,event){
 const gross=convert(data,event.amount,event.currency,event.date),fee=event.commission===undefined?null:convert(data,event.commission,event.commissionCurrency,event.date),trade=event.kind==='trade',buy=trade&&new D(event.quantity).gt(0);
 return {id:event.id,event,date:event.date,account:event.account,quantity:event.quantity||null,side:trade?(buy?'buy':'sell'):event.kind,label:trade?(buy?'Купівля':'Продаж'):event.kind==='split'?'Спліт':event.kind==='grant'?(/Withholding/i.test(event.description||'')?'Утримання акцій':'Бонусні акції'):'Корпоративна дія',buy:buy?(gross.value===null?null:new D(gross.value).neg().toFixed()):null,sell:trade&&!buy?gross.value:null,fee:fee?.value===null?null:fee?new D(fee.value).neg().toFixed():null,rate:gross.rate,feeRate:fee?.rate||null,basis:null,pnl:null,realized:null,breakdown:null,notes:[],sourceRefs:event.sourceRefs};
}
export function stockTable(data,filter={}){
 const side=filter.operation||'all';if(!['all','buy','sell'].includes(side))throw Error('Невідомий тип операцій акцій.');
 const range=stockRange(data,filter),inRange=e=>e.date>=range.from&&e.date<=range.to,insts=data.instruments.filter(i=>['stock','fund'].includes(i.type)),byId=new Map(insts.map(i=>[i.id,i])),events=data.events.filter(e=>kinds.has(e.kind)&&byId.has(e.instrumentId)),engine=calculate(data,range.to),realized=new Map(engine.realized.map(r=>[r.id,r]));
 const companies=insts.filter(i=>events.some(e=>e.instrumentId===i.id)&&(!filter.soldOnly||events.some(e=>e.instrumentId===i.id&&e.kind==='trade'&&new D(e.quantity).lt(0)&&inRange(e)))).map(i=>({id:i.id,name:i.name,ticker:i.aliases[0],type:i.type})).sort((a,b)=>(a.type===b.type?0:a.type==='stock'?-1:1)||a.name.localeCompare(b.name));
 const selected=filter.companies==null?null:new Set(filter.companies),groups=[];
 for(const company of companies){if(selected&&!selected.has(company.id))continue;const instrument=byId.get(company.id),history=events.filter(e=>e.instrumentId===company.id&&e.date<=range.to),rows=history.filter(inRange).filter(e=>e.kind!=='grant'||/Stock Award Grant|Withholding/i.test(e.description||'')).filter(e=>side==='all'||e.kind==='trade'&&(side==='buy'?new D(e.quantity).gt(0):new D(e.quantity).lt(0))).sort((a,b)=>a.date.localeCompare(b.date)||(a.timestamp||'').localeCompare(b.timestamp||'')||a.id.localeCompare(b.id)).map(e=>operation(data,e)),lots=engine.lots.filter(l=>l.instrumentId===company.id);
  if(!rows.length&&(side!=='all'||!lots.length))continue;
  const accounts=[...new Set(history.map(e=>e.account))],complete=coverage(data,range.from,range.to,accounts),historyComplete=coverage(data,data.settings.historyStart,range.to,accounts),warnings=engine.warnings.filter(w=>w.refs.some(id=>history.some(e=>e.id===id))),blocked=warnings.some(w=>['split-mismatch','unsupported-event','trade-sign','unsupported-instrument'].includes(w.code));
  for(const row of rows){const sale=realized.get(row.id);if(sale){row.realized=sale;row.breakdown=saleBreakdown(data,sale);row.basis=sale.costEUR;row.pnl=sale.pnlEUR;if(sale.side==='short'){row.notes.push('Закриття короткої позиції: фінансовий FIFO; податкове трактування потребує перевірки.');row.basis=row.breakdown.basisExcludingFeesEUR===null||row.breakdown.buyFeesEUR===null?null:new D(row.breakdown.basisExcludingFeesEUR).plus(row.breakdown.buyFeesEUR).toFixed();}if(sale.pnlEUR===null)row.notes.push('Немає підтвердженої собівартості або історичного курсу.');}
   if(row.side==='sell'&&(!sale||new D(sale.quantity).lt(new D(row.quantity).abs()))){row.pnl=null;row.basis=null;row.notes.push('Не весь продаж зіставлено з придбаннями: бракує історії або відкрито коротку позицію.');}
   if(blocked){row.pnl=null;row.notes.push('Історія цієї позиції містить непідтверджену корпоративну дію або суперечливу угоду.');}
  }
  const trades=rows.filter(r=>r.event.kind==='trade'),buys=trades.filter(r=>r.side==='buy'),sells=trades.filter(r=>r.side==='sell'),closings=trades.filter(r=>r.realized||r.side==='sell'),unknown=closings.some(r=>r.pnl===null),value=complete&&!blocked&&!unknown?sum(closings.map(r=>r.pnl)):null;
  const allRealized=rows.map(r=>r.realized).filter(Boolean),knownValue=sum(closings.filter(r=>r.pnl!==null).map(r=>r.pnl));
  const remaining=remainingStockBasis(data,lots,!blocked&&historyComplete&&!warnings.some(w=>['missing-lot','grant-quantity'].includes(w.code)));
  groups.push({...company,instrument,remaining,remainingEUR:remaining.value,rows,lots,history,complete,historyComplete,warnings,quantity:blocked||warnings.some(w=>['missing-lot','grant-quantity'].includes(w.code))||!historyComplete?null:sum(lots.map(l=>new D(l.quantity).mul(l.side==='short'?-1:1).toFixed())),buy:complete?exact(buys.map(r=>r.buy)):null,sell:complete?exact(sells.map(r=>r.sell)):null,fee:complete?exact(trades.map(r=>r.fee)):null,basis:complete?exact(closings.map(r=>r.basis)):null,pnl:value,knownValue,gains:unknown||!complete?null:sum(allRealized.filter(r=>r.pnlEUR!==null&&new D(r.pnlEUR).gt(0)).map(r=>r.pnlEUR)),losses:unknown||!complete?null:sum(allRealized.filter(r=>r.pnlEUR!==null&&new D(r.pnlEUR).lt(0)).map(r=>r.pnlEUR)),purchaseCost:complete?exact(buys.map(r=>r.buy===null||r.fee===null?null:new D(r.buy).plus(r.fee).toFixed())):null});
 }
 const accounts=[...new Set(data.imports.filter(active).map(i=>i.account))],complete=coverage(data,range.from,range.to,accounts),sources=data.imports.filter(i=>active(i)&&i.period.from<=range.to).map(i=>({id:i.id,name:i.name,from:i.period.from,to:i.period.to}));
 return {range,operation:side,soldOnly:!!filter.soldOnly,companies,groups,complete,sources,purchaseCost:complete?exact(groups.map(g=>g.purchaseCost)):null,pnl:complete?exact(groups.map(g=>g.pnl)):null,knownPnl:sum(groups.map(g=>g.knownValue)),engine};
}
