import {D,sum,eur} from './common.js';
import {calculateLosses} from './losses.js';
import {SOURCES} from './rules.js';

const FUNDS=new Set(['fund-distribution','fund-sale','vorab']);
const isKap=r=>['stock-sale','dividend','interest','fx-s20'].includes(r.kind)||r.kind==='grant-income'&&r.incomeForm==='KAP';
const LABELS={'stock-sale':'Продаж акцій',dividend:'Дивіденди акцій',interest:'Додатні відсотки','fx-s20':'Валютний результат за §20','grant-income':'Підтверджений дохід бонусних акцій','fund-distribution':'Розподіл фонду','fund-sale':'Продаж фонду',vorab:'Vorabpauschale'};
const total=rows=>rows.some(r=>r.grossEUR===null)?null:sum(rows.map(r=>r.grossEUR));
const positive=rows=>rows.some(r=>r.grossEUR===null)?null:sum(rows.filter(r=>new D(r.grossEUR).gte(0)).map(r=>r.grossEUR));
const negative=rows=>rows.some(r=>r.grossEUR===null)?null:sum(rows.filter(r=>new D(r.grossEUR).lt(0)).map(r=>new D(r.grossEUR).neg().toFixed()));
const entry=(label,value,reason,operation='не враховуємо')=>({label,value,reason,operation});

// Dashboard-only section subtotals. This does not mutate annual reports,
// accountant exports, loss carryforwards, or immutable closed snapshots.
export function overviewSummary(report){
 const {year}=report,rows=report.rows.filter(r=>r.date?.startsWith(year)),kapRows=rows.filter(isKap),fundRows=rows.filter(r=>FUNDS.has(r.kind));
 const commonBlockers=(report.warnings||[]).filter(w=>['year-incomplete','rules-missing','income-instrument','unsupported-event','split-mismatch'].includes(w.code));
 const inResidency=year+'-12-31'>=(report.settings?.residencyStart||'0000-01-01');
 const kapBlockers=[...commonBlockers,...(report.warnings||[]).filter(w=>inResidency&&(w.code==='fx-profile'||['grant-tax','short-tax'].includes(w.code)&&w.year===year))];
 const loss=calculateLosses(kapRows,{}),stocks=kapRows.filter(r=>r.kind==='stock-sale'),other=kapRows.filter(r=>r.kind!=='stock-sale');
 const kapValue=kapBlockers.length?null:loss.capitalAfterLossesEUR;
 const fundValue=commonBlockers.length?null:total(fundRows);
 const opening=report.officialLossOpening;
 const capitalFlows=(report.engine?.cashFlows||[]).filter(r=>r.kind==='capital'&&r.date.startsWith(year)).map(r=>({...r,grossEUR:r.amountEUR}));
 const sharedExclusions=[
  entry('Утримані іноземні податки',total(rows.filter(r=>r.kind==='withholding')),'Це сплачений податок, а не зменшення валового інвестиційного доходу.'),
  entry('Кредитні відсотки',total(rows.filter(r=>r.kind==='debit-interest')),'Витрати не віднімаються автоматично від капітального доходу за §20(9).'),
  entry('Валютні операції поза §20',total(rows.filter(r=>r.kind==='fx-s23')),'Не належать до цих двох підсумків капітальних доходів.'),
  entry('Sparer-Pauschbetrag','0','Загальний неоподатковуваний ліміт не застосовано.'),
  entry('Перенесені акційні збитки',opening?.stockLossEUR??null,'Залишок попередніх років не віднімаємо від підсумку поточного року цієї форми; він бере участь в окремому спільному заліку.'),
  entry('Перенесені інші капітальні збитки',opening?.generalLossEUR??null,'Не розподіляємо спільний залишок збитків між KAP і фондами довільно.'),
  entry('Поповнення власними коштами',positive(capitalFlows),'Переказ власних коштів не є інвестиційним доходом.'),
  entry('Виведення власних коштів',negative(capitalFlows),'Це рух капіталу, а не від’ємний інвестиційний дохід.'),
  entry('Нереалізований приріст',null,'Поточна переоцінка непроданих позицій не додається до цих реалізованих підсумків.'),
  entry('Комісії угод',null,'Уже входять до FIFO-результату продажів; повторно їх не віднімаємо.')
 ];
 function make(key,label,value,selected,formula,steps,exclusions,blockers){return {id:'overview-'+key+'-'+year,label,year,value,formula,steps,exclusions,ruleVersion:report.ruleVersion,status:report.status==='ready'&&value!==null?'ready':'draft',inputs:selected.map(r=>({label:LABELS[r.kind]||r.kind,date:r.date,value:r.grossEUR,sourceRefs:r.sourceRefs||[],calculation:report.traces.find(t=>t.id===r.eventId||t.id===r.id)})),excludedInputs:rows.filter(r=>!selected.includes(r)).map(r=>({label:LABELS[r.kind]||r.kind,date:r.date,value:r.grossEUR,sourceRefs:r.sourceRefs||[]})),warnings:[...new Set([...blockers.map(w=>w.message),...selected.filter(r=>r.grossEUR===null).map(r=>'Не визначено: '+(LABELS[r.kind]||r.kind)+' '+r.date),...(report.status==='ready'?[]:['Є невирішені питання річного звіту; ця сума попередня.'])])],ruleRefs:[SOURCES.estg20,SOURCES.inv18,SOURCES.inv19,SOURCES.inv20,SOURCES.elster(year)],scope:'Підсумок поточного року цього обліку, до Sparer-Pauschbetrag, перенесених збитків і спільного заліку між формами.'};}
 const kap=make('kap','Anlage KAP',kapValue,kapRows,'Позитивні прибутки акцій − дозволений залік поточних акційних збитків + інші додатні доходи KAP − дозволений залік поточних інших збитків',[
  {label:'Позитивні FIFO-прибутки акцій',value:positive(stocks)},
  {label:'Поточні акційні збитки (додатна величина)',value:negative(stocks)},
  {label:'Віднімаємо акційні збитки лише в межах акційних прибутків',value:loss.stockOffset},
  {label:'Додаємо інші додатні доходи KAP',value:positive(other)},
  {label:'Поточні інші збитки (додатна величина)',value:negative(other)},
  {label:'Віднімаємо дозволений поточний загальний залік',value:loss.generalOffset},
  {label:'Залишок поточних акційних збитків, не віднятий від дивідендів',value:loss.stockCarryforward},
  {label:'Залишок поточних інших збитків, не розподілений на фонди',value:loss.generalCarryforward},
  {label:'Anlage KAP — до загального ліміту',value:kapValue}
 ],[entry('Доходи фондів',total(fundRows),'Показані окремо в KAP-INV до Teilfreistellung; тут не дублюються.'),...sharedExclusions],kapBlockers);
 const fundParts=['fund-distribution','fund-sale','vorab'].map(kind=>({label:LABELS[kind],value:total(fundRows.filter(r=>r.kind===kind))}));
 const kapInv=make('kap-inv','Anlage KAP-INV',fundValue,fundRows,'Розподіли фондів до Teilfreistellung + FIFO-результат продажів фондів після раніше оподаткованих Vorabpauschalen, до Teilfreistellung + Vorabpauschale, що належить до цього податкового року',[
  ...fundParts,{label:'Разом KAP-INV — до Teilfreistellung і загального ліміту',value:fundValue}
 ],[entry('Доходи акцій, відсотки й інші доходи KAP',kapValue,'Показані в іншому головному підсумку; тут не дублюються.'),entry('Teilfreistellung','0','До цього показника часткове звільнення не застосовується.'),entry('Vorabpauschale за поточний рік із надходженням наступного року',total(report.vorabForNextYear||[]),'До цього року належать лише паушалі з датою податкового надходження в обраному році.'),...sharedExclusions],commonBlockers);
 kap.knownValue=calculateLosses(kapRows.filter(r=>r.grossEUR!==null&&r.taxableEUR!==null),{}).capitalAfterLossesEUR;kapInv.knownValue=sum(fundRows.filter(r=>r.grossEUR!==null).map(r=>r.grossEUR));
 return {kap,kapInv};
}

const esc=value=>String(value??'Не визначено').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function summaryExplanation(summary,sourceHtml){
 const table=(headers,body)=>'<div class="tablewrap"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
 return '<h3>'+esc(summary.label)+' · '+esc(summary.year)+'</h3><p>'+esc(summary.scope)+'</p><h3>Формула</h3><p>'+esc(summary.formula)+'</p><h3>Кроки розрахунку</h3><ol>'+summary.steps.map(s=>'<li>'+esc(s.label)+': <strong>'+esc(eur(s.value))+'</strong></li>').join('')+'</ol><h3>Результат</h3><p><strong>'+esc(eur(summary.value))+'</strong></p>'+(summary.value===null?'<p>Підтверджена частина: '+esc(eur(summary.knownValue))+'. Це не повна річна сума.</p>':'')+'<h3>Фактичні операції, що входять у розрахунок</h3>'+table(['Дата','Складова','EUR'],summary.inputs.map(i=>'<tr><td>'+esc(i.date)+'</td><td>'+esc(i.label)+'</td><td>'+esc(eur(i.value))+'</td></tr>').join(''))+'<h3>Що не віднімаємо і чому</h3>'+table(['Показник','EUR','Причина'],summary.exclusions.map(i=>'<tr><td>'+esc(i.label)+'</td><td>'+esc(i.value===null?'Не застосовано / не підтверджено':eur(i.value))+'</td><td>'+esc(i.reason)+'</td></tr>').join(''))+'<h3>Припущення та питання</h3><ul>'+summary.warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul><p>Версія правил: '+esc(summary.ruleVersion)+'</p><h3>Застосовані правила</h3><ul>'+summary.ruleRefs.map(u=>'<li><a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(u)+'</a></li>').join('')+'</ul><details><summary>Первинні рядки CSV та розрахунки операцій</summary>'+sourceHtml+'</details>';
}
