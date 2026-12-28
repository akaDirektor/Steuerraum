import Decimal from 'decimal.js';
export const D=Decimal.clone({precision:48,rounding:Decimal.ROUND_HALF_UP});
export function decimal(value){const s=String(value??'').trim().replace(/,/g,'');if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s))throw Error('Некоректне десяткове число');return new D(s).toFixed();}
export const add=(...values)=>values.reduce((s,v)=>s.plus(v),new D(0)).toFixed();
export const sum=values=>add(...values);
export const eur=value=>value===null||value===undefined?'Не визначено':new D(value).toFixed(2)+' EUR';
export const clone=value=>JSON.parse(JSON.stringify(value));
export function date(value){const iso=String(value||'').trim().slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)||new Date(iso+'T12:00:00Z').toISOString().slice(0,10)!==iso)throw Error('Некоректна дата');return iso;}
export function canonical(value){if(Array.isArray(value))return '['+value.map(v=>v===undefined?'null':canonical(v)).join(',')+']';if(value&&typeof value==='object')return '{'+Object.keys(value).filter(k=>value[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';return JSON.stringify(value);}
export async function hash(bytes){return Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',typeof bytes==='string'?new TextEncoder().encode(bytes):bytes))).map(v=>v.toString(16).padStart(2,'0')).join('');}
export function csvRows(text){const rows=[];let cells=[],field='',quoted=false,line=1,start=1;for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++;}else if(quoted||!field)quoted=!quoted;else throw Error('Некоректні лапки CSV, рядок '+line);}else if(c===','&&!quoted){cells.push(field);field='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;cells.push(field);rows.push({line:start,cells});cells=[];field='';line++;start=line;}else{field+=c;if(c==='\n')line++;}}if(quoted)throw Error('Незакриті лапки CSV');if(field||cells.length){cells.push(field);rows.push({line:start,cells});}return rows;}
export function csvTable(rows,headers){headers=headers||[...new Set(rows.flatMap(r=>Object.keys(r)))];const cell=v=>'"'+String(v===null||v===undefined?'':typeof v==='object'?JSON.stringify(v):v).replace(/"/g,'""')+'"';return '\uFEFF'+[headers,...rows.map(r=>headers.map(h=>r[h]))].map(r=>r.map(cell).join(',')).join('\r\n');}
export function issue(code,message,refs=[],year=null,severity='blocking'){return {id:[code,year||'',...refs.map(r=>typeof r==='string'?r:JSON.stringify(r))].join(':'),code,message,refs,year,severity};}
