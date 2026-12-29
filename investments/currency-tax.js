import {D,sum,issue} from './common.js';
import {SOURCES} from './rules.js';
function anniversary(on){const [y,m,d]=on.split('-').map(Number),year=y+1,last=new Date(Date.UTC(year,m,0)).getUTCDate();return year+'-'+String(m).padStart(2,'0')+'-'+String(Math.min(d,last)).padStart(2,'0');}
export function currencyTax(data,engine,year){
 const rows=[],warnings=[],traces=[];
 for(const disposal of engine.fxDisposals.filter(d=>d.date.startsWith(year)&&d.date>=(data.settings.residencyStart||'0000-01-01'))){
  const event=data.events.find(e=>e.id===disposal.eventId),profiles=(data.currencyTaxProfiles||[]).filter(p=>p.account===event.account&&p.currency===disposal.currency&&p.from<=disposal.date&&(!p.to||p.to>=disposal.date)&&p.confirmed&&p.source);
  if(profiles.length!==1){warnings.push(issue('fx-profile','Потрібен підтверджений режим валютного рахунку: §20 / §23 / платіжний',[disposal.id],year));continue;}
  const profile=profiles[0],s20=profile.regime==='s20';
  if(!['s20','s23','payment'].includes(profile.regime)){warnings.push(issue('fx-profile','Невідомий податковий режим валютного рахунку',[disposal.id],year));continue;}
  let taxable=null;const allocations=[];
  if(s20)taxable=disposal.pnlEUR;
  else{
   let unknown=new D(disposal.unmatched||0).gt(0);
   for(const match of disposal.matches){const inPeriod=disposal.date<=anniversary(match.date),proceeds=disposal.proceedsEUR===null?null:new D(disposal.proceedsEUR).mul(match.quantity).div(disposal.quantity),gain=proceeds===null||match.basisEUR===null?null:proceeds.minus(match.basisEUR).toFixed();if(inPeriod&&gain===null)unknown=true;allocations.push({...match,proceedsEUR:proceeds?.toFixed()??null,gainEUR:gain,taxable:inPeriod,taxableEUR:inPeriod?gain:'0'});}
   taxable=unknown?null:sum(allocations.filter(a=>a.taxable).map(a=>a.taxableEUR));
  }
  if(taxable===null)warnings.push(issue('currency-basis','Валютний результат неможливо визначити: бракує історичної собівартості власної валюти або курсу',[disposal.id],year));
  if(disposal.estimated)warnings.push(issue('currency-basis-estimate',disposal.estimateLabel||'Оцінка: фактична вартість придбання невідома',[disposal.id],year));
  const row={id:'currency-tax-'+disposal.id,eventId:disposal.eventId,date:disposal.date,kind:s20?'fx-s20':'fx-s23',grossEUR:taxable,taxableEUR:taxable,currency:disposal.currency,profile,estimated:disposal.estimated===true,estimateLabel:disposal.estimateLabel||null,sourceRefs:event.sourceRefs};rows.push(row);
  traces.push({id:row.id,purpose:(disposal.estimated?(disposal.estimateLabel+' · '):'')+'Податковий результат валютного списання',formula:s20?'EUR-вартість списання − EUR-собівартість валютних FIFO-лотів':'Сума валютних FIFO-результатів у межах річного строку; застосування річної Freigrenze перевіряється окремо',inputs:[disposal,profile],steps:s20?[{label:'EUR-вартість використаної власної валюти',value:disposal.proceedsEUR},{label:'Віднімаємо EUR-собівартість FIFO',value:disposal.basisEUR},...disposal.matches.map(m=>({label:m.date+' · '+m.quantity+' '+disposal.currency+(m.estimated?' · '+m.estimateLabel:''),value:m.basisEUR})),{label:'Результат: виручка мінус собівартість',value:taxable}]:allocations.map(a=>({label:a.date+' · '+a.quantity+(a.taxable?' · у межах року':' · поза річним строком'),value:a.taxableEUR})),result:taxable,ruleRefs:[s20?SOURCES.estg20:SOURCES.estg23,SOURCES.bmfFx],warnings:[...(profile.regime==='payment'?['Виняток платіжного рахунку стосується §20; перевірку §23 збережено.']:[]),...(taxable===null?['Відсутня собівартість або курс']:[]),...(disposal.estimated?[disposal.estimateLabel||'Оцінка собівартості']:[])]});
 }
 for(const debt of (engine.currencyDebt||[]).filter(d=>d.date.startsWith(year)&&d.date>=(data.settings.residencyStart||'0000-01-01')))traces.push({id:'currency-tax-'+debt.id,purpose:'Окремий рух приватного валютного боргу',formula:'Отримання/погашення позики не є придбанням/продажем власного валютного активу',inputs:[debt],steps:[{label:'Кількість валюти боргу',value:debt.quantity},{label:'Залишок до руху',value:debt.before},{label:'Залишок після руху',value:debt.after}],result:'Не є відчуженням власної валюти',ruleRefs:['https://www.bundesfinanzhof.de/de/entscheidung/entscheidungen-online/detail/STRE201110081/'],warnings:[]});
 return {rows,warnings,traces};
}
