// Store only the differences needed to reconstruct the merge baseline.
export function recoveryDelta(local,base){
  const changes=[];
  function walk(current,previous,path){
    if(JSON.stringify(current)===JSON.stringify(previous))return;
    if(current&&previous&&typeof current==='object'&&typeof previous==='object'&&
       Array.isArray(current)===Array.isArray(previous)&&
       (!Array.isArray(current)||current.length===previous.length)){
      for(const key of new Set([...Object.keys(current),...Object.keys(previous)])){
        if(!Object.hasOwn(previous,key))changes.push({path:[...path,key],remove:true});
        else if(!Object.hasOwn(current,key))changes.push({path:[...path,key],value:previous[key]});
        else walk(current[key],previous[key],[...path,key]);
      }
    }else changes.push({path,value:previous});
  }
  walk(JSON.parse(JSON.stringify(local)),JSON.parse(JSON.stringify(base)),[]);
  return changes;
}
export function restoreRecoveryBase(local,changes){
  if(!Array.isArray(changes))throw Error('Некоректний журнал відновлення');
  let base=JSON.parse(JSON.stringify(local));
  for(const change of changes){
    if(!Array.isArray(change.path)||change.path.some(key=>typeof key!=='string')||
       (change.remove!==true&&!Object.hasOwn(change,'value')))throw Error('Некоректний журнал відновлення');
    if(!change.path.length){
      if(change.remove)throw Error('Некоректний журнал відновлення');
      base=JSON.parse(JSON.stringify(change.value));continue;
    }
    let parent=base;
    for(const key of change.path.slice(0,-1)){
      if(!parent||typeof parent!=='object'||!Object.hasOwn(parent,key))throw Error('Некоректний журнал відновлення');
      parent=parent[key];
    }
    if(!parent||typeof parent!=='object')throw Error('Некоректний журнал відновлення');
    const key=change.path.at(-1);
    if(change.remove)delete parent[key];
    else Object.defineProperty(parent,key,{value:JSON.parse(JSON.stringify(change.value)),enumerable:true,writable:true,configurable:true});
  }
  return base;
}
