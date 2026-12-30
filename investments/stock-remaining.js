import {D,sum} from './common.js';
import {convert} from './fx.js';
// A view of the existing FIFO engine's unconsumed lots, never a new ledger entry.
export function remainingStockBasis(data,lots,inventoryConfirmed){
 const rows=[...lots].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)).map(lot=>{const event=data.events.find(e=>e.id===lot.eventId||e.id===lot.id),purchase=lot.side==='long'&&event?.kind==='trade',splits=(lot.adjustments||[]).filter(a=>a.kind==='split').reduce((n,a)=>n.mul(a.ratio),new D(1)),ratio=purchase?new D(lot.quantity).div(new D(event.quantity).abs().mul(splits)):null,gross=purchase?convert(data,event.amount,event.currency,event.date):null,fee=purchase?convert(data,event.commission,event.commissionCurrency,event.date):null,buyEUR=gross?.value==null?null:new D(gross.value).neg().mul(ratio).toFixed(),feeEUR=fee?.value==null?null:new D(fee.value).neg().mul(ratio).toFixed();
  return {...lot,event,kind:purchase?'purchase':lot.side==='short'?'short':'grant',allocation:ratio?.toFixed()??null,splitRatio:splits.toFixed(),buyEUR,feeEUR,priceEUR:buyEUR===null?null:new D(buyEUR).div(lot.quantity).toFixed(),unitCostEUR:lot.costEUR===null?null:new D(lot.costEUR).div(lot.quantity).toFixed(),rate:gross?.rate||null,feeRate:fee?.rate||null};
 });
 const longRows=rows.filter(r=>r.side==='long'),hasShort=rows.some(r=>r.side==='short'),knownValue=sum(longRows.filter(r=>r.costEUR!==null).map(r=>r.costEUR)),complete=inventoryConfirmed&&!hasShort&&longRows.every(r=>r.costEUR!==null);
 return {rows,complete,value:complete?knownValue:null,knownValue,hasShort};
}
